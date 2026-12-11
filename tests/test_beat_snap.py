import unittest
from types import SimpleNamespace

from ave.render.beat_snap import (MIN_SHOT, SnapShot, beat_share, cut_grid, is_music_led, snap_cuts,
                                  timeline_beats)
from ave.render.timeline import build_timeline

FPS = 30
BEATS_120 = [i * 0.5 for i in range(40)]


def shots(*lengths, available=100.0, talking=()):
    return [SnapShot(length, available, 1.0, i not in talking) for i, length in enumerate(lengths)]


def cut_times(lengths):
    out, t = [], 0.0
    for length in lengths[:-1]:
        t += length
        out.append(t)
    return out


class SnapCuts(unittest.TestCase):
    def test_moves_each_cut_onto_the_nearest_beat_changing_only_the_shot_before(self):
        lengths, report = snap_cuts(shots(2.1, 3.2, 1.9, 2.0), BEATS_120, FPS)
        for t in cut_times(lengths):
            self.assertLess(min(abs(b - t) for b in BEATS_120), 0.5 / FPS + 1e-9)
        self.assertAlmostEqual(lengths[-1], 2.0)                    # no cut after the last shot
        self.assertTrue(all(r[3] == "snapped" for r in report))

    def test_talking_shots_keep_their_cuts(self):
        lengths, _ = snap_cuts(shots(2.1, 3.2, 1.9, talking={1}), BEATS_120, FPS)
        self.assertAlmostEqual(lengths[0], 2.1)                     # the cut into the talking shot
        self.assertAlmostEqual(lengths[1], 3.2)                     # and the cut out of it

    def test_never_asks_for_more_clip_than_exists_or_makes_a_shot_too_short(self):
        lengths, report = snap_cuts(shots(2.1, 2.0, available=2.15), [0.0, 2.3, 4.0], FPS)
        self.assertAlmostEqual(lengths[0], 2.1)
        self.assertEqual(report[0][3], "no beat within reach the clip allows")
        lengths, _ = snap_cuts(shots(0.55, 2.0), [0.35, 3.0], FPS)
        self.assertGreaterEqual(lengths[0], MIN_SHOT)

    def test_cuts_out_of_reach_are_left_and_reported(self):
        lengths, report = snap_cuts(shots(2.0, 2.0), [0.0, 3.0], FPS)
        self.assertAlmostEqual(lengths[0], 2.0)
        self.assertEqual(report[0][3], "no beat within 0.25s")

    def test_lengths_stay_whole_frames(self):
        lengths, _ = snap_cuts(shots(2.1, 3.2, 1.9), [i * 0.517 for i in range(40)], FPS)
        self.assertTrue(all(abs(length * FPS - round(length * FPS)) < 1e-9 for length in lengths))


class Grid(unittest.TestCase):
    def test_the_bed_loops_so_its_beats_do(self):
        self.assertEqual(timeline_beats([0.5, 1.5], 2.0, 5.0), [0.5, 1.5, 2.5, 3.5, 4.5])

    def test_slow_songs_add_half_beats_fast_ones_keep_beats(self):
        fast, grid = cut_grid([i * 0.5 for i in range(5)])
        self.assertEqual((grid, len(fast)), ("beat", 5))
        slow, grid = cut_grid([0.0, 0.86, 1.72])
        self.assertEqual(grid, "half-beat")
        for got, want in zip(slow, [0.0, 0.43, 0.86, 1.29, 1.72]):
            self.assertAlmostEqual(got, want)

    def test_music_led_means_the_bed_plays_under_the_shot(self):
        self.assertTrue(is_music_led({}, "mix") and is_music_led({"music": True}, "music"))
        self.assertFalse(is_music_led({"music": False}, "mix") or is_music_led({"music": "pauses"}, "mix"))
        self.assertFalse(is_music_led({}, "original"))

    def test_share_on_beat(self):
        self.assertAlmostEqual(beat_share([1.0, 2.0, 2.2], [1.0, 2.0], FPS), 2 / 3)
        self.assertIsNone(beat_share([], [1.0], FPS))


class TimingOnly(unittest.TestCase):
    def test_unrendered_map_shots_are_timed_from_their_dur(self):
        job = SimpleNamespace(fps=FPS, storyboard={"shots": [{"route": {"to": "x"}, "dur": 4.01}]})
        shots_, total = build_timeline(job, timing_only=True)
        self.assertAlmostEqual(total, 120 / FPS)
        self.assertAlmostEqual(shots_[0].length, 4.0)


if __name__ == "__main__":
    unittest.main()
