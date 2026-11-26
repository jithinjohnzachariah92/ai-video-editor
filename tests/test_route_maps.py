import unittest

from ave.maps.journey import Leg, Place, build_journey, leg_for_shot
from ave.maps.map_features import join_rings
from ave.maps.route_animation import (Camera, arc_points, blend, cumulative_lengths, dashes, fit_view,
                                      partial_path)
from ave.maps.walking_routes import RouteGraph
from ave.maps.web_mercator import haversine_metres, to_latlon, to_xy


def way(way_id, nodes, coords, **tags):
    return {"type": "way", "id": way_id, "nodes": nodes, "tags": tags,
            "geometry": [{"lat": lat, "lon": lon} for lat, lon in coords]}


class WebMercatorTest(unittest.TestCase):
    def test_round_trip(self):
        lat, lon = to_latlon(*to_xy(51.5055, -0.0908))
        self.assertAlmostEqual(lat, 51.5055, places=7)
        self.assertAlmostEqual(lon, -0.0908, places=7)

    def test_haversine_one_degree_latitude(self):
        self.assertAlmostEqual(haversine_metres((51, 0), (52, 0)), 111195, delta=50)


class JoinRingsTest(unittest.TestCase):
    def test_joins_reversed_segments_into_one_ring(self):
        p = lambda lat, lon: {"lat": lat, "lon": lon}
        a = [p(0, 0), p(0, 1)]
        b = [p(1, 1), p(0, 1)]             # reversed relative to a
        c = [p(1, 1), p(1, 0), p(0, 0)]
        rings = join_rings([a, b, c])
        self.assertEqual(len(rings), 1)
        self.assertEqual(len(rings[0]), 5)

    def test_drops_unclosable_segments(self):
        p = lambda lat, lon: {"lat": lat, "lon": lon}
        self.assertEqual(join_rings([[p(0, 0), p(0, 1)]]), [])


class RouteGraphTest(unittest.TestCase):
    def setUp(self):
        # a square block: the direct street is private, so the route must go round
        self.elements = [
            way(1, [1, 2], [(51.500, -0.100), (51.500, -0.099)], highway="residential"),
            way(2, [2, 3], [(51.500, -0.099), (51.501, -0.099)], highway="footway"),
            way(3, [1, 4], [(51.500, -0.100), (51.501, -0.100)], highway="residential", access="private"),
            way(4, [4, 3], [(51.501, -0.100), (51.501, -0.099)], highway="residential"),
            way(5, [5, 6], [(51.500, -0.100), (51.501, -0.099)], highway="motorway"),
        ]

    def test_avoids_private_and_motorway(self):
        graph = RouteGraph(self.elements, "walk")
        path, metres = graph.shortest_path(1, 3)
        self.assertEqual(path, [1, 2, 3])
        self.assertAlmostEqual(metres, 69 + 111, delta=3)
        self.assertNotIn(5, graph.edges)

    def test_boat_graph_is_subdivided_for_precise_snapping(self):
        river = [way(9, [10, 11], [(51.500, -0.120), (51.500, -0.100)], waterway="river")]
        graph = RouteGraph(river, "boat")
        self.assertGreater(len(graph.position), 20)        # ~1.4 km split into <=40 m pieces
        points, metres = graph.route([(51.500, -0.120), (51.500, -0.110)])
        self.assertAlmostEqual(metres, 694, delta=40)


class GeometryTest(unittest.TestCase):
    def test_partial_path_ends_at_requested_length(self):
        pts = [(0, 0), (10, 0), (10, 10)]
        cum = cumulative_lengths(pts)
        self.assertEqual(partial_path(pts, cum, 15), [(0, 0), (10, 0), (10.0, 5.0)])
        self.assertEqual(partial_path(pts, cum, 99), pts)

    def test_dashes_cover_expected_length(self):
        pieces = dashes([(0, 0), (100, 0)], 10, 10)
        self.assertEqual(len(pieces), 5)
        self.assertTrue(all(abs(p[-1][0] - p[0][0] - 10) < 1e-9 for p in pieces))

    def test_arc_keeps_end_points(self):
        arc = arc_points([(0, 0), (100, 0)])
        self.assertEqual(arc[0], (0, 0))
        self.assertEqual(arc[-1], (100, 0))
        self.assertNotEqual(arc[len(arc) // 2][1], 0)

    def test_fit_view_keeps_points_inside_margins(self):
        pts = [(0, 0), (1000, 400)]
        cam = fit_view(pts, 3840, 2160, 51.5, min_ground_metres=0)
        x0, y0, x1, y1 = cam.extent(3840, 2160)
        for x, y in pts:
            sx, sy = (x - x0) / cam.units_per_px, (y - y0) / cam.units_per_px
            self.assertGreaterEqual(sx, 3840 * 0.10 - 1)
            self.assertLessEqual(sx, 3840 * 0.90 + 1)
            self.assertGreaterEqual(sy, 2160 * 0.30 - 1)
            self.assertLessEqual(sy, 2160 * 0.84 + 1)

    def test_blend_zooms_geometrically(self):
        mid = blend(Camera(0, 0, 1.0), Camera(10, 0, 4.0), 0.5)
        self.assertAlmostEqual(mid.units_per_px, 2.0)
        self.assertAlmostEqual(mid.cx, 5.0)


class LegSummaryTest(unittest.TestCase):
    def leg(self, mode, metres, **spec):
        a, b = Place("a", "A", 51.5, -0.1), Place("b", "B", 51.51, -0.1)
        return Leg(0, a, b, mode, spec, metres=metres)

    def test_walk_summary(self):
        self.assertEqual(self.leg("walk", 450).summary, "6 min walk · 450 m")
        self.assertEqual(self.leg("walk", 1260).summary, "17 min walk · 1.3 km")

    def test_label_overrides(self):
        self.assertEqual(self.leg("transit", 2500, label="Tube · 12 min").summary, "Tube · 12 min")


class JourneyTest(unittest.TestCase):
    STORYBOARD = {
        "places": {"a": {"name": "A", "at": [51.50, -0.10]}, "b": {"name": "B", "at": [51.51, -0.10]},
                   "c": {"name": "C", "at": [51.52, -0.10]}},
        "legs": [{"from": "a", "to": "b", "mode": "transit"}, {"from": "b", "to": "c", "mode": "transit"}],
        "shots": [{"route": {"overview": True}, "dur": 5}],
    }

    def build(self, storyboard):
        import tempfile
        from pathlib import Path
        with tempfile.TemporaryDirectory() as tmp:
            return build_journey(storyboard, Path(tmp), lambda area: self.fail("no network for transit legs"))

    def test_trip_comes_from_top_level_legs_not_shots(self):
        journey = self.build(self.STORYBOARD)
        self.assertEqual([p.key for p in journey.stops], ["a", "b", "c"])
        self.assertEqual(leg_for_shot(journey, {"to": "c"}).index, 1)

    def test_legs_must_chain(self):
        broken = dict(self.STORYBOARD, legs=[{"from": "a", "to": "b", "mode": "transit"},
                                             {"from": "a", "to": "c", "mode": "transit"}])
        with self.assertRaises(SystemExit):
            self.build(broken)


if __name__ == "__main__":
    unittest.main()
