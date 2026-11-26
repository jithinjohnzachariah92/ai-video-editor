import unittest

from ave.render.chapters import build_chapters, chapters_text, timestamp

PLACES = {"a": {"name": "Alpha"}, "b": {"name": "Bravo"}, "c": {"name": "Charlie"}, "d": {"name": "Delta"}}


def storyboard(*shots, **extra):
    return dict(places=PLACES, shots=list(shots), **extra)


class ChapterTests(unittest.TestCase):
    def test_route_chapters_with_intro(self):
        sb = storyboard({"clip": "x"}, {"route": {"to": "a"}}, {"clip": "y"}, {"route": {"to": "b"}}, {"clip": "z"})
        chapters = build_chapters(sb, [0, 12, 18, 40, 46], 70)
        self.assertEqual(chapters, [{"start": 0, "title": "Intro"}, {"start": 12, "title": "Alpha"},
                                    {"start": 40, "title": "Bravo"}])

    def test_overview_is_not_a_chapter_and_first_starts_at_zero(self):
        sb = storyboard({"route": {"overview": True}}, {"route": {"to": "a"}}, {"route": {"to": "b"}},
                        {"route": {"to": "c"}})
        titles = [c["title"] for c in build_chapters(sb, [0, 15, 30, 45], 60)]
        self.assertEqual(titles, ["Intro", "Alpha", "Bravo", "Charlie"])

    def test_short_chapters_merge_into_previous(self):
        sb = storyboard({"route": {"to": "a"}}, {"route": {"to": "b"}}, {"route": {"to": "c"}}, {"route": {"to": "d"}})
        chapters = build_chapters(sb, [0, 20, 25, 40], 60)     # Bravo lasts 5 s
        self.assertEqual(chapters, [{"start": 0, "title": "Alpha"}, {"start": 25, "title": "Charlie"},
                                    {"start": 40, "title": "Delta"}])

    def test_short_last_chapter_is_dropped(self):
        sb = storyboard({"route": {"to": "a"}}, {"route": {"to": "b"}}, {"route": {"to": "c"}}, {"route": {"to": "d"}})
        titles = [c["title"] for c in build_chapters(sb, [0, 15, 30, 55], 60)]   # Delta lasts 5 s
        self.assertEqual(titles, ["Alpha", "Bravo", "Charlie"])

    def test_fewer_than_three_means_none(self):
        sb = storyboard({"clip": "x"}, {"route": {"to": "a"}})
        self.assertEqual(build_chapters(sb, [0, 30], 60), [])

    def test_explicit_chapters_win(self):
        sb = storyboard({"clip": "x"}, {"route": {"to": "a"}}, {"clip": "y"}, {"clip": "z"},
                        chapters=[{"shot": 0, "title": "Start"}, {"shot": 2, "title": "Middle"},
                                  {"shot": 3, "title": "End"}])
        self.assertEqual([c["title"] for c in build_chapters(sb, [0, 15, 30, 45], 60)], ["Start", "Middle", "End"])

    def test_text_and_timestamps(self):
        self.assertEqual(timestamp(0), "0:00")
        self.assertEqual(timestamp(245.7), "4:05")
        self.assertEqual(timestamp(3723), "1:02:03")
        self.assertEqual(chapters_text([{"start": 0, "title": "Intro"}, {"start": 65, "title": "Alpha"}]),
                         "0:00 Intro\n1:05 Alpha\n")


if __name__ == "__main__":
    unittest.main()
