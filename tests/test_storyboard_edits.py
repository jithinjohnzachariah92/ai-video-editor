import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from ave import storyboard_edits as edits

REPO = Path(__file__).resolve().parent.parent


def board():
    return {"name": "reel", "format": "vertical", "audio": {"mode": "music"},
            "shots": [{"clip": "a.mov", "in": 1, "dur": 2, "text": [{"text": "Hook", "y": 18}]},
                      {"clip": "b.mov", "in": 0, "dur": 3, "speed": 1.5},
                      {"route": {"to": "Soho"}, "dur": 4},
                      {"clip": "c.mov", "dur": 2}],
            "chapters": [{"shot": 0, "title": "Intro"}, {"shot": 2, "title": "Soho"}, {"shot": 3, "title": "End"}]}


class ShotSelection(unittest.TestCase):
    def test_numbers_ranges_lists_all_last(self):
        self.assertEqual(edits.shot_indices("3", 5), [2])
        self.assertEqual(edits.shot_indices("2-4", 5), [1, 2, 3])
        self.assertEqual(edits.shot_indices("1, 4,2-3", 5), [0, 1, 2, 3])
        self.assertEqual(edits.shot_indices("all", 3), [0, 1, 2])
        self.assertEqual(edits.shot_indices("last", 3), [2])
        self.assertEqual(edits.shot_indices("4-last", 5), [3, 4])

    def test_out_of_range_and_nonsense_say_what_exists(self):
        with self.assertRaisesRegex(edits.StoryboardEditError, "shots 1-5"):
            edits.shot_indices("6", 5)
        with self.assertRaisesRegex(edits.StoryboardEditError, "isn't a number"):
            edits.shot_indices("intro", 5)


