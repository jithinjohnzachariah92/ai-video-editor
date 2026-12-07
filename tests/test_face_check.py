import tempfile
import unittest
from pathlib import Path
from unittest import mock

from ave.analysis import face_check as fc


def face(top, height, eyes_y, eyes_x=(200, 280)):
    return {"box": (180, top, 120, height), "score": 0.9, "eyes": ((eyes_x[0], eyes_y), (eyes_x[1], eyes_y)), "mouth_y": eyes_y + 60}


class Framing(unittest.TestCase):
    # proportions measured on the family vlog's check frames (480x270): selfies with eyes at 15-21% are fine,
    # the two cut-off ones had eyes at 3-4% of the height, and one face filled 77% of it
    def test_a_normal_selfie_is_fine(self):
        self.assertEqual(fc.framing_problems([face(5, 157, 57)], 480, 270), [])

    def test_eyes_at_the_very_top_mean_the_head_is_cut_off(self):
        self.assertEqual(fc.framing_problems([face(5, 123, 8)], 480, 270),
                         ["a face's eyes are at the very top of the frame: the head is cut off"])

    def test_a_face_filling_the_frame(self):
        self.assertEqual(fc.framing_problems([face(-2, 209, 10)], 480, 270), ["a face fills the whole frame (too close to read)"])

    def test_half_out_at_the_side_and_small_faces_ignored(self):
        self.assertEqual(fc.framing_problems([face(60, 120, 100, eyes_x=(5, 60))], 480, 270), ["a face is half out of the frame at the side"])
        self.assertEqual(fc.framing_problems([face(0, 30, 2)], 480, 270), [])     # a passer-by at the top edge

    def test_without_the_model_the_check_is_skipped_not_failed(self):
        with mock.patch.object(fc, "MODELS", Path(tempfile.mkdtemp())):
            self.assertIsNone(fc.model_path())
            self.assertEqual(fc.face_findings([(1.0, object())]), [])


if __name__ == "__main__":
    unittest.main()
