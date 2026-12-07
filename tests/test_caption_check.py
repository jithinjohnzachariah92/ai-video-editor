import unittest

from ave.talking.caption_check import caption_findings, script_share, storyboard_caption_findings

ENGLISH = [{"w": w, "s": i, "e": i + 0.4} for i, w in enumerate("hello guys so we are going to London".split())]
MALAYALAM = [{"w": w, "s": i, "e": i + 0.4} for i, w in enumerate(["ഹലോ", "ഗയ്സ്", "നമ്മൾ", "ലണ്ടനിലേക്ക്", "പോകുന്നു"])]


class Captions(unittest.TestCase):
    def test_a_translation_is_caught_by_its_script(self):
        self.assertEqual(script_share(ENGLISH, "ml"), 0.0)
        self.assertEqual(script_share(MALAYALAM, "ml"), 1.0)
        self.assertIsNone(script_share(ENGLISH, "en"))          # Latin-script languages aren't judged this way
        found = caption_findings("IMG_1.mov", ENGLISH, [[0, 4]], "ml")
        self.assertEqual(found[0]["level"], "fix")
        self.assertIn("translated", found[0]["problem"])
        self.assertEqual(caption_findings("IMG_1.mov", MALAYALAM, [[0, 3]], "ml"), [])

    def test_missing_words_for_long_speech(self):
        found = caption_findings("IMG_2.mov", ENGLISH[:3], [[0, 30]], "en")
        self.assertIn("only 3 words for 30s of speech", found[0]["problem"])
        self.assertEqual(caption_findings("IMG_2.mov", ENGLISH, [[0, 4]], "en"), [])

    def test_storyboard_level_only_with_auto_captions_and_each_clip_once(self):
        board = {"captions": "auto", "captions_lang": "ml",
                 "shots": [{"clip": "a.mov"}, {"clip": "a.mov"}, {"clip": "b.mov"}, {"clip": "c.mov", "captions": False}]}
        found = storyboard_caption_findings(board, {"a.mov": ENGLISH}, {"a.mov": [[0, 4]]})
        self.assertEqual([f["where"] for f in found], ["shot 1 (a.mov)", "shot 3 (b.mov)"])
        self.assertIn("not transcribed yet", found[1]["problem"])
        self.assertEqual(storyboard_caption_findings({**board, "captions": "none"}, {}, {}), [])


if __name__ == "__main__":
    unittest.main()
