import json
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

from ave.commands import poster


def manifest(dir_, run_id, rendered_at, video, purpose="final"):
    (dir_ / "renders" / f"{run_id}.manifest.json").write_text(json.dumps({
        "run_id": run_id, "purpose": purpose, "rendered_at": rendered_at, "output": {"path": str(video)}}))


class PosterTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.project = self.root / "projects" / "vlog"
        (self.project / "renders").mkdir(parents=True)

    def tearDown(self):
        self.tmp.cleanup()

    def test_newest_final_render_ignores_tests_and_broken_manifests(self):
        manifest(self.project, "r1", "2026-11-27T09:00:00Z", "/x/r1.mp4")
        manifest(self.project, "r2", "2026-11-28T09:00:00Z", "/x/r2.mp4")
        manifest(self.project, "t9", "2026-11-29T09:00:00Z", "/x/t9.mp4", purpose="test")
        (self.project / "renders" / "bad.manifest.json").write_text("{not json")
        self.assertEqual(poster.newest_final_render(self.project), ("r2", Path("/x/r2.mp4")))

    def test_no_final_render(self):
        self.assertIsNone(poster.newest_final_render(self.project))

    @unittest.skipUnless(shutil.which("ffmpeg"), "needs ffmpeg")
    def test_makes_the_poster_once_per_render(self):
        video = self.root / "export" / "vlog.mp4"
        video.parent.mkdir()
        subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "testsrc=size=1280x720:rate=25", "-t", "3",
                        "-pix_fmt", "yuv420p", str(video)], check=True)
        manifest(self.project, "r1", "2026-11-28T09:00:00Z", video)
        working = self.root / "_working" / "vlog"
        with mock.patch.object(poster, "find_storyboard", return_value=self.project / "storyboard.json"), \
                mock.patch.object(poster, "project_working_dir", return_value=working), \
                mock.patch("builtins.print") as printed:
            poster.run_command(SimpleNamespace(project="vlog"))
            out = working / "posters" / "r1.jpg"
            self.assertTrue(out.exists())
            printed.assert_called_with(out)
            made = out.stat().st_mtime_ns
            poster.run_command(SimpleNamespace(project="vlog"))        # cached: not made again
            self.assertEqual(out.stat().st_mtime_ns, made)
        width = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v", "-show_entries", "stream=width",
                                "-of", "csv=p=0", str(out)], capture_output=True, text=True).stdout.strip()
        self.assertEqual(width, "640")


if __name__ == "__main__":
    unittest.main()
