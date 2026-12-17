"""Faces the frame cuts off, found on the check frames with the YuNet face detector (MIT, OpenCV zoo).

The model runs with onnxruntime and this numpy decoder (no OpenCV needed); its boxes match OpenCV's own
FaceDetectorYN within a few pixels on real footage. The rule uses the eyes, not the box, because a normal selfie's
face box also touches the top edge: on the family vlog's check frames the well-framed selfies have their eye
line at 15-21% of the height, the ones with the head cut off at 3-4%. So a face is flagged when its eyes are in
the top EYES_TOP of the frame or at the side edges, or when it fills more than FILLS_FRAME of the height.
Without the model file the check is skipped, never failed (`ave doctor` says how to add it).
"""
import numpy as np

from ave.workspace_paths import MODELS

MODEL_FILE = "face_detection_yunet_2023mar.onnx"
INPUT_SIZE = 640
STRIDES = (8, 16, 32)
SCORE_THRESHOLD = 0.6
NMS_THRESHOLD = 0.3
MIN_FACE = 0.2          # only faces at least this tall (share of the frame) matter: not passers-by
EYES_TOP = 0.08         # eyes in the top 8% of the frame: the head is cut off
EYES_SIDE = 0.03        # an eye within 3% of a side edge: half the face is out of the frame
FILLS_FRAME = 0.75      # a face taller than 75% of the frame is too close to read


def model_path():
    path = MODELS / MODEL_FILE
    return path if path.exists() else None


_session = None


def _load():
    global _session
    if _session is None:
        import onnxruntime as ort
        _session = ort.InferenceSession(str(model_path()), providers=["CPUExecutionProvider"])
    return _session


def _iou(a, b):
    ax2, ay2, bx2, by2 = a[0] + a[2], a[1] + a[3], b[0] + b[2], b[1] + b[3]
    iw, ih = max(0.0, min(ax2, bx2) - max(a[0], b[0])), max(0.0, min(ay2, by2) - max(a[1], b[1]))
    inter = iw * ih
    return inter / (a[2] * a[3] + b[2] * b[3] - inter + 1e-9)


def detect_faces(image):
    """image: PIL image. [{"box": (x, y, w, h), "score", "eyes": ((x, y), (x, y)), "mouth_y"}] in image pixels."""
    w0, h0 = image.size
    scale = INPUT_SIZE / max(w0, h0)
    resized = image.convert("RGB").resize((max(1, round(w0 * scale)), max(1, round(h0 * scale))))
    canvas = np.zeros((INPUT_SIZE, INPUT_SIZE, 3), np.float32)
    pixels = np.asarray(resized, np.float32)[:, :, ::-1]          # the model expects BGR
    canvas[:pixels.shape[0], :pixels.shape[1]] = pixels
    session = _load()
    out = dict(zip([o.name for o in session.get_outputs()], session.run(None, {"input": canvas.transpose(2, 0, 1)[None]})))
    found = []
    for s in STRIDES:
        cols = INPUT_SIZE // s
        cls, obj = out[f"cls_{s}"].reshape(-1), out[f"obj_{s}"].reshape(-1)
        bbox, kps = out[f"bbox_{s}"].reshape(-1, 4), out[f"kps_{s}"].reshape(-1, 10)
        score = np.sqrt(np.clip(cls, 0, 1) * np.clip(obj, 0, 1))
        for i in np.where(score >= SCORE_THRESHOLD)[0]:
            row, col = divmod(int(i), cols)
            bw, bh = float(np.exp(bbox[i, 2])) * s, float(np.exp(bbox[i, 3])) * s
            cx, cy = (col + float(bbox[i, 0])) * s, (row + float(bbox[i, 1])) * s
            point = lambda j: ((col + float(kps[i, 2 * j])) * s / scale, (row + float(kps[i, 2 * j + 1])) * s / scale)
            found.append({"box": ((cx - bw / 2) / scale, (cy - bh / 2) / scale, bw / scale, bh / scale), "score": float(score[i]),
                          "eyes": (point(0), point(1)), "mouth_y": (point(3)[1] + point(4)[1]) / 2})
    found.sort(key=lambda f: -f["score"])
    kept = []
    for f in found:
        if all(_iou(f["box"], k["box"]) < NMS_THRESHOLD for k in kept):
            kept.append(f)
    return kept


def framing_problems(faces, width, height):
    """What is wrong with how the frame cuts the faces that matter (empty list = fine)."""
    problems = []
    for f in faces:
        x, y, w, h = f["box"]
        if h / height < MIN_FACE:
            continue
        eye_y = (f["eyes"][0][1] + f["eyes"][1][1]) / 2
        eye_xs = (f["eyes"][0][0], f["eyes"][1][0])
        if h / height > FILLS_FRAME:
            problems.append("a face fills the whole frame (too close to read)")
        elif eye_y / height < EYES_TOP:
            problems.append("a face's eyes are at the very top of the frame: the head is cut off")
        elif min(eye_xs) / width < EYES_SIDE or max(eye_xs) / width > 1 - EYES_SIDE:
            problems.append("a face is half out of the frame at the side")
    return sorted(set(problems))


FACE_CODES = {
    "a face fills the whole frame (too close to read)": "face_too_close",
    "a face's eyes are at the very top of the frame: the head is cut off": "face_cut_top",
    "a face is half out of the frame at the side": "face_half_out",
}


def face_findings(frames):
    """frames: [(seconds, PIL image)] of the render. Findings for frames where a face is cut off."""
    if model_path() is None:
        return []
    findings = []
    for seconds, image in frames:
        for problem in framing_problems(detect_faces(image), *image.size):
            findings.append({"level": "warn", "code": FACE_CODES[problem], "where": f"{seconds:.1f}s", "problem": problem,
                             "suggestion": "re-frame that shot: lower crop_y or less zoom (or pick another moment)", "command": None})
    return findings
