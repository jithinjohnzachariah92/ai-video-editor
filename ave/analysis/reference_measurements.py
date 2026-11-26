"""Measure a reference video: cuts (pacing), colour palette, saturation/brightness, loudness.

Fonts and caption design can't be measured reliably; the agent looks at the frame sheet for those.
"""
import re

from ave.process_runner import run

SCENE_THRESHOLD = 0.32


def scene_cut_times(path, threshold=SCENE_THRESHOLD):
    """Seconds at which a new shot starts (ffmpeg scene detection on a small preview)."""
    result = run(["ffmpeg", "-hide_banner", "-i", path, "-vf",
                  f"scale=320:-2,select='gt(scene,{threshold})',showinfo", "-an", "-f", "null", "-"],
                 capture=True, check=False)
    return [float(t) for t in re.findall(r"pts_time:([\d.]+)", result.stderr.decode(errors="ignore"))]


def integrated_loudness(path):
    """Integrated loudness in LUFS, or None if the file has no measurable audio."""
    text = run(["ffmpeg", "-hide_banner", "-i", path, "-vn", "-af", "ebur128", "-f", "null", "-"],
               capture=True, check=False).stderr.decode(errors="ignore")
    values = re.findall(r"I:\s+(-?[\d.]+) LUFS", text)
    return float(values[-1]) if values else None


def dominant_colors(image_paths, k=6):
    """k-means palette over sampled frames: [{"hex": "#RRGGBB", "share": 0..1}], largest first."""
    import numpy as np
    from PIL import Image
    pixels = []
    for path in image_paths:
        try:
            pixels.append(np.asarray(Image.open(path).convert("RGB").resize((64, 64))).reshape(-1, 3))
        except OSError:
            pass
    if not pixels:
        return []
    data = np.concatenate(pixels).astype(np.float32)
    centers = data[np.random.default_rng(0).choice(len(data), k, replace=False)]
    for _ in range(15):
        labels = ((data[:, None, :] - centers[None]) ** 2).sum(-1).argmin(1)
        centers = np.array([data[labels == j].mean(0) if (labels == j).any() else centers[j] for j in range(k)])
    share = np.bincount(labels, minlength=k) / len(labels)
    return [{"hex": "#%02X%02X%02X" % tuple(int(v) for v in centers[j]), "share": round(float(share[j]), 3)}
            for j in np.argsort(-share)]


def saturation_and_brightness(image_paths):
    """Mean HSV saturation and value (0..1) across frames."""
    import numpy as np
    from PIL import Image
    sat, val = [], []
    for path in image_paths:
        hsv = np.asarray(Image.open(path).convert("HSV")).reshape(-1, 3) / 255.0
        sat.append(hsv[:, 1].mean())
        val.append(hsv[:, 2].mean())
    return (float(np.mean(sat)), float(np.mean(val))) if sat else (None, None)