class Edits(unittest.TestCase):
    def test_set_parses_json_values_and_dotted_paths_without_touching_the_input(self):
        original = board()
        result = edits.set_fields(original, "1-2", [edits.parse_assignment("crop_x=0.4"),
                                                    edits.parse_assignment("grade.saturation=1.15"),
                                                    edits.parse_assignment("mute=true")])
        self.assertEqual(result["shots"][0]["crop_x"], 0.4)
        self.assertEqual(result["shots"][1]["grade"], {"saturation": 1.15})
        self.assertIs(result["shots"][0]["mute"], True)
        self.assertNotIn("crop_x", original["shots"][0])

    def test_set_into_list_items_and_top_level(self):
        result = edits.set_fields(board(), "1", [edits.parse_assignment("text.0.y=24"),
                                                 edits.parse_assignment("text.0.text=Bond Street at night")])
        self.assertEqual(result["shots"][0]["text"][0], {"text": "Bond Street at night", "y": 24})
        top = edits.set_fields(board(), None, [edits.parse_assignment("audio.mode=ambient")])
        self.assertEqual(top["audio"]["mode"], "ambient")

    def test_unset(self):
        result = edits.unset_fields(board(), "2", ["speed", "missing.key"])
        self.assertNotIn("speed", result["shots"][1])

    def test_remove_keeps_chapters_on_their_shots(self):
        result = edits.remove_shots(board(), "2")
        self.assertEqual([s.get("clip", "map") for s in result["shots"]], ["a.mov", "map", "c.mov"])
        self.assertEqual(result["chapters"], [{"shot": 0, "title": "Intro"}, {"shot": 1, "title": "Soho"}, {"shot": 2, "title": "End"}])
        dropped = edits.remove_shots(board(), "3")
        self.assertEqual([c["title"] for c in dropped["chapters"]], ["Intro", "End"])

    def test_move_and_insert_keep_chapters_on_their_shots(self):
        moved = edits.move_shot(board(), "4", "1")
        self.assertEqual(moved["shots"][0]["clip"], "c.mov")
        self.assertEqual({c["title"]: c["shot"] for c in moved["chapters"]}, {"Intro": 1, "Soho": 3, "End": 0})
        inserted = edits.insert_shot(board(), "2", {"clip": "new.mov", "dur": 1})
        self.assertEqual(inserted["shots"][1]["clip"], "new.mov")
        self.assertEqual({c["title"]: c["shot"] for c in inserted["chapters"]}, {"Intro": 0, "Soho": 3, "End": 4})

    def test_check_names_the_shot_and_the_rule(self):
        self.assertEqual(edits.check(board()), [])
        bad = edits.set_fields(board(), "2", [edits.parse_assignment("crop_x=1.4"), edits.parse_assignment("dur=0")])
        bad["shots"][2].pop("dur")
        problems = edits.check(bad)
        self.assertTrue(any("shot 2" in p and "crop_x" in p for p in problems))
        self.assertTrue(any("shot 2" in p and "dur" in p for p in problems))
        self.assertTrue(any("shot 3" in p and "route map" in p for p in problems))

    def test_check_catches_a_keyframe_after_the_shot_ends(self):
        b = board()
        b["shots"][0]["keyframes"] = [{"t": 0, "zoom": 1.06}, {"t": 2.0, "zoom": 1.16}]
        self.assertEqual(edits.check(b), [])
        b["shots"][0]["keyframes"][1]["t"] = 2.03
        problems = edits.check(b)
        self.assertTrue(any("shot 1" in p and "keyframe 2" in p and "after the shot ends" in p for p in problems), problems)
        # a sped-up shot is judged by its on-screen length (dur 3 at 1.5x = 2 s)
        b = board()
        b["shots"][1]["keyframes"] = [{"t": 2.5}]
        self.assertTrue(any("shot 2" in p and "keyframe 1" in p for p in edits.check(b)))

    def test_check_judges_the_frame_exact_length_the_renderer_cuts(self):
        # dur 3.38 at 30 fps is cut at 101 frames = 3.3667 s, so a keyframe at 3.38 fails the render
        shot = {"clip": "a.mov", "dur": 3.38, "keyframes": [{"t": 0}, {"t": 3.38}]}
        self.assertTrue(any("keyframe 2" in p for p in edits.check({"shots": [shot]})))
        shot["keyframes"][1]["t"] = 3.3666
        self.assertEqual(edits.check({"shots": [shot]}), [])

    def test_a_retimed_shot_passes_check_and_the_renderer_at_any_speed(self):
        from ave.video.keyframe_motion import _parse
        fps = 30
        for speed in (1, 1.5):
            with self.subTest(speed=speed):
                old_length, new_length = 3.4, 101 / fps          # what beat snapping hands over: whole frames
                shot = {"clip": "a.mov", "dur": round(old_length * speed, 4), "speed": speed,
                        "keyframes": [{"t": 0, "zoom": 1.06}, {"t": 3.4, "zoom": 1.16}],
                        "text": [{"text": "Hook", "start": 0, "end": 3.4}, {"text": "Sub", "end": 1.7}]}
                fitted = edits.retime_shot(shot, old_length, new_length)
                fitted["dur"] = round(new_length * speed, 4)    # as `ave beats` writes it
                self.assertEqual(shot["keyframes"][1]["t"], 3.4, "the input is not changed")
                self.assertEqual(edits.check({"fps": fps, "shots": [fitted]}), [])
                rendered_length = edits.on_screen_length(fitted, fps)
                _parse(fitted["keyframes"], fitted, rendered_length)   # raises if the renderer would refuse it
                self.assertLessEqual(fitted["text"][0]["end"], rendered_length)
                self.assertAlmostEqual(fitted["text"][1]["end"], 1.7 * new_length / old_length, places=3)

    def test_retime_keeps_keyframes_strictly_increasing(self):
        from ave.video.keyframe_motion import _parse
        shot = {"clip": "a.mov", "dur": 3.0, "keyframes": [{"t": 0}, {"t": 3.2, "zoom": 1.1}, {"t": 3.5, "zoom": 1.2}]}
        fitted = edits.retime_shot(shot, 3.0, 2.9)
        self.assertEqual([k["t"] for k in fitted["keyframes"]], [0, 2.9])
        self.assertEqual(fitted["keyframes"][-1]["zoom"], 1.2, "the later keyframe's values win at the shared time")
        _parse(fitted["keyframes"], {**fitted, "dur": 2.9}, 2.9)

    def test_retime_with_no_change_returns_an_equal_copy(self):
        shot = {"clip": "a.mov", "dur": 2, "keyframes": [{"t": 2}]}
        fitted = edits.retime_shot(shot, 2.0, 2.0)
        self.assertEqual(fitted, shot)
        self.assertIsNot(fitted, shot)

    def test_rows_show_start_times_until_a_length_is_unknown(self):
        rows, total = edits.shot_rows(board())
        self.assertEqual([r["start"] for r in rows], ["0:00.0", "0:02.0", "0:04.0", "0:08.0"])
        self.assertEqual(rows[1]["flags"], "x1.5")
        self.assertEqual(rows[2]["source"], "map: to Soho")
        self.assertAlmostEqual(total, 10.0)
        open_ended = board()
        open_ended["shots"][1].pop("dur")
        rows, total = edits.shot_rows(open_ended, "3")
        self.assertEqual(rows[0]["start"], "?")
        self.assertIsNone(total)


class Command(unittest.TestCase):
    """`ave storyboard` end to end on a temporary media workspace."""

    def setUp(self):
        self.home = tempfile.mkdtemp()
        (Path(self.home) / "projects" / "reel").mkdir(parents=True)
        self.file = Path(self.home) / "projects" / "reel" / "storyboard.json"
        self.file.write_text(json.dumps(board()))

    def ave(self, *argv):
        return subprocess.run([sys.executable, "-m", "ave", "storyboard", "reel", *argv], cwd=REPO,
                              env={**os.environ, "AVE_HOME": self.home}, capture_output=True, text=True)

    def test_set_saves_and_prints_only_the_touched_shot(self):
        out = self.ave("set", "2", "crop_x=0.35")
        self.assertEqual(out.returncode, 0, out.stderr)
        self.assertEqual(json.loads(self.file.read_text())["shots"][1]["crop_x"], 0.35)
        self.assertIn("crop_x=0.35", out.stdout)
        self.assertNotIn("a.mov", out.stdout)

    def test_a_bad_edit_is_refused_and_the_file_is_unchanged(self):
        before = self.file.read_text()
        out = self.ave("set", "1", "crop_x=2")
        self.assertNotEqual(out.returncode, 0)
        self.assertIn("crop_x", out.stderr)
        self.assertEqual(self.file.read_text(), before)

    def test_show(self):
        out = self.ave("show")
        self.assertEqual(out.returncode, 0, out.stderr)
        self.assertIn("4 shots", out.stdout)
        self.assertIn("map: to Soho", out.stdout)


if __name__ == "__main__":
    unittest.main()
