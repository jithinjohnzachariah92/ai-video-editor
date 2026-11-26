"""Find where people are talking, with the Silero voice-activity model (ONNX, runs locally).

Used to remove unwanted conversation from ASMR/ambient videos and to report how much of a clip is speech.
"""
from ave.workspace_paths import MODELS

WINDOW = 512            # samples per model step at 16 kHz (32 ms)
CONTEXT = 64            # Silero v5 expects the previous 64 samples prepended
SAMPLE_RATE = 16000


class SpeechDetector:
    def __init__(self, model_path=None):
        import onnxruntime as ort
        options = ort.SessionOptions()
        options.intra_op_num_threads = options.inter_op_num_threads = 1
        options.log_severity_level = 3
        self.session = ort.InferenceSession(str(model_path or MODELS / "silero_vad.onnx"),
                                            sess_options=options, providers=["CPUExecutionProvider"])

    def probabilities(self, mono_16k):
        """Speech probability for every 32 ms window."""
        import numpy as np
        state = np.zeros((2, 1, 128), np.float32)
        context = np.zeros(CONTEXT, np.float32)
        sr = np.array(SAMPLE_RATE, dtype=np.int64)
        probs = []
        for i in range(0, len(mono_16k) - WINDOW + 1, WINDOW):
            chunk = mono_16k[i:i + WINDOW].astype(np.float32)
            p, state = self.session.run(None, {"input": np.concatenate([context, chunk])[None, :],
                                               "state": state, "sr": sr})
            context = chunk[-CONTEXT:]
            probs.append(float(p.ravel()[0]))
        return np.array(probs)

    def intervals(self, mono_16k, threshold=0.5, pad=0.25, join_gap=0.5, min_length=0.25):
        """[[start, end], ...] in seconds: windows above threshold, padded, short gaps joined."""
        return probabilities_to_intervals(self.probabilities(mono_16k), WINDOW / SAMPLE_RATE,
                                          threshold, pad, join_gap, min_length)


def probabilities_to_intervals(probs, hop, threshold=0.5, pad=0.25, join_gap=0.5, min_length=0.25):
    segments, start = [], None
    for i, p in enumerate(probs):
        if p > threshold and start is None:
            start = i
        elif p <= threshold and start is not None:
            segments.append([start * hop, i * hop]); start = None
    if start is not None:
        segments.append([start * hop, len(probs) * hop])
    segments = [[max(0, a - pad), b + pad] for a, b in segments if b - a >= min_length]
    merged = []
    for a, b in segments:
        if merged and a - merged[-1][1] < join_gap:
            merged[-1][1] = max(merged[-1][1], b)
        else:
            merged.append([a, b])
    return [[round(a, 2), round(b, 2)] for a, b in merged]


_detector = None


def speech_intervals(stereo_48k):
    """Speech intervals (seconds) in a (samples, 2) float32 array at 48 kHz."""
    global _detector
    if _detector is None:
        _detector = SpeechDetector()
    mono = stereo_48k.mean(axis=1)
    usable = len(mono) // 3 * 3
    mono_16k = mono[:usable].reshape(-1, 3).mean(axis=1)    # 48 kHz -> 16 kHz
    return _detector.intervals(mono_16k)
