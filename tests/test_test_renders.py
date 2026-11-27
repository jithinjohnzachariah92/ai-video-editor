import json
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

from ave.commands import mark_project, render_video


class TestRenderTests(unittest.TestCase):
    def test_shot_ranges(self):
        self.assertEqual(render_video.shot_range("3-17", 20), (2, 17))
        self.assertEqual(render_video.shot_range(" 5 ", 20), (4, 5))
        for bad in ("0-3", "4-2", "1-21", "x", "3,4"):
            with self.assertRaises(SystemExit):
                render_video.shot_range(bad, 20)

    def test_test_job_limits_shots_without_touching_the_storyboard(self):
        storyboard = {"shots": [{"clip": f"c{i}"} for i in range(6)]}
        job = SimpleNamespace(storyboard=storyboard)
        import dataclasses
        from ave.render.storyboard_job import RenderJob
        real = RenderJob(Path("/s.json"), Path("/p"), storyboard, {}, "p", "vertical", 30, None, "h264")
        limited = render_video.test_job(real, "2-3")
        self.assertEqual([s["clip"] for s in limited.storyboard["shots"]], ["c1", "c2"])
        self.assertEqual(len(storyboard["shots"]), 6)
        self.assertIs(render_video.test_job(real, None), real)
        self.assertTrue(dataclasses.is_dataclass(limited))
        del job

    def test_shots_needs_test(self):
        with mock.patch.object(render_video, "load_render_job", return_value=SimpleNamespace()):
            with self.assertRaises(SystemExit):
                render_video.run_command(SimpleNamespace(storyboard="p", shots="1-2", test=False, detach=False))


class MarkTests(unittest.TestCase):
    def test_marks_and_unmarks(self):
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / "storyboard.json"
            path.write_text(json.dumps({"name": "trial", "shots": []}))
            meta = Path(d) / "project.json"
            mark_project.run_command(SimpleNamespace(project=d, purpose="test"))
            self.assertEqual(json.loads(meta.read_text())["purpose"], "test")
            self.assertNotIn("purpose", json.loads(path.read_text()))   # the storyboard is left alone
            mark_project.run_command(SimpleNamespace(project=d, purpose="video"))
            self.assertNotIn("purpose", json.loads(meta.read_text()))
            self.assertFalse(meta.with_suffix(".json.tmp").exists())


if __name__ == "__main__":
    unittest.main()
