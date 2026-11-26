import unittest

from ave.video.stabilization import DEFAULT_SMOOTHING, detect_filter, stabilize_settings, transform_filter


class StabilizeSettingsTest(unittest.TestCase):
    def test_off_values(self):
        for value in (None, False, 0):
            self.assertIsNone(stabilize_settings(value))

    def test_true_uses_default(self):
        self.assertEqual(stabilize_settings(True), {"smoothing": DEFAULT_SMOOTHING})

    def test_number_is_smoothing(self):
        self.assertEqual(stabilize_settings(20), {"smoothing": 20})

    def test_out_of_range_rejected(self):
        with self.assertRaises(SystemExit):
            stabilize_settings(500)


class FilterTest(unittest.TestCase):
    def test_both_passes_use_the_same_file(self):
        self.assertIn("result=stab_x.trf", detect_filter("stab_x.trf"))
        transform = transform_filter("stab_x.trf", {"smoothing": 9})
        self.assertIn("input=stab_x.trf", transform)
        self.assertIn("smoothing=9", transform)
        self.assertIn("optzoom=1", transform)       # fixed zoom hides moving borders


if __name__ == "__main__":
    unittest.main()
