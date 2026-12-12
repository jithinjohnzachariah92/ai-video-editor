import unittest

from ave.analysis.reference_measurements import SCENE_THRESHOLD, music_cut_share, pacing_profile


class Pacing(unittest.TestCase):
    def test_profile(self):
        p = pacing_profile([1, 2, 3.5, 10, 20, 31], 40)
        self.assertEqual(p["median_shot_sec"], 6.5)
        self.assertEqual((p["cuts_first_15s"], p["cuts_first_30s"]), (4, 5))
        self.assertEqual(p["cuts_per_min_by_third"], [18.0, 4.5, 4.5])

    def test_no_cuts_one_shot(self):
        self.assertEqual(pacing_profile([], 10)["median_shot_sec"], 10)

    def test_short_videos_skip_windows_they_dont_reach(self):
        self.assertNotIn("cuts_first_30s", pacing_profile([5], 20))

    def test_scene_threshold_is_the_measured_one(self):
        self.assertEqual(SCENE_THRESHOLD, 0.15)


class MusicCuts(unittest.TestCase):
    def test_share_with_its_chance_level(self):
        r = music_cut_share([0.5, 1.0, 1.26], [0.5, 1.0, 1.5, 2.0], 2.0)
        self.assertEqual(r["share"], 0.67)
        self.assertAlmostEqual(r["chance"], 4 * 2 / 30 / 2.0, places=2)

    def test_a_wider_window_counts_more_and_raises_chance_with_it(self):
        one = music_cut_share([1.05], [1.0, 2.0], 2.0, frames=1)
        two = music_cut_share([1.05], [1.0, 2.0], 2.0, frames=2)
        self.assertEqual((one["share"], two["share"]), (0.0, 1.0))
        self.assertAlmostEqual(two["chance"], 2 * one["chance"], delta=0.015)   # both rounded to 2 places

    def test_nothing_to_judge(self):
        self.assertIsNone(music_cut_share([], [1.0], 2.0))
        self.assertIsNone(music_cut_share([1.0], [], 2.0))


if __name__ == "__main__":
    unittest.main()
