"""Pick a "map_area" big enough for every map shot at a given frame size.

A vertical frame sees much more north-south than a landscape one, so a short cut from a landscape
route video can need a taller area than its parent. The area must contain everything the camera
ever sees, otherwise frame edges are empty. We plan each route shot's camera exactly as the renderer
does (RouteShot) and grow the area just enough. If the parent's area already covers it we keep that
area unchanged, so the cached map data and routed paths are reused with no new download.
"""
import math

from ave.maps.journey import build_journey
from ave.maps.route_animation import RouteShot
from ave.maps.web_mercator import to_latlon, to_xy
from ave.workspace_paths import FONTS

PAD = 0.06          # extra around what the camera sees, as a share of that extent
SNAP_DEG = 0.005    # round outwards so small storyboard edits keep the same area (and cache)


def camera_bounds(journey, route_specs, size, fps=30, seconds=4.0):
    """(x0, y0, x1, y1) in projected metres covering every camera position of these route shots."""
    frames = max(1, round(seconds * fps))
    boxes = []
    for spec in route_specs:
        shot = RouteShot(journey, spec, frames, fps, size, FONTS)
        boxes += [shot.camera(i / 40).extent(*size) for i in range(41)]
    return (min(b[0] for b in boxes), min(b[1] for b in boxes), max(b[2] for b in boxes), max(b[3] for b in boxes))


def _snap(value, up):
    """Round outwards: north/east up, south/west down."""
    return round((math.ceil if up else math.floor)(value / SNAP_DEG - (1e-9 if up else -1e-9)) * SNAP_DEG, 6)


def area_covering(base_area, bounds):
    """base_area (south, west, north, east) grown to contain projected `bounds` (+PAD); unchanged if it does."""
    x0, y0, x1, y1 = bounds
    px, py = (x1 - x0) * PAD, (y1 - y0) * PAD
    north, west = to_latlon(x0 - px, y0 - py)
    south, east = to_latlon(x1 + px, y1 + py)
    s, w, n, e = base_area
    if south >= s and west >= w and north <= n and east <= e:
        return list(base_area)
    return [_snap(min(s, south), False), _snap(min(w, west), False), _snap(max(n, north), True), _snap(max(e, east), True)]


def fit_map_area(storyboard, route_specs, size, cache_dir, osm_loader, fps=30):
    """The storyboard's area grown for these route shots at `size` (uses the routed journey)."""
    journey = build_journey(storyboard, cache_dir, osm_loader)
    return area_covering(journey.area, camera_bounds(journey, route_specs, size, fps))


def area_contains(area, bounds):
    """True when the area holds everything in projected `bounds` (used by tests and checks)."""
    s, w, n, e = area
    ax0, ay0 = to_xy(n, w)
    ax1, ay1 = to_xy(s, e)
    x0, y0, x1, y1 = bounds
    return x0 >= ax0 and y0 >= ay0 and x1 <= ax1 and y1 <= ay1
