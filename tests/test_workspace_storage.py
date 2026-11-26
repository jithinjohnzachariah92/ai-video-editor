import tempfile
import unittest
from pathlib import Path

from ave.workspace_storage import folder_size, human_size, legacy_moves, migrate, working_usage


def write(path, data=b"x"):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)


class MigrationTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.home = Path(self.tmp.name)
        h = self.home
        write(h / "projects/reel/storyboard.json", b"{}")
        write(h / "projects/reel/cache/seg/000_abc.mp4", b"v" * 100)
        write(h / "projects/reel/cache/audio.m4a", b"a" * 10)
        write(h / "projects/reel/cache/maps/route_1.mp4", b"m" * 50)
        write(h / "projects/_library/lights/clips.json", b"[]")
        write(h / "projects/_library/_transcripts/IMG_1.en.words.json", b"[]")
        write(h / "reference/.frames/ref/00.jpg")
        write(h / "maps/osm_1.json", b"o" * 30)
        write(h / "export/reel.mp4", b"e")

    def tearDown(self):
        self.tmp.cleanup()

    def test_moves_everything_into_working(self):
        moves, skipped = migrate(self.home)
        h, w = self.home, self.home / "_working"
        self.assertEqual(skipped, [])
        self.assertTrue((w / "reel/render/seg/000_abc.mp4").exists())
        self.assertTrue((w / "reel/render/audio.m4a").exists())
        self.assertTrue((w / "reel/maps/route_1.mp4").exists())
        self.assertFalse((w / "reel/render/maps").exists())
        self.assertTrue((w / "_shared/scans/lights/clips.json").exists())
        self.assertTrue((w / "_shared/transcripts/IMG_1.en.words.json").exists())
        self.assertTrue((w / "_shared/reference_frames/ref/00.jpg").exists())
        self.assertTrue((w / "_shared/map_data/osm_1.json").exists())

    def test_keeps_decisions_and_deliverables(self):
        migrate(self.home)
        self.assertTrue((self.home / "projects/reel/storyboard.json").exists())
        self.assertTrue((self.home / "export/reel.mp4").exists())
        self.assertFalse((self.home / "projects/reel/cache").exists())
        self.assertFalse((self.home / "projects/_library").exists())

    def test_second_run_has_nothing_to_do(self):
        migrate(self.home)
        self.assertEqual(legacy_moves(self.home), [])
        self.assertEqual(migrate(self.home), ([], []))

    def test_merge_keeps_existing_destination_files(self):
        write(self.home / "_working/reel/render/audio.m4a", b"new")
        moves, skipped = migrate(self.home)
        self.assertEqual((self.home / "_working/reel/render/audio.m4a").read_bytes(), b"new")
        self.assertTrue((self.home / "_working/reel/render/seg/000_abc.mp4").exists())
        self.assertEqual([p.name for p in skipped], ["audio.m4a"])

    def test_dry_run_moves_nothing(self):
        moves, _ = migrate(self.home, dry_run=True)
        self.assertEqual(len(moves), 6)
        self.assertTrue((self.home / "projects/reel/cache").exists())
        self.assertFalse((self.home / "_working").exists())

    def test_usage_per_project_largest_first(self):
        migrate(self.home)
        usage = dict(working_usage(self.home))
        self.assertEqual(usage["reel"], 160)
        self.assertEqual(usage["_shared"], folder_size(self.home / "_working/_shared"))
        self.assertEqual(working_usage(self.home)[0][0], "reel")


class HumanSizeTest(unittest.TestCase):
    def test_units(self):
        self.assertEqual(human_size(512), "512 B")
        self.assertEqual(human_size(3 * 1024 ** 3), "3.0 GB")


if __name__ == "__main__":
    unittest.main()
