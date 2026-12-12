import unittest

import numpy as np

from ave.audio.beat_tracking import ANALYSIS_RATE as R, analyse

FRAME_30FPS = 1 / 30


def click_track(bpm, first=0.41, seconds=40, seed=0):
    signal = np.random.default_rng(seed).normal(0, 0.02, int(seconds * R)).astype(np.float32)
    clicks = np.arange(first, seconds - 0.05, 60 / bpm)
    n = int(0.03 * R)
    click = (np.sin(2 * np.pi * 1000 * np.arange(n) / R) * np.exp(-np.arange(n) / (0.005 * R))).astype(np.float32)
    for t in clicks:
        i = int(t * R)
        signal[i:i + n] += click
    return signal, clicks


class BeatTracking(unittest.TestCase):
    def test_finds_tempo_and_every_beat_within_a_frame(self):
        for bpm, first in ((72, 0.2), (96, 0.83), (116, 0.05), (140, 0.9), (165, 0.41)):
            with self.subTest(bpm=bpm):
                signal, clicks = click_track(bpm, first, seed=bpm)
                result = analyse(signal)
                self.assertAlmostEqual(result["bpm"] / bpm, 1, delta=0.02)
                signed = [b - clicks[np.argmin(abs(clicks - b))] for b in result["beats"]]
                self.assertLess(max(map(abs, signed)), 0.025)          # well inside one 30 fps frame
                self.assertLess(abs(np.mean(signed)), 0.005)           # and no lean early or late
                self.assertGreaterEqual(len(result["beats"]), len(clicks) - 2)

    def test_a_very_fast_song_may_read_at_half_tempo_but_every_beat_is_real(self):
        signal, clicks = click_track(186, seed=186)
        result = analyse(signal)
        self.assertTrue(any(abs(result["bpm"] / t - 1) < 0.02 for t in (186, 93)))
        self.assertLess(max(min(abs(clicks - b)) for b in result["beats"]), FRAME_30FPS)

    def test_no_pulse_no_beats(self):
        self.assertEqual(analyse(np.zeros(20 * R, np.float32))["beats"], [])
        self.assertEqual(analyse(np.zeros(1000, np.float32))["beats"], [])


class FinishedVideo(unittest.TestCase):
    """A finished video's cuts make sounds of their own; analyse(ignore_times=cuts) must neither find cuts
    "on the beat" because of them nor lose the beat when the cuts really are on it."""

    def edit(self, cuts, bpm=116, seconds=30):
        signal, clicks = click_track(bpm, 0.3, seconds, seed=7)
        offbeats = clicks[:-1] + 30 / bpm      # off-beats at 85% of the beat: strong enough that, with the
        # cut beats hidden, the chain locks onto them unless the phase is settled (this test fails without it)
        n = int(0.03 * R)
        click = (np.sin(2 * np.pi * 1000 * np.arange(n) / R) * np.exp(-np.arange(n) / (0.005 * R))).astype(np.float32)
        for t in offbeats:
            i = int(t * R)
            signal[i:i + n] += 0.85 * click
        rng = np.random.default_rng(1)
        bounds = [0.0] + list(cuts) + [seconds]
        for k, (a, b) in enumerate(zip(bounds, bounds[1:])):  # each shot's own room noise: a jump at every cut
            i, j = int(a * R), int(b * R)
            signal[i:j] += rng.normal(0, 0.05 + 0.1 * (k % 3), j - i).astype(np.float32)
        return signal, clicks

    def share(self, beats, cuts):
        return np.mean([min(abs(np.asarray(beats) - c)) <= 2 / 30 for c in cuts])

    def test_cuts_on_every_other_beat_are_found_on_it(self):
        _, clicks = click_track(116, 0.3, 30)
        cuts = [c for c in clicks[2::2] if c < 29]
        signal, _ = self.edit(cuts)
        self.assertGreater(self.share(analyse(signal, ignore_times=cuts)["beats"], cuts), 0.8)

    def test_cuts_between_beats_are_not(self):
        _, clicks = click_track(116, 0.3, 30)
        cuts = [c + 0.13 for c in clicks[2::2] if c < 29]
        signal, _ = self.edit(cuts)
        self.assertLess(self.share(analyse(signal, ignore_times=cuts)["beats"], cuts), 0.2)


if __name__ == "__main__":
    unittest.main()
