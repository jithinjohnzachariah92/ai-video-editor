import json
import tempfile
import unittest
from pathlib import Path

from ave.ideas.idea_list import save_ideas, validate_idea


def idea(**over):
    base = {"id": "lights_route", "title": "The whole route", "kind": "long", "format": "landscape",
            "length_s": 480, "folder": "lights", "pitch": "One walk.", "evidence": ["185 clips"],
            "brief": "Make the long route video."}
    return {**base, **over}


class IdeaTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.raw = Path(self.tmp.name) / "raw footage"
        (self.raw / "lights").mkdir(parents=True)
        self.out = Path(self.tmp.name) / "projects" / "_ideas"

    def tearDown(self):
        self.tmp.cleanup()

    def test_saves_and_keeps_history(self):
        path = save_ideas({"ideas": [idea(), idea(id="covent_reel", kind="reel", format="vertical",
                                                  shorts=[])], "vision": "family day out"}, self.out, self.raw)
        data = json.loads(path.read_text())
        self.assertEqual([i["id"] for i in data["ideas"]], ["lights_route", "covent_reel"])
        self.assertEqual(data["vision"], "family day out")
        self.assertEqual(data["folders"], ["lights"])
        self.assertEqual(len(list((self.out / "history").iterdir())), 1)

    def test_rejects_bad_ideas(self):
        cases = [idea(kind="vlog"), idea(format="4:3"), idea(id="../x"), idea(folder="missing"),
                 idea(evidence=[]), {k: v for k, v in idea().items() if k != "brief"}]
        for bad in cases:
            with self.assertRaises(SystemExit):
                validate_idea(bad, self.raw)

    def test_rejects_duplicates_and_empty(self):
        with self.assertRaises(SystemExit):
            save_ideas({"ideas": [idea(), idea()]}, self.out, self.raw)
        with self.assertRaises(SystemExit):
            save_ideas({"ideas": []}, self.out, self.raw)


if __name__ == "__main__":
    unittest.main()


class CommandTests(unittest.TestCase):
    def test_ideas_from_stdin_keep_any_text(self):
        import io
        from types import SimpleNamespace
        from unittest import mock
        from ave.commands import save_ideas as command
        with tempfile.TemporaryDirectory() as d:
            raw, out = Path(d) / "raw footage", Path(d) / "projects" / "_ideas"
            (raw / "lights").mkdir(parents=True)
            payload = json.dumps({"ideas": [idea(title="Mum's \"best\" day", pitch="It's cosy; $HOME `x`")]})
            with mock.patch("sys.stdin", io.StringIO(payload)), \
                    mock.patch.object(command, "save_ideas", lambda p: save_ideas(p, out, raw)):
                command.run_command(SimpleNamespace(json=None, file="-"))
            saved = json.loads((out / "ideas.json").read_text())["ideas"][0]
            self.assertEqual((saved["title"], saved["pitch"]), ("Mum's \"best\" day", "It's cosy; $HOME `x`"))

    def test_new_project_points_at_its_footage_folder_by_its_real_name(self):
        import argparse
        import os
        import tempfile
        from types import SimpleNamespace
        from unittest import mock
        from ave.commands import new_project
        from ave.project_meta import meta_path
        read_meta = lambda project_dir: json.loads(meta_path(project_dir).read_text())
        with tempfile.TemporaryDirectory() as d:
            raw, projects = Path(d) / "raw footage", Path(d) / "projects"
            for name in ("Family ", "-old clips", "lights", ".hidden"):
                (raw / name).mkdir(parents=True)
            os.symlink(raw / "lights", raw / "linked")
            new = lambda name, footage: new_project.run_command(
                SimpleNamespace(name=name, format="vertical", force=False, idea=None, footage=footage))
            with mock.patch.object(new_project, "PROJECTS", projects), mock.patch.object(new_project, "RAW_FOOTAGE", raw):
                new("tree", ["Family "])                         # the real folder has a trailing space
                self.assertEqual(json.loads((projects / "tree" / "storyboard.json").read_text())["source_dir"], "raw footage/Family ")
                self.assertEqual(read_meta(projects / "tree")["footage"], ["Family "])
                new("both", ["lights", "Family ", "lights"])     # several: recorded, no single source folder
                self.assertEqual(read_meta(projects / "both")["footage"], ["lights", "Family "])
                self.assertEqual(json.loads((projects / "both" / "storyboard.json").read_text())["source_dir"], "raw footage")
                for bad in ("Family", "../secrets", "a/b", "..", "", ".hidden", "linked"):
                    with self.subTest(bad=bad), self.assertRaises(SystemExit):
                        new(f"bad{len(bad)}", [bad])
                    self.assertFalse((projects / f"bad{len(bad)}").exists(), "a refused folder creates no project")
            # a name starting with "-" reaches the command when passed as --footage=<name>
            parser = argparse.ArgumentParser()
            new_project.add_parser(parser.add_subparsers())
            self.assertEqual(parser.parse_args(["new", "x", "--footage=-old clips"]).footage, ["-old clips"])

    def test_new_project_records_its_idea(self):
        from types import SimpleNamespace
        from unittest import mock
        from ave.commands import new_project
        with tempfile.TemporaryDirectory() as d, mock.patch.object(new_project, "PROJECTS", Path(d)):
            new_project.run_command(SimpleNamespace(name="mums_day", format="landscape", force=False, idea="lights_route"))
            new_project.run_command(SimpleNamespace(name="plain", format="vertical", force=False, idea=None))
            self.assertEqual(json.loads((Path(d) / "mums_day" / "project.json").read_text())["idea"], "lights_route")
            self.assertNotIn("idea", json.loads((Path(d) / "mums_day" / "storyboard.json").read_text()))
            self.assertFalse((Path(d) / "plain" / "project.json").exists())
