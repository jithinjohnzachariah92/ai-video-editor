"""Shortest paths for the route animation.

walk: the OSM street and footpath network (pedestrians allowed, no road tunnels).
boat: the river centre line (waterway=river), e.g. Thames river-bus legs.
Places are snapped to the nearest graph node; edge weights are real ground metres.
"""
import heapq
import math

from ave.maps.web_mercator import ground_metres_per_unit, to_xy

NOT_WALKABLE = {"motorway", "motorway_link", "construction", "proposed", "raceway", "bus_guideway",
                "abandoned", "corridor", "elevator", "escape", "busway"}
FOOT_OK = {"yes", "designated", "permissive"}
FOOT_TYPES = {"footway", "path", "pedestrian", "steps", "living_street", "cycleway", "bridleway"}


def _walkable(tags):
    highway = tags.get("highway")
    if not highway or highway in NOT_WALKABLE or tags.get("area") == "yes" and highway != "pedestrian":
        return False
    if tags.get("foot") in ("no", "private", "use_sidepath"):
        return False
    if tags.get("access") in ("no", "private") and tags.get("foot") not in FOOT_OK:
        return False
    if tags.get("tunnel") == "yes" and highway not in FOOT_TYPES:
        return False                 # road underpasses (Strand underpass etc.) aren't for walking
    return True


def _boatable(tags):
    return tags.get("waterway") == "river"


BOAT_SEGMENT_METRES = 40      # river centre lines have sparse nodes; subdivide so piers snap precisely


def _subdivide(nodes, geometry, max_metres, next_id):
    """Insert synthetic nodes (negative ids) so no segment is longer than max_metres."""
    out_nodes, out_geometry = [nodes[0]], [geometry[0]]
    for b, pb in zip(nodes[1:], geometry[1:]):
        pa = out_geometry[-1]
        if pa and pb:
            steps = int(math.hypot((pb["lat"] - pa["lat"]) * 111320,
                                   (pb["lon"] - pa["lon"]) * 111320 * math.cos(math.radians(pa["lat"]))) // max_metres)
            for k in range(1, steps + 1):
                f = k / (steps + 1)
                out_nodes.append(next_id())
                out_geometry.append({"lat": pa["lat"] + (pb["lat"] - pa["lat"]) * f,
                                     "lon": pa["lon"] + (pb["lon"] - pa["lon"]) * f})
        out_nodes.append(b)
        out_geometry.append(pb)
    return out_nodes, out_geometry


class RouteGraph:
    def __init__(self, elements, mode):
        allowed = _walkable if mode == "walk" else _boatable
        self.position, self.edges = {}, {}
        counter = [0]

        def next_id():
            counter[0] -= 1
            return counter[0]

        for element in elements:
            if element["type"] != "way" or not allowed(element.get("tags", {})):
                continue
            nodes, geometry = element.get("nodes") or [], element.get("geometry") or []
            if len(nodes) != len(geometry) or not nodes:
                continue
            if mode == "boat":
                nodes, geometry = _subdivide(nodes, geometry, BOAT_SEGMENT_METRES, next_id)
            for a, b, pa, pb in zip(nodes, nodes[1:], geometry, geometry[1:]):
                if not pa or not pb:
                    continue
                for node, p in ((a, pa), (b, pb)):
                    if node not in self.position:
                        self.position[node] = to_xy(p["lat"], p["lon"])
                cost = self._ground_distance(a, b, p["lat"])
                self.edges.setdefault(a, []).append((b, cost))     # walking ignores one-way streets
                self.edges.setdefault(b, []).append((a, cost))
        if not self.edges:
            raise SystemExit(f"no {mode} network in the map data")

    def _ground_distance(self, a, b, lat):
        (xa, ya), (xb, yb) = self.position[a], self.position[b]
        return math.hypot(xb - xa, yb - ya) * ground_metres_per_unit(lat)

    def nearest_node(self, lat, lon):
        x, y = to_xy(lat, lon)
        return min(self.edges, key=lambda n: (self.position[n][0] - x) ** 2 + (self.position[n][1] - y) ** 2)

    def shortest_path(self, start, goal):
        """Node ids from start to goal (Dijkstra with an A* distance heuristic)."""
        gx, gy = self.position[goal]
        scale = 0.6                     # Mercator->ground at London latitudes, kept admissible
        heuristic = lambda n: math.hypot(self.position[n][0] - gx, self.position[n][1] - gy) * scale
        best, previous = {start: 0.0}, {}
        queue = [(heuristic(start), 0.0, start)]
        while queue:
            _, cost, node = heapq.heappop(queue)
            if node == goal:
                break
            if cost > best.get(node, math.inf):
                continue
            for neighbour, weight in self.edges.get(node, ()):
                new_cost = cost + weight
                if new_cost < best.get(neighbour, math.inf):
                    best[neighbour], previous[neighbour] = new_cost, node
                    heapq.heappush(queue, (new_cost + heuristic(neighbour), new_cost, neighbour))
        if goal not in best:
            raise SystemExit("no route found between two places (are they inside the map area?)")
        path = [goal]
        while path[-1] != start:
            path.append(previous[path[-1]])
        return path[::-1], best[goal]

    def route(self, waypoints):
        """[(lat, lon), ...] -> (projected points, ground metres) through every waypoint in order."""
        nodes = [self.nearest_node(*w) for w in waypoints]
        points, metres = [], 0.0
        for a, b in zip(nodes, nodes[1:]):
            path, length = self.shortest_path(a, b)
            points += [self.position[n] for n in (path if not points else path[1:])]
            metres += length
        return points, metres
