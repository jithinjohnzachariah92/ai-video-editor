import json
import tempfile
import unittest
from pathlib import Path

from ave.project_meta import load_meta, project_kind, update_meta


class ProjectMetaTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = Path(self.tmp.name)
        (self.dir / "storyboard.json").write_text(json.dumps({"name": "x", "shots": []}))

    def tearDown(self):
        self.tmp.cleanup()

    def test_survives_the_storyboard_being_rewritten(self):
        update_meta(self.dir, purpose="test", idea="lights_route")
        (self.dir / "storyboard.json").write_text(json.dumps({"name": "x", "shots": [{"clip": "a"}]}))  # agent rewrite
        self.assertEqual(load_meta(self.dir), {"purpose": "test", "idea": "lights_route"})

    def test_reads_old_storyboard_keys_when_project_json_lacks_them(self):
        (self.dir / "storyboard.json").write_text(json.dumps({"parent": "long", "short": {"proposal": "p"}, "purpose": "test"}))
        update_meta(self.dir, purpose=None)                     # project.json exists but says nothing about purpose
        meta = load_meta(self.dir)
        self.assertEqual((meta["parent"], meta["short"]["proposal"]), ("long", "p"))
        self.assertEqual(project_kind(meta), "short")

    def test_project_json_wins_and_none_removes(self):
        (self.dir / "storyboard.json").write_text(json.dumps({"idea": "old"}))
        update_meta(self.dir, idea="new")
        self.assertEqual(load_meta(self.dir)["idea"], "new")
        update_meta(self.dir, idea=None)
        self.assertEqual(load_meta(self.dir)["idea"], "old")    # falls back to the legacy key again

    def test_rejects_unknown_keys(self):
        with self.assertRaises(ValueError):
            update_meta(self.dir, shots=[])


if __name__ == "__main__":
    unittest.main()


class LinkCommandTests(unittest.TestCase):
    def test_link_and_unlink(self):
        from types import SimpleNamespace
        from unittest import mock
        from ave.commands import link_short
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            for name in ("long", "reel", "other_short"):
                (root / name).mkdir()
                (root / name / "storyboard.json").write_text("{}")
            update_meta(root / "other_short", parent="long")
            find = lambda name: root / name / "storyboard.json"
            with mock.patch.object(link_short, "find_storyboard", find):
                link_short.run_command(SimpleNamespace(short="reel", long="long", unlink=False))
                self.assertEqual(load_meta(root / "reel")["parent"], "long")
                for bad in (SimpleNamespace(short="reel", long="reel", unlink=False),
                            SimpleNamespace(short="reel", long="other_short", unlink=False),
                            SimpleNamespace(short="reel", long=None, unlink=False)):
                    with self.assertRaises(SystemExit):
                        link_short.run_command(bad)
                link_short.run_command(SimpleNamespace(short="reel", long=None, unlink=True))
                self.assertNotIn("parent", load_meta(root / "reel"))
