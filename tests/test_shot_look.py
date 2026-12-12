import math
import unittest

import cv2
import numpy as np

from ave.analysis import shot_look as sl
from ave.commands.match import solve

W, H = 320, 180


def textured(seed=0):
    rng = np.random.default_rng(seed)
    base = cv2.resize((rng.random((150, 260)) * 255).astype(np.uint8), (640, 400), interpolation=cv2.INTER_NEAREST)
    return cv2.GaussianBlur(base, (0, 0), 1.2)


def frames(offsets, seed=0):
    base = textured(seed)
    return [cv2.warpAffine(base, np.float32([[1, 0, -100 + x], [0, 1, -80 + y]]), (W, H)) for x, y in offsets]


class Shake(unittest.TestCase):
    def test_handheld_jitter_scores_high_and_a_steady_pan_scores_nothing(self):
        rng = np.random.default_rng(1)
        shaky = frames([(4 * math.sin(i * 0.8) + rng.normal(0, 2), 3 * math.cos(i * 0.7) + rng.normal(0, 2)) for i in range(60)])
        pan = frames([(1.5 * i, 0) for i in range(60)])
        self.assertGreater(sl.shake_score(sl.camera_path(shaky), 30, W), sl.SHAKE_LIMIT)
        self.assertLess(sl.shake_score(sl.camera_path(pan), 30, W), 0.05)

    def test_a_brief_whip_pan_is_not_shake(self):
        offsets = [(0, 0)] * 25 + [(12 * k, 0) for k in range(1, 6)] + [(60, 0)] * 30
        self.assertLess(sl.shake_score(sl.camera_path(frames(offsets)), 30, W), 0.2)

    def test_too_short_to_judge(self):
        self.assertIsNone(sl.shake_score(sl.camera_path(frames([(0, 0)] * 5)), 30, W))


class Exposure(unittest.TestCase):
    def rgb(self, grey, share_white, white=230):
        img = np.full((H, W, 3), grey, np.uint8)
        img[: int(H * share_white)] = white
        return img

    def test_white_level_ignores_how_much_of_the_frame_is_dark(self):
        dark_sign = sl.exposure_stops([self.rgb(15, 0.10)])       # mostly black board, some white letters
        bright_scene = sl.exposure_stops([self.rgb(120, 0.10)])   # same whites over a mid-grey scene
        self.assertAlmostEqual(dark_sign, bright_scene, places=2)

    def test_a_darker_exposure_lowers_it(self):
        right = sl.exposure_stops([self.rgb(120, 0.2, 230)])
        under = sl.exposure_stops([self.rgb(60, 0.2, 140)])
        self.assertLess(under, right - 0.5)

    def test_cast_reads_neutral_surfaces_only(self):
        grey = np.full((H, W, 3), 128, np.uint8)
        warm = grey.copy(); warm[..., 0] = 140; warm[..., 2] = 112           # RGB: a yellowish grey
        red_bus = warm.copy(); red_bus[: H // 2] = (200, 20, 20)             # a saturated red object
        self.assertLess(abs(sl.colour_cast([grey])[1]), 1)
        self.assertGreater(sl.colour_cast([warm])[1], 5)
        self.assertAlmostEqual(sl.colour_cast([red_bus])[1], sl.colour_cast([warm])[1], places=1)


class Outliers(unittest.TestCase):
    def test_a_change_of_scene_is_not_flagged(self):
        day_then_night = [-1.2, -1.1, -1.3, -1.2, -3.0, -3.1, -2.9, -3.0]
        self.assertEqual(sl.outliers(day_then_night, 0.4), [None] * 8)

    def test_one_shot_out_of_place_moves_to_the_nearer_side(self):
        values = [-1.2, -1.1, -2.4, -1.3, -1.2]
        targets = sl.outliers(values, 0.4)
        self.assertEqual([t is not None for t in targets], [False, False, True, False, False])
        self.assertAlmostEqual(targets[2], -1.25, places=2)          # after-side median -1.25 is nearer than -1.15

    def test_unmeasured_shots_are_skipped(self):
        self.assertEqual(sl.outliers([None, -1.0, None], 0.4), [None, None, None])


class Solve(unittest.TestCase):
    def test_finds_the_setting_for_a_response_that_isnt_one_to_one(self):
        response = lambda x: -3.66 + 2.4 * x - 0.6 * x * x          # like exposure on HDR footage
        x, got = solve(response, -3.08, 0.0, -1.5, 1.5, 0.05)
        self.assertAlmostEqual(got, -3.08, delta=0.05)

    def test_reports_the_limit_when_the_control_cant_get_there(self):
        x, got = solve(lambda w: 0.6 + 1.7 * w, 6.0, 0.0, -1.0, 1.0, 0.5)
        self.assertEqual(x, 1.0)
        self.assertAlmostEqual(got, 2.3)


if __name__ == "__main__":
    unittest.main()
