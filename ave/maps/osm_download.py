"""Download OpenStreetMap data for a bounding box once, via the public Overpass API, and cache it.

Only the bounding box is sent. The cache lives in the media workspace (maps/), keyed by the
box and the query, so a re-render never hits the network. Overpass asks clients to keep request
volume low; one area download per project is well within that.
"""
import json
import urllib.parse
import urllib.request

from ave.process_runner import log, short_hash
from ave.workspace_paths import MAP_DATA

OVERPASS_URL = "https://overpass-api.de/api/interpreter"
USER_AGENT = "ave-video-toolkit/0.2"
TIMEOUT_SECONDS = 300

# What a city map needs: streets/paths (also the walking graph), buildings, water, the river
# centre line (boat routes), green spaces and railways.
QUERY = """[out:json][timeout:{timeout}];
(
  way["highway"]({bbox});
  way["building"]({bbox});
  way["natural"="water"]({bbox});
  relation["natural"="water"]({bbox});
  way["waterway"="river"]({bbox});
  way["leisure"~"^(park|garden|pitch)$"]({bbox});
  relation["leisure"~"^(park|garden)$"]({bbox});
  way["landuse"~"^(grass|recreation_ground|cemetery)$"]({bbox});
  way["railway"="rail"]({bbox});
);
out geom;"""


def bbox_string(bbox):
    south, west, north, east = bbox
    return f"{south:.5f},{west:.5f},{north:.5f},{east:.5f}"


def osm_area(bbox):
    """OSM elements (list of dicts) for bbox = (south, west, north, east), from cache or the network."""
    query = QUERY.format(timeout=TIMEOUT_SECONDS - 20, bbox=bbox_string(bbox))
    path = MAP_DATA / f"osm_{short_hash([query])}.json"
    if path.exists():
        return json.loads(path.read_text())["elements"]
    MAP_DATA.mkdir(parents=True, exist_ok=True)
    log(f"downloading OpenStreetMap data for {bbox_string(bbox)} (one-off, cached in {MAP_DATA})")
    request = urllib.request.Request(OVERPASS_URL, data=urllib.parse.urlencode({"data": query}).encode(),
                                     headers={"User-Agent": USER_AGENT})
    try:
        with urllib.request.urlopen(request, timeout=TIMEOUT_SECONDS) as response:
            body = response.read()
    except OSError as error:
        raise SystemExit(f"map data download failed ({error}); check the network and try again")
    data = json.loads(body)
    if data.get("remark") and not data.get("elements"):
        raise SystemExit(f"Overpass refused the map query: {data['remark']}")
    tmp = path.with_suffix(".tmp")
    tmp.write_bytes(body)
    tmp.rename(path)
    log(f"map data: {len(data['elements'])} elements, {len(body) / 1e6:.0f} MB")
    return data["elements"]
