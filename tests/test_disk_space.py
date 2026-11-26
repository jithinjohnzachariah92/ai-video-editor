import os
import tempfile
import unittest
from unittest import mock

from ave import disk_space
from ave.maps.map_area_fit import area_contains, area_covering
from ave.maps.web_mercator import to_xy


class DiskSpaceTests(unittest.TestCase):
    def test_estimate_is_twice_the_output_plus_headroom(self):
        self.assertEqual(disk_space.render_bytes_needed(0), disk_space.HEADROOM_BYTES)
        self.assertEqual(disk_space.render_bytes_needed(80) - disk_space.HEADROOM_BYTES, int(2 * 80 * 65e6 / 8))

    def test_refuses_when_full(self):
        with tempfile.TemporaryDirectory() as d, mock.patch.object(disk_space, "free_bytes", return_value=10):
            with self.assertRaises(SystemExit) as stop:
                disk_space.check_render_space(d, 60)
            self.assertIn("not enough disk space", str(stop.exception))

    def test_override(self):
        with tempfile.TemporaryDirectory() as d, mock.patch.object(disk_space, "free_bytes", return_value=10), \
                mock.patch.dict(os.environ, {"AVE_SKIP_SPACE_CHECK": "1"}):
            self.assertEqual(disk_space.check_render_space(d, 60)[1], 10)

    def test_free_bytes_of_missing_path_uses_parent(self):
        with tempfile.TemporaryDirectory() as d:
            self.assertGreater(disk_space.free_bytes(os.path.join(d, "not", "yet")), 0)


class MapAreaFitTests(unittest.TestCase):
    AREA = [51.49, -0.17, 51.53, -0.07]

    def bounds(self, south, west, north, east):
        x0, y0 = to_xy(north, west)
        x1, y1 = to_xy(south, east)
        return x0, y0, x1, y1

    def test_keeps_area_when_camera_fits(self):
        self.assertEqual(area_covering(self.AREA, self.bounds(51.50, -0.15, 51.52, -0.10)), self.AREA)

    def test_grows_taller_for_a_vertical_view(self):
        bounds = self.bounds(51.47, -0.13, 51.55, -0.11)
        grown = area_covering(self.AREA, bounds)
        self.assertTrue(area_contains(grown, bounds))
        self.assertLess(grown[0], 51.47)
        self.assertGreater(grown[2], 51.55)
        self.assertEqual((grown[1], grown[3]), (-0.17, -0.07))           # width untouched
        for value in grown:                                              # snapped to the 0.005° grid
            self.assertAlmostEqual(value / 0.005, round(value / 0.005), places=6)


if __name__ == "__main__":
    unittest.main()
