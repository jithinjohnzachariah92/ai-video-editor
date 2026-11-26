import unittest

from ave.video.keyframe_motion import camera_move

LANDSCAPE_4K = {"width": 3840, "height": 2160}
VERTICAL = (2160, 3840)


def move(keyframes, length=4.0, **shot):
    return camera_move(LANDSCAPE_4K, *VERTICAL, {"keyframes": keyframes, **shot}, length)


class ParsingTest(unittest.TestCase):
    def test_no_keyframes_is_a_static_shot(self):
        self.assertIsNone(camera_move(LANDSCAPE_4K, *VERTICAL, {}, 3.0))

    def test_missing_values_carry_over_from_shot_then_previous_keyframe(self):
        m = move([{"t": 0}, {"t": 2, "zoom": 1.5}, {"t": 3, "crop_x": 1.0}], crop_x=0.2, crop_y=0.4)
        k0, k1, k2 = m.keyframes
        self.assertEqual((k0.zoom, k0.crop_x, k0.crop_y), (1.0, 0.2, 0.4))
        self.assertEqual((k1.zoom, k1.crop_x), (1.5, 0.2))
        self.assertEqual((k2.zoom, k2.crop_x), (1.5, 1.0))

    def test_invalid_keyframes_say_what_is_wrong(self):
        cases = {
            "increase": [{"t": 1}, {"t": 1}],
            "after the shot ends": [{"t": 0}, {"t": 9}],
            "zoom": [{"t": 0, "zoom": 0.8}],
            "between 0 and 1": [{"t": 0, "crop_x": 1.2}],
            "ease": [{"t": 0}, {"t": 1, "ease": "bounce"}],
            'no "t"': [{"zoom": 1.2}],
        }
        for message, keyframes in cases.items():
            with self.subTest(message), self.assertRaisesRegex(ValueError, message):
                move(keyframes)

    def test_keyframes_need_fill(self):
        with self.assertRaisesRegex(ValueError, "fill"):
            move([{"t": 0}], fit="fit")


class CameraPathTest(unittest.TestCase):
    def test_holds_before_first_and_after_last_keyframe(self):
        m = move([{"t": 1, "zoom": 1.2}, {"t": 2, "zoom": 2.0}])
        self.assertAlmostEqual(m.rect_at(0)[0], m.rect_at(1)[0])
        self.assertAlmostEqual(m.rect_at(4)[0], m.rect_at(2)[0])

    def test_zoom_is_geometric_so_speed_looks_constant(self):
        m = move([{"t": 0, "zoom": 1.0}, {"t": 2, "zoom": 4.0, "ease": "linear"}])
        full_w = m.rect_at(0)[0]
        self.assertAlmostEqual(m.rect_at(1)[0], full_w / 2.0, places=3)

    def test_easing_starts_and_ends_slowly(self):
        m = move([{"t": 0, "crop_x": 0.0}, {"t": 2, "crop_x": 1.0}])  # default in_out
        x = lambda t: m.rect_at(t)[2]
        self.assertLess(x(0.2) - x(0.0), x(1.1) - x(0.9))
        self.assertAlmostEqual(x(1.0), (3840 - m.rect_at(1.0)[0]) / 2, places=3)

    def test_vertical_rectangle_keeps_output_aspect(self):
        w, h, _, _ = move([{"t": 0, "zoom": 1.3}]).rect_at(0)
        self.assertAlmostEqual(w / h, 2160 / 3840, places=6)


class RegionTest(unittest.TestCase):
    def test_region_covers_every_camera_rectangle_and_stays_in_the_frame(self):
        m = move([{"t": 0, "zoom": 1.6, "crop_x": 0.0}, {"t": 3, "zoom": 1.0, "crop_x": 1.0}])
        rw, rh, rx, ry = m.region
        self.assertEqual((rw % 2, rh % 2, rx % 2, ry % 2), (0, 0, 0, 0))
        self.assertTrue(rx >= 0 and ry >= 0 and rx + rw <= 3840 and ry + rh <= 2160)
        for i in range(41):
            w, h, x, y = m.rect_at(4.0 * i / 40)
            self.assertTrue(x >= rx - 1e-6 and x + w <= rx + rw + 1e-6, i)
            self.assertTrue(y >= ry - 1e-6 and y + h <= ry + rh + 1e-6, i)

    def test_a_small_pan_crops_far_less_than_the_whole_frame(self):
        rw, _, _, _ = move([{"t": 0, "crop_x": 0.4}, {"t": 2, "crop_x": 0.6}]).region
        self.assertLess(rw, 2000)


class FilterGraphTest(unittest.TestCase):
    def test_per_frame_perspective_then_scale_to_4k(self):
        graph = move([{"t": 0}, {"t": 2, "zoom": 1.3}]).filtergraph(30, *VERTICAL)
        self.assertIn("eval=frame", graph)
        self.assertIn("(in/30)", graph)
        self.assertTrue(graph.endswith("scale=2160:3840:flags=lanczos"))

    def test_unchanging_zoom_is_a_constant_not_an_animation(self):
        graph = move([{"t": 0, "crop_x": 0.2}, {"t": 2, "crop_x": 0.8}]).filtergraph(30, *VERTICAL)
        self.assertIn("exp(0)", graph)


if __name__ == "__main__":
    unittest.main()
