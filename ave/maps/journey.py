"""The trip described by a storyboard: named places and the legs between them, defined once.

Storyboard (top level):
  "places": {"borough": {"name": "Borough Market", "at": [51.5055, -0.0910]}, ...}
  "legs":   [{"from": "bankside", "to": "borough", "mode": "walk", "theme": "day", "note": "..."}, ...]
            modes: walk (street network) | boat (river centre line) | transit (dashed arc, give a "label")
            optional: "via": [[lat, lon], ...], "label": "Tube · Northern line · 12 min"
  "map_area": [south, west, north, east]          (optional; default = places + margin)
Shots:
  {"route": {"to": "borough"}, "dur": 5}                         the leg arriving at a place
  {"route": {"overview": true, "theme": "night", "legs": [4, 11]}, "dur": 8}   whole trip or a leg range

Because the trip lives at the top level, a cut-down storyboard (a preview, a 30 s short with only
the overview) still shows the full journey and correct "stop n of N". Routed paths are cached.
"""
import json
from dataclasses import dataclass, field

from ave.maps.web_mercator import haversine_metres, to_xy
from ave.process_runner import short_hash

WALK_KMH = 4.5            # unhurried pace with Christmas crowds
BOAT_KMH = 16.0           # river bus incl. stops
AREA_MARGIN_DEG = 0.012
MODES = ("walk", "boat", "transit")


@dataclass
class Place:
    key: str
    name: str
    lat: float
    lon: float

    @property
    def xy(self):
        return to_xy(self.lat, self.lon)


@dataclass
class Leg:
    index: int
    origin: Place
    destination: Place
    mode: str
    spec: dict
    points: list = field(default_factory=list)     # projected path
    metres: float = 0.0

    @property
    def minutes(self):
        speed = WALK_KMH if self.mode == "walk" else BOAT_KMH
        return max(1, round(self.metres / 1000 / speed * 60))

    @property
    def summary(self):
        """One line for the planner card, e.g. '6 min walk · 450 m'."""
        if self.spec.get("label"):
            return self.spec["label"]
        distance = f"{self.metres / 1000:.1f} km" if self.metres >= 1000 else f"{round(self.metres, -1):.0f} m"
        if self.mode == "walk":
            return f"{self.minutes} min walk · {distance}"
        if self.mode == "boat":
            return f"River boat · ~{self.minutes} min · {distance}"
        return f"Tube / bus · {distance}"


@dataclass
class Journey:
    places: dict
    legs: list
    area: tuple                                    # (south, west, north, east)

    @property
    def stops(self):
        """Places in visiting order: the first origin then every destination."""
        return [self.legs[0].origin] + [leg.destination for leg in self.legs] if self.legs else []

    def walking_metres(self):
        return sum(leg.metres for leg in self.legs if leg.mode == "walk")


def _places(storyboard):
    places = {}
    for key, spec in (storyboard.get("places") or {}).items():
        lat, lon = spec["at"]
        places[key] = Place(key, spec.get("name", key), float(lat), float(lon))
    return places


def _area(storyboard, places):
    if storyboard.get("map_area"):
        return tuple(storyboard["map_area"])
    lats, lons = [p.lat for p in places.values()], [p.lon for p in places.values()]
    snap = lambda v, up: (int(v * 100) + (1 if up else 0)) / 100       # stable box -> stable cache
    return (snap(min(lats) - AREA_MARGIN_DEG, False), snap(min(lons) - AREA_MARGIN_DEG * 1.6, False),
            snap(max(lats) + AREA_MARGIN_DEG, True), snap(max(lons) + AREA_MARGIN_DEG * 1.6, True))


def build_journey(storyboard, cache_dir, osm_elements_loader):
    """Journey with every leg routed. `osm_elements_loader(area)` is only called if a path isn't cached."""
    places = _places(storyboard)
    legs = []
    for spec in storyboard.get("legs") or []:
        for key in (spec.get("from"), spec.get("to")):
            if key not in places:
                raise SystemExit(f"leg place '{key}' is not in the storyboard's \"places\"")
        mode = spec.get("mode", "walk")
        if mode not in MODES:
            raise SystemExit(f"leg mode must be one of {', '.join(MODES)} (got '{mode}')")
        if legs and legs[-1].destination.key != spec["from"]:
            raise SystemExit(f"legs must chain: '{spec['from']}' should be '{legs[-1].destination.key}'")
        legs.append(Leg(len(legs), places[spec["from"]], places[spec["to"]], mode, spec))
    if not legs:
        raise SystemExit("route shots need a top-level \"legs\" list (see docs/agent/storyboard_format.md)")
    journey = Journey(places, legs, _area(storyboard, places))
    _route_legs(journey, cache_dir, osm_elements_loader)
    return journey


def leg_for_shot(journey, route_spec):
    """The leg a route shot animates: the one arriving at route_spec["to"]."""
    for leg in journey.legs:
        if leg.destination.key == route_spec.get("to"):
            return leg
    raise SystemExit(f"no leg arrives at '{route_spec.get('to')}' (route shots name a leg by its \"to\")")


def _route_legs(journey, cache_dir, osm_elements_loader):
    from ave.maps.walking_routes import RouteGraph
    cache_path = cache_dir / "routes.json"
    cache = json.loads(cache_path.read_text()) if cache_path.exists() else {}
    graphs, elements = {}, None
    for leg in journey.legs:
        waypoints = [(leg.origin.lat, leg.origin.lon)] + [tuple(v) for v in leg.spec.get("via", [])] + \
                    [(leg.destination.lat, leg.destination.lon)]
        key = short_hash([leg.mode, waypoints, journey.area])
        if key not in cache:
            if leg.mode == "transit":
                points = [to_xy(*w) for w in waypoints]
                metres = sum(haversine_metres(a, b) for a, b in zip(waypoints, waypoints[1:]))
            else:
                if elements is None:
                    elements = osm_elements_loader(journey.area)
                if leg.mode not in graphs:
                    graphs[leg.mode] = RouteGraph(elements, leg.mode)
                points, metres = graphs[leg.mode].route(waypoints)
                points = [to_xy(*w) for w in waypoints[:1]] + points + [to_xy(*waypoints[-1])]
            cache[key] = {"points": points, "metres": metres}
        leg.points = [tuple(p) for p in cache[key]["points"]]
        leg.metres = cache[key]["metres"]
    cache_dir.mkdir(parents=True, exist_ok=True)
    cache_path.write_text(json.dumps(cache))
