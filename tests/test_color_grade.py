import unittest

from ave.video.color_grade import grade_filters


class GradeFiltersTest(unittest.TestCase):
    def test_empty_grade_adds_nothing(self):
        self.assertEqual(grade_filters({}), [])
        self.assertEqual(grade_filters(None), [])

    def test_existing_grades_are_unchanged(self):
        """Styles written before the new controls must render (and cache) exactly as before."""
        self.assertEqual(grade_filters({"saturation": 1.12, "contrast": 1.05, "warmth": 0.3}), [
            "eq=saturation=1.12:contrast=1.05:brightness=0.0:gamma=1.0",
            "colorbalance=rm=0.018:bm=-0.018:rh=0.012:bh=-0.012"])

    def test_order_fixes_exposure_and_range_before_colour_and_contrast(self):
        names = [f.split("=")[0] for f in grade_filters({
            "sharpen": 0.3, "vibrance": 0.2, "curve": 0.5, "balance": {"shadows": -0.3},
            "saturation": 1.1, "black": 0.06, "exposure": 0.2})]
        self.assertEqual(names, ["exposure", "colorlevels", "eq", "colorbalance", "curves",
                                 "vibrance", "unsharp"])

    def test_black_point_applies_to_all_channels(self):
        (levels,) = grade_filters({"black": 0.07})
        self.assertIn("rimin=0.070:gimin=0.070:bimin=0.070", levels)
        self.assertIn("rimax=1.000", levels)

    def test_balance_shifts_only_the_ranges_given(self):
        (balance,) = grade_filters({"balance": {"shadows": -0.5, "midtones": -0.5}})
        self.assertEqual(balance, "colorbalance=rs=-0.030:bs=0.030:rm=-0.030:bm=0.030")

    def test_curve_is_an_s_curve(self):
        (curve,) = grade_filters({"curve": 1.0})
        self.assertIn("0.25/0.210", curve)
        self.assertIn("0.78/0.830", curve)


if __name__ == "__main__":
    unittest.main()
