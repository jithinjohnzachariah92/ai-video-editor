"""Measure a reference video: cuts (pacing), colour palette, saturation/brightness, loudness.

Fonts and caption design can't be measured reliably; the agent looks at the frame sheet for those.
"""
import re

from ave.process_runner import run

SCENE_THRESHOLD = 0.15     # scored on the creator's own renders, where the storyboard says where every cut is:
                           # 0.32 found 68% of cuts (references looked slower than they are); 0.15 finds 96%
                           # (101/105, the misses same-clip punch-ins) with 3 false cuts in 5 videos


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


HOOK_WINDOWS = (15, 30)


def pacing_profile(cut_times, duration):
    """How a video is paced: typical shot length and its spread, how fast it opens, and pace by thirds."""
    import numpy as np
    bounds = [0.0] + sorted(t for t in cut_times if 0 < t < duration) + [duration]
    lengths = np.array([b - a for a, b in zip(bounds, bounds[1:]) if b - a > 0.05])
    if not len(lengths):
        return {}
    thirds = []
    for k in range(3):
        a, b = duration * k / 3, duration * (k + 1) / 3
        thirds.append(round(sum(1 for t in cut_times if a <= t < b) / max((b - a) / 60, 1e-9), 1))
    return {"median_shot_sec": round(float(np.median(lengths)), 2),
            "shot_p10_sec": round(float(np.percentile(lengths, 10)), 2),
            "shot_p90_sec": round(float(np.percentile(lengths, 90)), 2),
            **{f"cuts_first_{w}s": sum(1 for t in cut_times if t < w) for w in HOOK_WINDOWS if duration > w},
            "cuts_per_min_by_third": thirds}


def music_cut_share(cut_times, beats, duration, frames=1, fps=30):
    """Share of cuts within `frames` frames of the music's beat grid, and the share random cuts would get.

    Measured against whole beats: half-beats are there so `ave beats` can always reach a point, but as a
    yardstick they make the grid so dense that random cuts score ~50% at 116 BPM with a 2-frame window.
    Without the chance figure a number like 40% means nothing.
    frames=1 for a storyboard (beats from the clean music file); 2 for a finished video, where beats are
    tracked in the mix: under background sound an onset rises later, so they're only good to ~+-40 ms."""
    from ave.render.beat_snap import nearest_beat
    if not beats or not cut_times:
        return None
    grid, kind = sorted(beats), "beat"
    reach = frames / fps + 1e-6
    share = float(sum(abs(nearest_beat(t, grid) - t) <= reach for t in cut_times) / len(cut_times))
    chance = min(1.0, len([g for g in grid if g <= duration]) * 2 * reach / max(duration, 1e-9))
    return {"share": round(share, 2), "chance": round(chance, 2), "grid": kind}
