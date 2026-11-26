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
