import unittest
from pathlib import Path
from types import SimpleNamespace

from ave.audio.music_cues import cue_gain, cue_spans, resolve_time
from ave.render.video_segments import SegmentPlan, signature_overlay
from ave.video.signature_animation import Signature, signature_settings


class MusicCueTest(unittest.TestCase):
    def test_resolve_time(self):
        self.assertEqual(resolve_time("end", 100), 100)
        self.assertEqual(resolve_time(-5, 100), 95)
        self.assertEqual(resolve_time(12.5, 100), 12.5)

    def test_spans_clip_to_video_and_drop_empty(self):
        spans = cue_spans([{"start": 90, "end": "end"}, {"start": 120, "end": 130}, {"start": -10, "end": -2}], 100)
        self.assertEqual([(s, e) for s, e, _ in spans], [(90, 100), (90, 98)])

    def test_gain_level_and_fades(self):
        g = cue_gain(100, 10, -20, 1.0, 2.0)            # 10 s at 10 samples/s
        self.assertAlmostEqual(float(g[0]), 0.0)
        self.assertAlmostEqual(float(g[50]), 0.1, places=5)   # -20 dB
        self.assertAlmostEqual(float(g[-1]), 0.0)

    def test_gain_keyframes_rise(self):
        g = cue_gain(100, 10, -30, 0, 0, [[0, -30], [5, -30], [8, -10]])
        self.assertAlmostEqual(float(g[20]), 10 ** (-30 / 20), places=5)
        self.assertAlmostEqual(float(g[95]), 10 ** (-10 / 20), places=5)
        self.assertGreater(g[70], g[50])


def _shot(start, length):
    return SimpleNamespace(start=start, length=length, source_in=1.0, source_duration=length,
                           info={"path": "/clips/a.mov"})


class SignatureOverlayTest(unittest.TestCase):
    sig = Signature(Path("/w/signature_ab.mov"), start=95.0, duration=5.0)

    def test_only_overlapping_shots(self):
        self.assertIsNone(signature_overlay(self.sig, _shot(80, 15)))       # ends exactly at 95
        self.assertEqual(signature_overlay(self.sig, _shot(90, 8))[1], 5.0)  # sig starts 5 s into shot
        self.assertEqual(signature_overlay(self.sig, _shot(97, 3))[1], -2.0) # shot starts 2 s into sig
        self.assertIsNone(signature_overlay(None, _shot(90, 8)))

    def test_ffmpeg_args_offset_into_shot(self):
        plan = SegmentPlan(_shot(90, 8), "scale=3840:2160", Path("o.mp4"), (self.sig.path, 5.0))
        args = plan.ffmpeg_args()
        graph = args[args.index("-filter_complex") + 1]
        self.assertIn("setpts=PTS-STARTPTS+5.000/TB", graph)
        self.assertIn("[0:v]scale=3840:2160[base]", graph)
        self.assertEqual(args[-2:], ["-map", "[v]"])

    def test_ffmpeg_args_skip_into_animation(self):
        plan = SegmentPlan(_shot(97, 3), "scale=3840:2160", Path("o.mp4"), (self.sig.path, -2.0))
        args = plan.ffmpeg_args()
        i = args.index(str(self.sig.path))
        self.assertEqual(args[i - 3:i - 1], ["-ss", "2.000"])

    def test_plain_shot_keeps_vf(self):
        args = SegmentPlan(_shot(10, 3), "scale=3840:2160", Path("o.mp4")).ffmpeg_args()
        self.assertEqual(args[-2:], ["-vf", "scale=3840:2160"])

    def test_settings_validation(self):
        self.assertIsNone(signature_settings({}))
        with self.assertRaises(SystemExit):
            signature_settings({"signature": {"dots": "d.png"}})
        with self.assertRaises(SystemExit):
            signature_settings({"signature": {"letters": "l.png", "duration": 1.0}})


if __name__ == "__main__":
    unittest.main()
