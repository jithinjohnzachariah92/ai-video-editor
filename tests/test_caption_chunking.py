import unittest

from ave.style_sheets import DEFAULT_STYLE, deep_merge
from ave.text.caption_chunking import caption_events, group_words


def words(*items):
    return [{"w": w, "s": s, "e": e} for w, s, e in items]


class GroupWordsTest(unittest.TestCase):
    def test_splits_on_count(self):
        ws = words(("a", 0, .2), ("b", .2, .4), ("c", .4, .6), ("d", .6, .8))
        self.assertEqual([len(c) for c in group_words(ws, 3)], [3, 1])

    def test_splits_on_pause(self):
        ws = words(("a", 0, .2), ("b", 1.0, 1.2))
        self.assertEqual([len(c) for c in group_words(ws, 3)], [1, 1])

    def test_splits_after_punctuation(self):
        ws = words(("hi,", 0, .2), ("there", .2, .4))
        self.assertEqual([len(c) for c in group_words(ws, 3)], [1, 1])


class CaptionEventsTest(unittest.TestCase):
    def test_highlight_mode_one_event_per_word_with_offset(self):
        ws = words(("hello", 0, .3), ("world", .3, .6))
        events = caption_events(ws, DEFAULT_STYLE, "vertical", offset=10.0)
        self.assertEqual(len(events), 2)
        self.assertEqual(events[0][:3], (10.0, 10.3, "caption"))
        self.assertIn("HELLO", events[0][3])

    def test_chunk_mode_one_event_per_chunk(self):
        style = deep_merge(DEFAULT_STYLE, {"caption": {"mode": "chunk", "uppercase": False}})
        ws = words(("hello", 0, .3), ("world", .3, .6))
        events = caption_events(ws, style, "landscape")
        self.assertEqual(len(events), 1)
        self.assertIn("hello world", events[0][3])


if __name__ == "__main__":
    unittest.main()
