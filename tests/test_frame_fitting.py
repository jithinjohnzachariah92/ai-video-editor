import unittest

from ave.video.frame_fitting import crop_box, frame_filtergraph

SDR_4K_LANDSCAPE = {"width": 3840, "height": 2160, "hdr": False}


class CropBoxTest(unittest.TestCase):
    def test_vertical_crop_from_landscape_is_centred(self):
        w, h, x, y = crop_box(3840, 2160, 2160, 3840)
        self.assertEqual((w, h), (1214, 2160))
        self.assertEqual(y, 0)
        self.assertEqual(x, (3840 - 1214) // 2)

    def test_crop_x_moves_window(self):
        self.assertEqual(crop_box(3840, 2160, 2160, 3840, crop_x=0.0)[2], 0)

    def test_zoom_shrinks_region(self):
        w, h, _, _ = crop_box(3840, 2160, 3840, 2160, zoom=2.0)
        self.assertEqual((w, h), (1920, 1080))

    def test_sizes_are_even(self):
        w, h, _, _ = crop_box(1921, 1081, 2160, 3840)
        self.assertEqual((w % 2, h % 2), (0, 0))


class FilterGraphTest(unittest.TestCase):
    def test_same_shape_needs_no_crop_or_scale(self):
        graph = frame_filtergraph(SDR_4K_LANDSCAPE, "landscape", {}, {})
        self.assertEqual(graph, "format=yuv420p")

    def test_vertical_fill_crops_then_scales(self):
        graph = frame_filtergraph(SDR_4K_LANDSCAPE, "vertical", {}, {})
        self.assertTrue(graph.startswith("crop=1214:2160:"))
        self.assertIn("scale=2160:3840", graph)

    def test_fit_uses_blurred_background(self):
        graph = frame_filtergraph(SDR_4K_LANDSCAPE, "vertical", {"fit": "fit"}, {})
        self.assertIn("boxblur", graph)
        self.assertIn("overlay", graph)


if __name__ == "__main__":
    unittest.main()
