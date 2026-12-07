import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from ave.talking import tighten as t

REPO = Path(__file__).resolve().parent.parent


class KeepRanges(unittest.TestCase):
    def test_keeps_speech_with_room_and_cuts_long_pauses_only(self):
        speech = [[1.0, 3.0], [3.3, 5.0], [7.0, 9.0]]           # a 0.3 s breath, then a 2 s pause
        self.assertEqual(t.keep_ranges(0, 10, speech), [(0.88, 5.2), (6.88, 9.2)])

    def test_no_speech_data_keeps_the_shot_whole(self):
        self.assertEqual(t.keep_ranges(2, 6, []), [(2, 6)])

    def test_a_tiny_stretch_joins_its_neighbour(self):
        self.assertEqual(t.keep_ranges(0, 10, [[1.0, 3.0], [4.0, 4.1]]), [(0.88, 4.3)])


class RestartedTakes(unittest.TestCase):
    def test_a_phrase_started_again_is_dropped(self):
        words = [{"w": w, "s": s, "e": s + 0.3} for w, s in
                 [("So", 1.0), ("we", 1.3), ("are", 1.6), ("going", 1.9), ("So", 3.0), ("we", 3.3), ("are", 3.6), ("heading", 3.9), ("to", 4.2), ("London", 4.5)]]
        self.assertEqual(t.restarted_takes(words, 0, 10), [(1.0, 2.2)])
        self.assertEqual(t.subtract([(0.88, 5.0)], [(1.0, 2.2)]), [(0.88, 1.0), (2.2, 5.0)])


class Shots(unittest.TestCase):
    def test_a_shot_becomes_pieces_with_punch_in_and_its_title_on_the_first(self):
        shot = {"clip": "a.mov", "in": 0, "dur": 10, "music": "pauses", "fade_out": 0.5,
                "text": [{"text": "Hello guys", "style": "title", "end": 6}]}
        pieces, kept, original = t.tighten_shot(shot, [[1.0, 3.0], [7.0, 9.0]])
        self.assertEqual([(p["in"], p["dur"]) for p in pieces], [(0.88, 2.32), (6.88, 2.32)])
        self.assertNotIn("zoom", pieces[0])
        self.assertEqual(pieces[1]["zoom"], 1.08)
        self.assertEqual(pieces[0]["text"][0]["end"], 2.32)
        self.assertNotIn("text", pieces[1])
        self.assertNotIn("fade_out", pieces[0])
        self.assertEqual(pieces[1]["fade_out"], 0.5)
        self.assertEqual((kept, original), (4.64, 10.0))

    def test_keyframed_shots_keep_their_own_camera(self):
        shot = {"clip": "a.mov", "in": 0, "dur": 10, "keyframes": [{"t": 0, "zoom": 1.1}]}
        pieces, _, _ = t.tighten_shot(shot, [[1.0, 3.0], [7.0, 9.0]])
        self.assertTrue(all("zoom" not in p for p in pieces))

    def test_the_storyboard_keeps_chapters_on_their_shots_and_skips_unscanned_clips(self):
        board = {"shots": [{"clip": "a.mov", "in": 0, "dur": 10}, {"clip": "b.mov", "dur": 2}, {"clip": "c.mov", "in": 0, "dur": 4}],
                 "chapters": [{"shot": 0, "title": "Intro"}, {"shot": 2, "title": "Later"}]}
        updated, report = t.tighten_storyboard(board, {0, 2}, {"a.mov": [[1.0, 3.0], [7.0, 9.0]]})
        self.assertEqual(len(updated["shots"]), 4)
        self.assertEqual(updated["chapters"], [{"shot": 0, "title": "Intro"}, {"shot": 3, "title": "Later"}])
        self.assertEqual(report[1]["skipped"], "no speech data (scan the footage first)")


class Command(unittest.TestCase):
    def test_dry_run_changes_nothing_and_a_real_run_saves_checked(self):
        home = Path(tempfile.mkdtemp())
        (home / "projects" / "vlog").mkdir(parents=True)
        (home / "_working" / "_shared" / "scans" / "day").mkdir(parents=True)
        board = {"format": "landscape", "audio": {"mode": "original"}, "shots": [{"clip": "a.mov", "in": 0, "dur": 10}]}
        (home / "projects" / "vlog" / "storyboard.json").write_text(json.dumps(board))
        (home / "_working" / "_shared" / "scans" / "day" / "clips.json").write_text(json.dumps([{"name": "a.mov", "speech": [[1, 3], [7, 9]]}]))
        env = {**os.environ, "AVE_HOME": str(home)}
        run = lambda *a: subprocess.run([sys.executable, "-m", "ave", "tighten", "vlog", "--shots", "1", *a], cwd=REPO, env=env, capture_output=True, text=True)
        dry = run("--dry-run")
        self.assertEqual(dry.returncode, 0, dry.stderr)
        self.assertIn("10.0s -> 4.6s in 2 piece(s)", dry.stdout)
        self.assertEqual(json.loads((home / "projects" / "vlog" / "storyboard.json").read_text()), board)
        real = run()
        self.assertEqual(real.returncode, 0, real.stderr)
        self.assertEqual(len(json.loads((home / "projects" / "vlog" / "storyboard.json").read_text())["shots"]), 2)


if __name__ == "__main__":
    unittest.main()
