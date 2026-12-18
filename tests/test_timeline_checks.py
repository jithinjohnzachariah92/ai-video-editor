"""timeline_checks against the real build_timeline (only the clip lookup and probe are faked), so these tests
check the promise that findings agree with the renderer, at any speed, and that every suggested fix clears."""
import json
import shlex
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

from ave import storyboard_edits as edits
from ave.render import timeline, timeline_checks
from ave.video.keyframe_motion import _parse

FPS = 30


def run(shots, clips):
    """Findings for these shots, with clips = {name: seconds}; a clip not in `clips` can't be found."""
    def resolve(name, *_):
        if name not in clips:
            raise SystemExit(f"clip not found: {name}")
        return Path(name)
    job = SimpleNamespace(fps=FPS, storyboard={"shots": shots}, project_dir=Path("."), source_dir=None)
    with mock.patch.object(timeline, "resolve_clip", side_effect=resolve), \
            mock.patch.object(timeline, "probe", side_effect=lambda path: {"duration": clips[str(path)]}):
        return timeline_checks.timeline_findings(job)


def apply(shots, findings):
    """Apply each finding's suggested `ave storyboard set` command to the shots, as the agent would."""
    board = {"shots": shots}
    for f in findings:
        if not f.get("command"):
            continue
        words = shlex.split(f["command"])           # bin/ave storyboard <p> set N field=value
        board = edits.set_fields(board, words[4], [edits.parse_assignment(w) for w in words[5:]])
    return board["shots"]


def rendered_lengths(shots, clips):
    job = SimpleNamespace(fps=FPS, storyboard={"shots": shots}, project_dir=Path("."), source_dir=None)
    with mock.patch.object(timeline, "resolve_clip", side_effect=lambda name, *_: Path(name)), \
            mock.patch.object(timeline, "probe", side_effect=lambda path: {"duration": clips[str(path)]}):
        return [s.length for s in timeline.build_timeline(job, timing_only=True)[0]]


class TimelineFindingsTest(unittest.TestCase):
    def assert_fix_clears(self, shots, clips):
        findings = run(shots, clips)
        self.assertTrue(findings, "expected something to fix")
        fixed = apply(shots, findings)
        self.assertEqual(run(fixed, clips), [], "applying every suggested command leaves nothing to find")
        for spec, length in zip(fixed, rendered_lengths(fixed, clips)):
            if spec.get("keyframes"):
                _parse(spec["keyframes"], spec, length)   # raises if the renderer would refuse it
        return findings

    def test_the_tree_short_last_shot(self):
        # dur 3.4 on a 3.38 s clip is cut at 101 frames = 3.3667 s; the keyframe at 3.4 stopped the render
        shots = [{"clip": "IMG_8615.MOV", "in": 0, "dur": 3.4, "keyframes": [{"t": 0}, {"t": 3.4}]}]
        found = self.assert_fix_clears(shots, {"IMG_8615.MOV": 3.381667})
        self.assertEqual([(f["level"], f["where"]) for f in found], [("warn", "shot 1"), ("fix", "shot 1")])

    def test_any_speed(self):
        for speed in (0.5, 2, 4):
            with self.subTest(speed=speed):
                shots = [{"clip": "a.mov", "dur": 3.5, "speed": speed, "keyframes": [{"t": 0}, {"t": 3.5 / speed}]}]
                self.assert_fix_clears(shots, {"a.mov": 3.381667})

    def test_several_late_keyframes_become_one_valid_move(self):
        shots = [{"clip": "a.mov", "dur": 3.4, "keyframes": [{"t": 0}, {"t": 3.38, "zoom": 1.1}, {"t": 3.4, "zoom": 1.2}]}]
        found = self.assert_fix_clears(shots, {"a.mov": 3.381667})
        self.assertEqual(sum(f["level"] == "fix" for f in found), 1, "one fix per shot")
        fixed = apply(shots, found)[0]["keyframes"]
        self.assertEqual(fixed[-1]["zoom"], 1.2, "the later keyframe's values win")

    def test_shots_that_fit_and_shots_without_dur_have_no_findings(self):
        shots = [{"clip": "a.mov", "in": 1.0, "dur": 2.0, "keyframes": [{"t": 0}, {"t": 2.0}]}, {"clip": "a.mov", "in": 9.0}]
        self.assertEqual(run(shots, {"a.mov": 10.0}), [])

    def test_route_maps_not_drawn_yet_are_skipped(self):
        self.assertEqual(run([{"route": {"overview": True}, "dur": 3}], {}), [])

    def test_a_missing_clip_is_one_warning_not_a_crash(self):
        found = run([{"clip": "gone.mov", "dur": 2}], {})
        self.assertEqual(len(found), 1)
        self.assertEqual(found[0]["level"], "warn")
        self.assertIn("timing not checked", found[0]["problem"])
        self.assertIn("gone.mov", found[0]["problem"])

    def test_a_storyboard_the_renderer_cant_load_is_one_warning(self):
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / "storyboard.json"
            path.write_text(json.dumps({"format": "cinemascope", "shots": [{"clip": "a.mov", "dur": 2}]}))
            found = timeline_checks.storyboard_timeline_findings(path)
        self.assertEqual([f["level"] for f in found], ["warn"])
        self.assertIn("timing not checked", found[0]["problem"])


if __name__ == "__main__":
    unittest.main()
