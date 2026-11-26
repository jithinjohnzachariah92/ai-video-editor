"""Decode audio from any clip into numpy arrays, and write raw mixes back out."""
from pathlib import Path

from ave.process_runner import run
from ave.workspace_paths import AUDIO_SAMPLE_RATE


def atempo_chain(speed):
    """ffmpeg atempo only accepts 0.5..2.0, so chain several for larger changes."""
    parts, remaining = [], speed
    while remaining > 2.0:
        parts.append("atempo=2.0"); remaining /= 2.0
    while remaining < 0.5:
        parts.append("atempo=0.5"); remaining /= 0.5
    parts.append(f"atempo={remaining:.4f}")
    return ",".join(parts)


def decode_audio(path, start=0.0, duration=None, sample_rate=AUDIO_SAMPLE_RATE, channels=2, speed=1.0):
    """float32 array of shape (samples, channels). Empty array if the clip has no audio."""
    import numpy as np
    cmd = ["ffmpeg", "-v", "error", "-ss", f"{start:.3f}"]
    if duration:
        cmd += ["-t", f"{duration:.3f}"]
    cmd += ["-i", path, "-vn", "-ac", str(channels), "-ar", str(sample_rate)]
    if abs(speed - 1.0) > 1e-3:
        cmd += ["-af", atempo_chain(speed)]
    cmd += ["-f", "f32le", "-"]
    result = run(cmd, capture=True, check=False)
    return np.frombuffer(result.stdout, dtype=np.float32).reshape(-1, channels).copy()


def write_raw_float32(samples, path):
    path = Path(path)
    path.write_bytes(samples.astype("float32").tobytes())
    return path
