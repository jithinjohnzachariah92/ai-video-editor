import tempfile
import unittest
from pathlib import Path
from unittest import mock

from ave.analysis import render_checks as rc
from ave.commands.check_video import parse_measurements
from ave.workspace_paths import FONTS

STYLE = {"title": {"size": 8.0, "y": 25}, "label": {"size": 5.5, "y": 82, "box": True, "box_pad": 1.0}}


def story(fmt="vertical", texts=None, overlays=None):
    shots = [{"clip": "a.mov", "dur": 2, "text": [t]} for t in (texts or [])]
    return {"format": fmt, "shots": shots or [{"clip": "a.mov", "dur": 2}], "overlays": overlays or []}


class TextChecks(unittest.TestCase):
    def setUp(self):
        # widths from the fallback estimate, so the tests don't depend on font files being installed
        patcher = mock.patch.object(rc, "FONTS", Path(tempfile.mkdtemp()))
        patcher.start()
        self.addCleanup(patcher.stop)

    def test_a_label_low_in_a_short_is_under_the_player_and_the_fix_says_where_to_move_it(self):
        findings = rc.text_findings(story(texts=[{"text": "Covent Garden", "style": "label"}]), STYLE)
        under = [f for f in findings if "subscribe area" in f["problem"]]
        self.assertEqual(len(under), 1)
        self.assertEqual(under[0]["where"], "shot 1")
        self.assertEqual(under[0]["level"], "fix")
        self.assertRegex(under[0]["command"], r"^bin/ave storyboard <p> set 1 text\.0\.y=7\d$")
        moved_to = int(under[0]["command"].rsplit("=", 1)[1])
        moved = rc.text_findings(story(texts=[{"text": "Covent Garden", "style": "label", "y": moved_to}]), STYLE)
        self.assertFalse([f for f in moved if "subscribe area" in f["problem"]])

    def test_small_text_is_a_warning_and_a_style_can_set_its_own_minimum(self):
        small = rc.text_findings(story(texts=[{"text": "Hi", "style": "label", "y": 50}]), STYLE)
        self.assertTrue(any("small to read" in f["problem"] and f["level"] == "warn" for f in small))
        relaxed = rc.text_findings(story(texts=[{"text": "Hi", "style": "label", "y": 50}]), {**STYLE, "min_text_size": 5})
        self.assertFalse(any("small to read" in f["problem"] for f in relaxed))

    def test_text_at_the_top_under_the_top_bar(self):
        findings = rc.text_findings(story(texts=[{"text": "Hook", "style": "title", "y": 2}]), STYLE)
        self.assertTrue(any("top bar" in f["problem"] for f in findings))

    def test_the_shorts_player_only_matters_for_vertical_videos(self):
        landscape = rc.text_findings(story("landscape", texts=[{"text": "Soho", "style": "label", "y": 90}]),
                                     {"label": {"size": 4.5, "y": 90}})
        self.assertEqual(landscape, [])

    def test_overlays_are_checked_and_named_by_time(self):
        findings = rc.text_findings(story(overlays=[{"text": "Full route on my channel", "style": "label", "start": 20, "end": 24}]), STYLE)
        self.assertTrue(findings)
        self.assertEqual(findings[0]["where"], "overlay 1 (at 20s)")
        self.assertIsNone(findings[0]["command"])

    def test_long_text_wraps_at_the_style_margins(self):
        lines = rc.wrap_lines("one two three four five six seven eight nine ten", None, 100, 600)
        self.assertGreater(len(lines), 1)
        self.assertTrue(all(len(l) * 100 * 0.33 <= 600 or " " not in l for l in lines))


@unittest.skipUnless((FONTS / "Poppins-Bold.ttf").exists(), "needs the installed Poppins font")
class LibassScale(unittest.TestCase):
    def test_poppins_em_ratio_matches_libass(self):
        # measured by rendering Poppins Bold at ASS size 281 with libass: the line was 1577 px wide
        self.assertAlmostEqual(rc.libass_em_ratio(FONTS / "Poppins-Bold.ttf"), 0.5675, places=3)
        font = rc._font({"bold": True}, 281)
        self.assertAlmostEqual(rc._text_width(font, "£11 SALT BEEF BAGEL", 281), 1577, delta=15)


class AudioAndPicture(unittest.TestCase):
    def test_loudness_off_target_and_clipping(self):
        self.assertEqual(rc.audio_findings(-14.4, -1.5, -14.0), [])
        quiet = rc.audio_findings(-17.2, -3.0, -14.0)
        self.assertIn("3.2 LU quieter", quiet[0]["problem"])
        clipping = rc.audio_findings(-14.0, -0.2, -14.0)
        self.assertEqual(clipping[0]["level"], "fix")

    def test_black_gaps_mid_video_but_not_intended_fades_at_the_ends(self):
        found = rc.black_findings([(0.0, 0.5), (12.0, 13.2), (20.0, 20.1), (59.5, 60.0)], 60.0)
        self.assertEqual([f["where"] for f in found], ["12.0-13.2s"])

    def test_reads_ffmpeg_measurements(self):
        log = ("[blackdetect @ 0x1] black_start:12 black_end:13.2 black_duration:1.2\n"
               "  Integrated loudness:\n    I:         -14.3 LUFS\n  True peak:\n    Peak:       -1.4 dBFS\n")
        self.assertEqual(parse_measurements(log), (-14.3, -1.4, [(12.0, 13.2)]))


if __name__ == "__main__":
    unittest.main()


class FindingCodes(unittest.TestCase):
    """Every finding names its kind with a stable code, so the platform dashboard can tell when a later check of the
    same video no longer reports it (resolved). The wording can change; the code must not."""

    def test_audio_and_black_findings(self):
        from ave.analysis.render_checks import audio_findings, black_findings
        codes = {f["code"] for f in audio_findings(-20, -0.2, -14) + black_findings([(10.0, 12.0)], 60)}
        self.assertEqual(codes, {"loudness_off", "true_peak", "black_gap"})

    def test_face_problems_all_have_codes(self):
        import inspect
        from ave.analysis import face_check
        source = inspect.getsource(face_check.framing_problems)
        for problem in face_check.FACE_CODES:        # every problem framing_problems can report has a code
            self.assertIn(problem, source)
        self.assertEqual(set(face_check.FACE_CODES.values()), {"face_too_close", "face_cut_top", "face_half_out"})

    def test_caption_findings(self):
        from ave.talking.caption_check import caption_findings
        words = [{"word": "hello"}] * 3
        codes = {f["code"] for f in caption_findings("c.mov", words, [[0, 30]], "ml")}
        self.assertTrue(codes <= {"caption_translated", "caption_missing_words"} and codes)
