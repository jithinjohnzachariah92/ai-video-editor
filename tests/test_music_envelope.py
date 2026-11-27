import unittest

from ave.audio.music_envelope import music_envelope, music_runs


class MusicRunsTest(unittest.TestCase):
    def test_adjacent_music_shots_merge(self):
        spans = [(0, 100, True), (100, 200, True), (200, 300, False), (300, 400, True)]
        self.assertEqual(music_runs(spans), [(0, 200), (300, 400)])

    def test_no_music_shots(self):
        self.assertEqual(music_runs([(0, 100, False)]), [])


class MusicEnvelopeTest(unittest.TestCase):
    def test_all_music_needs_no_envelope(self):
        self.assertIsNone(music_envelope([(0, 50, True), (50, 100, True)], 100, 10))

    def test_talking_shot_is_silent_and_ramps_sit_under_music_shots(self):
        env = music_envelope([(0, 100, True), (100, 200, False), (200, 300, True)], 300, 20)
        self.assertEqual(env[0], 1.0)                       # no fade-in at the very start
        self.assertEqual(env[79], 1.0)                      # full level before the fade-out
        self.assertAlmostEqual(float(env[99]), 0.0)         # faded out by the cut
        self.assertTrue((env[100:200] == 0).all())          # talking shot: no music at all
        self.assertAlmostEqual(float(env[200]), 0.0)        # fades back in after the cut
        self.assertEqual(env[220], 1.0)
        self.assertEqual(env[299], 1.0)                     # no fade at the very end (bed has its own)

    def test_short_music_shot_fade_is_capped(self):
        env = music_envelope([(0, 100, False), (100, 110, True), (110, 200, False)], 200, 50)
        self.assertGreater(env[104], 0)
        self.assertTrue((env[:100] == 0).all() and (env[110:] == 0).all())

    def test_no_music_anywhere_is_silent(self):
        env = music_envelope([(0, 100, False)], 100, 10)
        self.assertTrue((env == 0).all())


if __name__ == "__main__":
    unittest.main()
