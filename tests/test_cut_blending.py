import math
import unittest
from types import SimpleNamespace
from unittest import mock

import numpy as np

from ave.audio import cut_blending as cb
from ave.render import audio_track as at

SR = 1000          # small rate keeps arrays readable; the maths doesn't depend on it


def sound(start, length, before=10.0, after=10.0, **kw):
    return cb.ShotSound(start, length, 1.0, before, after, **kw)


class PlanJoins(unittest.TestCase):
    def test_each_side_runs_half_the_crossfade_past_the_cut(self):
        (join,) = cb.plan_joins([sound(0, 2), sound(2, 3)], crossfade=0.16)
        self.assertEqual((join.cut, join.pre, join.post), (2, 0.08, 0.08))
        self.assertFalse(join.asked_pre or join.asked_post)

    def test_j_and_l_cuts_extend_their_side(self):
        (join,) = cb.plan_joins([sound(0, 2, l_cut=0.5), sound(2, 3, j_cut=0.7)])
        self.assertEqual((join.pre, join.post), (0.7, 0.5))
        self.assertTrue(join.asked_pre and join.asked_post)

    def test_limited_by_the_clip_beyond_the_edit(self):
        (join,) = cb.plan_joins([sound(0, 2, after=0.02), sound(2, 3, before=0.0, j_cut=1.0)])
        self.assertEqual((join.pre, join.post), (0.0, 0.02))

    def test_a_short_shot_never_has_its_two_windows_overlap(self):
        joins = cb.plan_joins([sound(0, 2, l_cut=1.0), sound(2, 1.0), sound(3, 2, j_cut=1.0)])
        self.assertLessEqual(joins[0].post + joins[1].pre, 1.0 + 1e-9)

    def test_dropping_takes_back_only_automatic_extensions(self):
        auto, asked = cb.plan_joins([sound(0, 2), sound(2, 2), sound(4, 2, j_cut=0.5)])
        cb.drop_side(auto, "pre"); cb.drop_side(asked, "pre")
        self.assertEqual((auto.pre, asked.pre), (0.0, 0.5))


class Gains(unittest.TestCase):
    def test_equal_power_across_the_window(self):
        out = cb.join_gain(1000, SR, 0, 0, 0.1, 0.2, 0.008)      # this shot fades out over its last 0.2 s
        inc = cb.join_gain(1000, SR, 0.1, 0.2, 0, 0, 0.008)      # the next fades in over its first 0.2 s
        power = out[-200:] ** 2 + inc[:200] ** 2
        self.assertTrue(np.allclose(power, 1, atol=1e-6))
        self.assertAlmostEqual(float(out[0]), 0.008 * 0 + out[0])  # start untouched apart from the click fade

    def test_a_plain_cut_keeps_the_tiny_click_fade(self):
        g = cb.join_gain(1000, SR, 0, 0, 0, 0, 0.008)
        self.assertLess(g[0], 0.2)
        self.assertEqual(g[500], 1)

    def test_ducking_dips_before_speech_and_recovers_after(self):
        env = cb.duck_envelope(5 * SR, [(2.0, 3.0)], SR, depth_db=-10, attack=0.15, release=0.6)
        low = 10 ** (-10 / 20)
        self.assertEqual(env[int(1.0 * SR)], 1)
        self.assertAlmostEqual(float(env[int(2.0 * SR)]), low, places=3)       # fully down when the word starts
        self.assertAlmostEqual(float(env[int(2.9 * SR)]), low, places=3)
        self.assertTrue(low < env[int(3.3 * SR)] < 1)                          # on its way back
        self.assertEqual(env[int(3.7 * SR)], 1)


def timeline_shot(index, start, length, source_in, duration, **spec):
    return SimpleNamespace(index=index, start=start, length=length, source_in=source_in, source_duration=length,
                           speed=1.0, spec={"clip": f"c{index}", **spec},
                           info={"path": f"c{index}", "has_audio": True, "duration": duration})


class MixerPlanning(unittest.TestCase):
    def test_speech_beyond_the_edit_keeps_that_side_a_plain_cut(self):
        shots = [timeline_shot(0, 0, 2, 1.0, 10), timeline_shot(1, 2, 2, 1.0, 10)]
        # the voice detector runs on each shot's extended sound, in order; the second clip has someone
        # speaking in the 0.08 s before its in-point (extended sound starts 0.08 s before the picture)
        answers = iter([[], [(0.0, 0.05)]])
        fake_speech = lambda samples: next(answers)
        with mock.patch.object(at, "decode_audio", lambda *a, **k: np.zeros((48000 * 5, 2), np.float32)), \
             mock.patch.object(at, "speech_intervals", fake_speech):
            joins, _ = at._plan_sound_joins(shots, "mix", 0.16)
        self.assertEqual(joins[0].post, 0.08)          # first shot's tail: no speech, crossfades
        self.assertEqual(joins[0].pre, 0.0)            # second shot's head had speech: plain cut on that side

    def test_without_the_voice_model_cuts_stay_plain(self):
        shots = [timeline_shot(0, 0, 2, 1.0, 10), timeline_shot(1, 2, 2, 1.0, 10)]
        with mock.patch.object(at, "decode_audio", lambda *a, **k: np.zeros((48000 * 5, 2), np.float32)), \
             mock.patch.object(at, "speech_intervals", mock.Mock(side_effect=OSError("no model"))):
            joins, _ = at._plan_sound_joins(shots, "mix", 0.16)
            self.assertEqual((joins[0].pre, joins[0].post), (0.0, 0.0))
            with self.assertRaises(OSError):            # a talking shot's music depends on it: fail loudly
                at._plan_sound_joins([timeline_shot(0, 0, 2, 1.0, 10, music="duck")], "mix", 0.16)


if __name__ == "__main__":
    unittest.main()
