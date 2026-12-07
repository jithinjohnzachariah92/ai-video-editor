import unittest

from ave.commands.shot_thumbs import middle_time, shot_key


class ShotThumbs(unittest.TestCase):
    def test_a_picture_is_remade_only_when_something_it_shows_changes(self):
        shot = {"clip": "a.mov", "in": 1, "dur": 2, "text": [{"text": "Hook"}]}
        key = shot_key(shot, "vertical", "/f/a.mov", 100.0)
        self.assertEqual(key, shot_key({**shot, "text": [{"text": "Other words"}]}, "vertical", "/f/a.mov", 100.0))
        self.assertEqual(key, shot_key({**shot, "music": False}, "vertical", "/f/a.mov", 100.0))
        for changed in ({**shot, "in": 1.5}, {**shot, "crop_x": 0.3}, {**shot, "keyframes": [{"t": 0, "zoom": 1.2}]}):
            self.assertNotEqual(key, shot_key(changed, "vertical", "/f/a.mov", 100.0))
        self.assertNotEqual(key, shot_key(shot, "landscape", "/f/a.mov", 100.0))
        self.assertNotEqual(key, shot_key(shot, "vertical", "/f/a.mov", 200.0))   # the clip file changed

    def test_the_picture_is_the_middle_of_the_part_the_shot_uses(self):
        self.assertEqual(middle_time({"in": 4, "dur": 2}, 60), 5.0)
        self.assertEqual(middle_time({"in": 50}, 56), 53.0)


if __name__ == "__main__":
    unittest.main()
