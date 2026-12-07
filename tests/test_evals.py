import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from ave import evals

REPO = Path(__file__).resolve().parent.parent
STYLE = {"title": {"size": 8.0, "y": 30}, "label": {"size": 6.0, "y": 60}}


def approved():
    return {"format": "vertical", "audio": {"mode": "mix"},
            "shots": [{"clip": "a.mov", "in": 0, "dur": 2, "text": [{"text": "Hook", "style": "title"}]},
                      {"clip": "b.mov", "in": 1, "dur": 3, "music": "pauses"},
                      {"clip": "c.mov", "in": 0, "dur": 2},
                      {"clip": "d.mov", "in": 2, "dur": 3, "text": [{"text": "Soho", "style": "label"}]}],
            "chapters": [{"shot": 0, "title": "Start"}]}


class Snapshots(unittest.TestCase):
    def test_same_storyboard_same_decisions_and_a_change_is_described(self):
        before = evals.snapshot(approved(), STYLE)
        self.assertEqual(evals.compare(before, evals.snapshot(approved(), STYLE)), [])
        longer = approved()
        longer["shots"][1]["dur"] = 4
        diffs = evals.compare(before, evals.snapshot(longer, STYLE))
        self.assertTrue(any(d.startswith("total_seconds") for d in diffs))
        self.assertTrue(any(d.startswith("shot_starts") for d in diffs))


class Scores(unittest.TestCase):
    def test_the_approved_storyboard_scores_clean(self):
        result = evals.score_against_baseline(approved(), approved(), STYLE, {})
        self.assertTrue(result["passed"])
        self.assertEqual(result["regressions"], [])

    def test_regressions_are_what_the_approved_passes_and_the_candidate_fails(self):
        worse = approved()
        worse["shots"][0]["text"] = []
        worse["shots"] = worse["shots"][:1]
        result = evals.score_against_baseline(worse, approved(), STYLE, {})
        self.assertEqual(set(result["regressions"]), {"hook", "length", "same_strong_clips"})

    def test_only_talking_shots_are_judged_for_mid_sentence_cuts(self):
        speech = {"b.mov": [[1.2, 3.6]], "c.mov": [[0.0, 5.0]]}   # b: 1.0-4.0 spans the speech; c is under the music bed
        self.assertEqual(evals.cuts_inside_speech(approved(), speech), [])
        cut = approved()
        cut["shots"][1]["dur"] = 2          # b now ends at 3.0, inside the speech
        self.assertEqual(evals.cuts_inside_speech(cut, speech), [(2, "out", 3.0)])
        background = approved()
        background["audio"]["mode"] = "original"
        background["shots"][2]["audio_db"] = -14
        self.assertEqual(evals.cuts_inside_speech(background, speech), [])
        background["shots"][2]["audio_db"] = 0
        self.assertEqual(evals.cuts_inside_speech(background, speech), [(3, "out", 2.0)])

    def test_a_criterion_the_approved_video_also_fails_is_not_a_regression(self):
        speech = {"b.mov": [[1.2, 3.6]]}
        both = approved()
        both["shots"][1]["dur"] = 2
        result = evals.score_against_baseline(both, both, STYLE, speech)
        self.assertFalse(result["checks"]["no_mid_sentence_cuts"]["passed"])
        self.assertEqual(result["regressions"], [])


class Command(unittest.TestCase):
    def test_freeze_check_score_end_to_end(self):
        home = Path(tempfile.mkdtemp())
        project = home / "projects" / "reel"
        project.mkdir(parents=True)
        (project / "storyboard.json").write_text(json.dumps(approved()))
        (project / "conversation.jsonl").write_text(
            json.dumps({"kind": "user", "text": "Make a 10 s reel of Soho", "source": None}) + "\n")
        env = {**os.environ, "AVE_HOME": str(home)}
        ave = lambda *a: subprocess.run([sys.executable, "-m", "ave", "eval", *a], cwd=REPO, env=env, capture_output=True, text=True)
        frozen = ave("freeze", "reel")
        self.assertEqual(frozen.returncode, 0, frozen.stderr)
        case = json.loads((home / "evals" / "reel" / "case.json").read_text())
        self.assertEqual(case["brief"], "Make a 10 s reel of Soho")
        self.assertEqual(ave("check").returncode, 0)
        self.assertEqual(ave("score", "reel", "reel").returncode, 0)
        worse = approved()
        worse["shots"] = worse["shots"][2:]
        (home / "worse.json").write_text(json.dumps(worse))
        scored = ave("score", "reel", str(home / "worse.json"))
        self.assertEqual(scored.returncode, 1)
        self.assertIn("regression", scored.stdout)


if __name__ == "__main__":
    unittest.main()
