import unittest

from ave.style_sheets import DEFAULT_STYLE
from ave.text.ass_subtitle_format import ass_color, ass_header, ass_time, escape_text, write_ass_window


class AssColorTest(unittest.TestCase):
    def test_rgb_is_reversed_and_opaque(self):
        self.assertEqual(ass_color("#FFD54A"), "&H004AD5FF")

    def test_alpha_is_inverted(self):
        self.assertEqual(ass_color("#000000A0"), "&H5F000000")

    def test_default_when_missing(self):
        self.assertEqual(ass_color(None), "&H00FFFFFF")


class AssTimeTest(unittest.TestCase):
    def test_format(self):
        self.assertEqual(ass_time(3725.5), "1:02:05.50")

    def test_negative_clamps_to_zero(self):
        self.assertEqual(ass_time(-1), "0:00:00.00")


class EscapeTextTest(unittest.TestCase):
    def test_braces_and_newlines(self):
        self.assertEqual(escape_text("a{b}\nc"), "a(b)\\Nc")


class HeaderAndWindowTest(unittest.TestCase):
    def test_header_uses_4k_play_resolution(self):
        header = ass_header(DEFAULT_STYLE, "vertical")
        self.assertIn("PlayResX: 2160", header)
        self.assertIn("PlayResY: 3840", header)
        for role in ("title", "subtitle", "label", "caption"):
            self.assertIn(f"Style: {role},Poppins,", header)

    def test_window_shifts_and_clips_events(self):
        import tempfile, pathlib
        events = [(1.0, 3.0, "title", "A"), (5.0, 6.0, "title", "B")]
        with tempfile.TemporaryDirectory() as d:
            path = pathlib.Path(d) / "s.ass"
            self.assertTrue(write_ass_window(path, "HEADER\n", events, 2.0, 4.0))
            text = path.read_text()
            self.assertIn("Dialogue: 0,0:00:00.00,0:00:01.00,title,,0,0,0,,A", text)
            self.assertNotIn(",B", text)
            self.assertFalse(write_ass_window(path, "HEADER\n", events, 10.0, 12.0))


if __name__ == "__main__":
    unittest.main()
