"""Turn raw OSM elements into drawable layers in Web Mercator metres.

Layers: water / green (polygons), buildings (polygons), roads by class, railways (lines).
Multipolygon relations (the Thames, big parks) arrive as loose member ways; they are joined
into closed rings by matching end points.
"""
from dataclasses import dataclass, field

from ave.maps.web_mercator import to_xy

MAJOR_ROADS = {"motorway", "trunk", "primary", "motorway_link", "trunk_link", "primary_link"}
MEDIUM_ROADS = {"secondary", "tertiary", "secondary_link", "tertiary_link"}
MINOR_ROADS = {"unclassified", "residential", "living_street", "road", "pedestrian"}
PATHS = {"footway", "path", "steps", "cycleway", "service", "track", "bridleway"}
GREEN_TAGS = {("leisure", "park"), ("leisure", "garden"), ("leisure", "pitch"), ("landuse", "grass"),
              ("landuse", "recreation_ground"), ("landuse", "cemetery")}


@dataclass
class Shape:
    points: list            # [(x, y), ...]
    bounds: tuple           # (min_x, min_y, max_x, max_y)


@dataclass
class MapLayers:
    water: list = field(default_factory=list)
    water_holes: list = field(default_factory=list)
    green: list = field(default_factory=list)
    buildings: list = field(default_factory=list)
    rail: list = field(default_factory=list)
    roads: dict = field(default_factory=lambda: {"major": [], "medium": [], "minor": [], "path": []})


def _shape(latlon_points):
    points = [to_xy(p["lat"], p["lon"]) for p in latlon_points if p]
    xs, ys = [p[0] for p in points], [p[1] for p in points]
    return Shape(points, (min(xs), min(ys), max(xs), max(ys))) if len(points) >= 2 else None


def _is_closed(geometry):
    return len(geometry) > 3 and geometry[0] == geometry[-1]


def join_rings(segments):
    """Join open way segments (lists of {"lat","lon"}) that share end points into closed rings."""
    key = lambda p: (round(p["lat"], 7), round(p["lon"], 7))
    rings, open_parts = [], [list(s) for s in segments if len(s) >= 2]
    while open_parts:
        ring = open_parts.pop()
        changed = True
        while key(ring[0]) != key(ring[-1]) and changed:
            changed = False
            for i, part in enumerate(open_parts):
                if key(part[0]) == key(ring[-1]):
                    ring += part[1:]
                elif key(part[-1]) == key(ring[-1]):
                    ring += part[-2::-1]
                elif key(part[-1]) == key(ring[0]):
                    ring = part[:-1] + ring
                elif key(part[0]) == key(ring[0]):
                    ring = part[:0:-1] + ring
                else:
                    continue
                open_parts.pop(i)
                changed = True
                break
        if key(ring[0]) == key(ring[-1]) and len(ring) > 3:
            rings.append(ring)
    return rings


def _relation_rings(element, role):
    segments = [m.get("geometry") for m in element.get("members", [])
                if m.get("type") == "way" and m.get("role", "outer") == role and m.get("geometry")]
    return join_rings([[p for p in s if p] for s in segments])


def build_layers(elements):
    layers = MapLayers()
    for element in elements:
        tags = element.get("tags", {})
        if element["type"] == "relation":
            if tags.get("natural") == "water":
                target, holes = layers.water, layers.water_holes
            elif (("leisure", tags.get("leisure")) in GREEN_TAGS):
                target, holes = layers.green, None
            else:
                continue
            target += filter(None, map(_shape, _relation_rings(element, "outer")))
            if holes is not None:
                holes += filter(None, map(_shape, _relation_rings(element, "inner")))
            continue
        geometry = element.get("geometry") or []
        highway = tags.get("highway")
        if highway:
            road_class = ("major" if highway in MAJOR_ROADS else "medium" if highway in MEDIUM_ROADS
                          else "minor" if highway in MINOR_ROADS else "path" if highway in PATHS else None)
            if road_class and tags.get("tunnel") not in ("yes",) and tags.get("indoor") != "yes":
                shape = _shape(geometry)
                if shape:
                    layers.roads[road_class].append(shape)
        elif tags.get("building") and _is_closed(geometry):
            layers.buildings.append(_shape(geometry))
        elif tags.get("natural") == "water" and _is_closed(geometry):
            layers.water.append(_shape(geometry))
        elif any((k, tags.get(k)) in GREEN_TAGS for k in ("leisure", "landuse")) and _is_closed(geometry):
            layers.green.append(_shape(geometry))
        elif tags.get("railway") == "rail" and tags.get("tunnel") != "yes":
            shape = _shape(geometry)
            if shape:
                layers.rail.append(shape)
    layers.buildings = [b for b in layers.buildings if b]
    return layers
