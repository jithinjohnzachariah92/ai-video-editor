import unittest

from ave.audio.audio_io import atempo_chain
from ave.audio.speech_detection import probabilities_to_intervals
from ave.style_sheets import DEFAULT_STYLE, deep_merge, load_style


class SpeechIntervalsTest(unittest.TestCase):
    def test_pads_and_joins_close_segments(self):
        probs = [0] * 10 + [0.9] * 20 + [0] * 5 + [0.9] * 20 + [0] * 10    # hop 0.032 s
        self.assertEqual(probabilities_to_intervals(probs, 0.032), [[0.07, 2.01]])

    def test_drops_short_blips(self):
        self.assertEqual(probabilities_to_intervals([0, 0.9, 0], 0.032), [])


class AtempoTest(unittest.TestCase):
    def test_chains_beyond_two_x(self):
        self.assertEqual(atempo_chain(4.0), "atempo=2.0,atempo=2.0000")

    def test_slow_motion(self):
        self.assertEqual(atempo_chain(0.25), "atempo=0.5,atempo=0.5000")


class StyleTest(unittest.TestCase):
    def test_deep_merge_keeps_unset_keys(self):
        merged = deep_merge(DEFAULT_STYLE, {"caption": {"y": 50}})
        self.assertEqual(merged["caption"]["y"], 50)
        self.assertEqual(merged["caption"]["font"], "Poppins")
        self.assertEqual(DEFAULT_STYLE["caption"]["y"], 68)      # original untouched

    def test_builtin_styles_load(self):
        self.assertEqual(load_style("default_reel")["name"], "default_reel")
        self.assertEqual(load_style("default_youtube")["format"], "landscape")


if __name__ == "__main__":
    unittest.main()
