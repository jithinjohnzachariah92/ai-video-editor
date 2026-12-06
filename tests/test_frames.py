import unittest

from ave.commands.frames import MAX_FRAMES, plan_times, shot_frame_times


class FramePlans(unittest.TestCase):
    def test_spread_every_and_explicit_times_stay_inside_the_video(self):
        self.assertEqual(plan_times(80, count=4), [10.0, 30.0, 50.0, 70.0])
        self.assertEqual(plan_times(65, every=30), [0.0, 30.0, 60.0])
        self.assertEqual(plan_times(10, at="1, 3.5,99"), [1.0, 3.5, 9.95])

    def test_capped(self):
        self.assertEqual(len(plan_times(3600, every=1)), MAX_FRAMES)

    def test_shot_frames_cover_the_part_of_the_clip_the_shot_uses(self):
        self.assertEqual(shot_frame_times({"in": 4, "dur": 3}, 60), [4.5, 5.5, 6.5])
        self.assertEqual(shot_frame_times({"in": 50}, 56), [51.0, 53.0, 55.0])


if __name__ == "__main__":
    unittest.main()


class CropOverlay(unittest.TestCase):
    def test_vertical_crop_of_landscape_footage_follows_crop_x(self):
        from ave.commands.frames import crop_rect
        info = {"width": 3840, "height": 2160}
        centre = crop_rect(info, {}, "vertical", (480, 270))
        left = crop_rect(info, {"crop_x": 0}, "vertical", (480, 270))
        self.assertEqual(centre[1], 0)
        self.assertEqual(centre[3], 270)
        self.assertAlmostEqual(centre[2] - centre[0], 270 * 9 / 16, delta=2)  # a 9:16 strip of the 16:9 frame
        self.assertAlmostEqual((centre[0] + centre[2]) / 2, 240, delta=2)
        self.assertEqual(left[0], 0)

    def test_nothing_to_mark_when_the_shapes_match_or_the_shot_fits(self):
        from ave.commands.frames import crop_rect
        info = {"width": 3840, "height": 2160}
        self.assertIsNone(crop_rect(info, {}, "landscape", (480, 270)))
        self.assertIsNone(crop_rect(info, {"fit": "fit"}, "vertical", (480, 270)))
        self.assertIsNotNone(crop_rect(info, {"zoom": 1.3}, "landscape", (480, 270)))


class KeyframedCrop(unittest.TestCase):
    def test_the_box_follows_the_camera_move_at_each_moment(self):
        from ave.commands.frames import crop_rect
        info = {"width": 3840, "height": 2160, "duration": 10}
        shot = {"in": 2, "dur": 4, "keyframes": [{"t": 0, "crop_x": 0.0}, {"t": 4, "crop_x": 1.0, "ease": "linear"}]}
        start = crop_rect(info, shot, "vertical", (480, 270), source_t=2)
        middle = crop_rect(info, shot, "vertical", (480, 270), source_t=4)
        end = crop_rect(info, shot, "vertical", (480, 270), source_t=6)
        self.assertEqual(start[0], 0)
        self.assertAlmostEqual(end[2], 480, delta=1)
        self.assertLess(start[0], middle[0])
        self.assertLess(middle[0], end[0])
