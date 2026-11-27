import unittest
from pathlib import Path
from types import SimpleNamespace

from ave.render.render_manifest import techniques


def shot(spec=None, speed=1.0):
    return SimpleNamespace(spec=spec or {}, speed=speed, start=0.0)


class TechniquesTest(unittest.TestCase):
    def test_derives_techniques_from_the_render(self):
        job = SimpleNamespace(project_dir=Path("/nonexistent"), output_format="vertical",
                              storyboard={"captions": "auto", "audio": {"mode": "ambient"},
                                          "shots": [{"route": {"overview": True}}, {}]},
                              style={"name": "default_reel", "transitions": {"type": "cut"}})
        shots = [shot({"stabilize": True}), shot({"fit": "fit"}, speed=1.5), shot()]
        events = [(0.0, 1.4, "title", "hook"), (2.0, 3.0, "label", "Bond St"), (0.5, 0.9, "caption", "hi")]
        t = techniques(job, shots, 30.0, events)
        self.assertEqual(t["avg_shot_s"], 10.0)
        self.assertTrue(t["hook_text_in_first_1_5s"])
        self.assertEqual((t["captions"], t["audio_mode"], t["music"]), ("auto", "ambient", False))
        self.assertEqual((t["map_shots"], t["stabilized_shots"], t["speed_changed_shots"], t["fit_shots"]), (1, 1, 1, 1))
        self.assertEqual(t["text_items"], 2)

    def test_no_hook_when_title_starts_late(self):
        job = SimpleNamespace(project_dir=Path("/nonexistent"), output_format="landscape", storyboard={"shots": []}, style={})
        t = techniques(job, [shot()], 5.0, [(2.0, 4.0, "title", "late")])
        self.assertFalse(t["hook_text_in_first_1_5s"])


if __name__ == "__main__":
    unittest.main()
