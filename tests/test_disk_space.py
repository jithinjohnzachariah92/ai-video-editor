import os
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from ave import disk_space
from ave.maps.map_area_fit import area_contains, area_covering
from ave.maps.web_mercator import to_xy


class DiskSpaceTests(unittest.TestCase):
    def test_counts_new_segments_and_the_export(self):
        rate = 65e6 / 8
        self.assertEqual(disk_space.render_bytes_needed(0, 0), disk_space.HEADROOM_BYTES)
        self.assertEqual(disk_space.render_bytes_needed(30, 80) - disk_space.HEADROOM_BYTES, int((30 + 80) * rate))

    def test_refuses_when_full(self):
        with tempfile.TemporaryDirectory() as d, mock.patch.object(disk_space, "free_bytes", return_value=10):
            with self.assertRaises(SystemExit) as stop:
                disk_space.check_render_space(d, 60, 60)
            self.assertIn("not enough disk space", str(stop.exception))

    def test_free_bytes_of_missing_path_uses_parent(self):
        with tempfile.TemporaryDirectory() as d:
            self.assertGreater(disk_space.free_bytes(os.path.join(d, "not", "yet")), 0)


class SegmentPlanDiskCheckTests(unittest.TestCase):
    def test_only_uncached_segments_count(self):
        from types import SimpleNamespace
        from ave.render import video_segments
        with tempfile.TemporaryDirectory() as d:
            cached = Path(d) / "000_a.mp4"
            cached.write_bytes(b"x")
            shots = [SimpleNamespace(index=i, length=length, info={"name": f"c{i}"}, source_in=0, frames=30)
                     for i, length in enumerate((10.0, 4.0))]
            plans = [video_segments.SegmentPlan(shots[0], "g", cached),
                     video_segments.SegmentPlan(shots[1], "g", Path(d) / "001_b.mp4")]
            job = SimpleNamespace(working_dir=Path(d), codec="h264", fps=30)
            with mock.patch.object(video_segments, "plan_segments", return_value=plans), \
                    mock.patch.object(video_segments, "check_render_space", side_effect=SystemExit("full")) as check:
                with self.assertRaises(SystemExit):
                    video_segments.render_video_segments(job, shots, [])
            check.assert_called_once_with(Path(d), 4.0, 14.0, "h264")       # 4 s new, 14 s exported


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
