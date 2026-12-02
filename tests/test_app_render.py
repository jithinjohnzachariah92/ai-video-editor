import dataclasses
import unittest

from ave.commands.render_video import app_job
from ave.commands.tempo import snap_length


class TempoTests(unittest.TestCase):
    def test_snaps_to_the_nearest_whole_cut(self):
        unit = 2 * 60 / 104                       # 2 beats at 104 BPM = 1.154 s
        self.assertAlmostEqual(snap_length(2.0, 10, unit), 2 * unit)
        self.assertAlmostEqual(snap_length(0.3, 10, unit), unit)          # never shorter than one cut

    def test_never_asks_for_more_clip_than_exists(self):
        unit = 1.0
        self.assertEqual(snap_length(2.6, 2.4, unit), 2.0)               # 3 cuts won't fit: round down
        self.assertIsNone(snap_length(0.8, 0.8, unit))                    # not even one cut: leave the shot


class AppRenderTests(unittest.TestCase):
    def run_app(self, audio, shots=None):
        @dataclasses.dataclass
        class Job:
            storyboard: dict
        return app_job(Job({"name": "s", "audio": audio, "shots": shots or [{"clip": "a.mov", "music": False}]})).storyboard

    def test_music_goes_and_the_shots_own_sound_stays(self):
        sb = self.run_app({"mode": "mix", "music": "tune.wav", "music_db": -18, "cues": [{"music": "sig.wav", "at": 0}]})
        self.assertEqual(sb["audio"], {"mode": "original", "music_db": -18})
        self.assertNotIn("music", sb["shots"][0])

    def test_music_only_becomes_silence_and_other_modes_stay(self):
        self.assertEqual(self.run_app({"mode": "music", "music": "t.wav"})["audio"]["mode"], "none")
        self.assertEqual(self.run_app({"mode": "ambient"})["audio"]["mode"], "ambient")
        self.assertEqual(self.run_app({})["audio"]["mode"], "original")


if __name__ == "__main__":
    unittest.main()
