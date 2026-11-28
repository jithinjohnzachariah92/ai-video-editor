import json
import tempfile
import unittest
from pathlib import Path

from ave.commands.make_thumbnails import parse_moment
from ave.youtube.package import final_metadata, problems, save_package, tags_length


def package(**over):
    base = {"title": "I took my family to London for the Christmas lights",
            "description": "Our day out.\n\nChapters:\n{{chapters}}\n\nFull route: {{link:london_christmas_lights}}",
            "tags": ["london christmas lights", "family vlog"], "category": "19", "language": "en",
            "audio_language": "ml", "made_for_kids": False, "synthetic_media": False, "thumbnail": None,
            "for_render": "20261127T181315Z-1b4e"}
    return {**base, **over}


class PackageTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = Path(self.tmp.name) / "vlog"
        self.dir.mkdir()

    def tearDown(self):
        self.tmp.cleanup()

    def test_valid_package_saves(self):
        self.assertEqual(problems(package(), self.dir), [])
        path = save_package(self.dir, package(title="  Spaced title  "))
        self.assertEqual(json.loads(path.read_text())["title"], "Spaced title")

    def test_youtube_limits_and_required_answers(self):
        cases = {
            "title": package(title="x" * 101), "angle": package(title="Best <3 day"),
            "tags": package(tags=["a" * 300, "b" * 250]), "category": package(category="99"),
            "kids": package(made_for_kids=None), "placeholder": package(description="{{chpaters}}"),
            "language": package(language="English"),
        }
        for name, bad in cases.items():
            self.assertTrue(problems(bad, self.dir), name)
        self.assertIn("missing", problems({"title": "x"}, self.dir)[0])

    def test_tag_length_counts_quotes_and_commas(self):
        self.assertEqual(tags_length(["london lights", "vlog"]), 15 + 4 + 1)

    def test_thumbnail_must_be_inside_and_small(self):
        (self.dir / "thumbnails").mkdir()
        (self.dir / "thumbnails" / "t.jpg").write_bytes(b"x" * 10)
        self.assertEqual(problems(package(thumbnail="thumbnails/t.jpg"), self.dir), [])
        self.assertTrue(problems(package(thumbnail="../../etc/passwd"), self.dir))
        self.assertTrue(problems(package(thumbnail="thumbnails/missing.jpg"), self.dir))

    def test_final_metadata_expands_placeholders_and_is_always_private(self):
        final = final_metadata(self.dir, package(), {"london_christmas_lights": "https://youtu.be/abc"},
                               chapters_text="0:00 Intro\n1:05 Westminster")
        self.assertIn("1:05 Westminster", final["snippet"]["description"])
        self.assertIn("https://youtu.be/abc", final["snippet"]["description"])
        self.assertEqual(final["status"]["privacyStatus"], "private")
        self.assertEqual((final["snippet"]["categoryId"], final["snippet"]["defaultAudioLanguage"]), ("19", "ml"))

    def test_final_metadata_refuses_missing_links_or_chapters(self):
        with self.assertRaises(SystemExit) as stop:
            final_metadata(self.dir, package(), {}, chapters_text="0:00 Intro")
        self.assertIn("upload london_christmas_lights first", str(stop.exception))
        with self.assertRaises(SystemExit):
            final_metadata(self.dir, package(), {"london_christmas_lights": "u"}, chapters_text="")


class ThumbnailTests(unittest.TestCase):
    def test_moments(self):
        self.assertEqual(parse_moment("48"), (48.0, None, "bottom"))
        self.assertEqual(parse_moment("48:FAMILY DAY OUT"), (48.0, "FAMILY DAY OUT", "bottom"))
        self.assertEqual(parse_moment("90:TRIED: IT ALL:top"), (90.0, "TRIED: IT ALL", "top"))
        with self.assertRaises(SystemExit):
            parse_moment("soon:text")

    def test_compose_sizes_and_stays_under_2mb(self):
        from PIL import Image
        from ave.youtube.thumbnails import LANDSCAPE, VERTICAL, compose, save_jpeg
        with tempfile.TemporaryDirectory() as d:
            frame = Path(d) / "f.png"
            Image.new("RGB", (3840, 2160), (40, 80, 120)).save(frame)
            for size in (LANDSCAPE, VERTICAL):
                image = compose(frame, size, "I took my family to London for a very long day out")
                self.assertEqual(image.size, size)
                out = save_jpeg(image, Path(d) / "t.jpg")
                self.assertLess(out.stat().st_size, 2 * 1024 * 1024)


if __name__ == "__main__":
    unittest.main()
