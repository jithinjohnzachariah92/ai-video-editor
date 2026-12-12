"""Measure how a shot looks to a viewer: camera shake, exposure and colour cast. Pure: numpy/OpenCV on frames.

Shake: frame-to-frame translation by phase correlation on small grey frames, at 30 fps. Handheld shake is
fast and small (a tremor or footstep bob, several times a second); a pan, a walk or a whip pan is slower or
brief. So the camera path is compared with its own ~1/3 s moving average and the score is the MEDIAN of
what's left, as a percentage of the frame width: a whip pan or someone moving through the frame lasts too
short a time to move the median. Validated against vidstab, which the render uses to stabilise: on footage
with real shake the score falls from ~1.6% to ~0.06% once vidstab is applied; on phone footage (already
stabilised in-camera) it stays at ~0.2-0.4% and vidstab doesn't change it, since nothing is left to fix.

Exposure: the white level - the 95th percentile of linear luminance, in stops (log2) - of the frame as framed
and graded. Not the mean: a close-up of a black sign is dark because of what's in it, and "fixing" it turns the
black grey; its highlights still sit where a well-exposed shot's do, so the white level only moves when the
exposure really is off.
Cast: the average a*, b* (CIELAB) of near-neutral pixels - surfaces that should be grey - so a scene full of
red buses doesn't read as a red cast. Positive b* = warm/yellow, negative = cool/blue; a* green(-)/magenta(+).
"""
import math

SMOOTH_SECONDS = 0.33
NEUTRAL_CHROMA = 12.0       # a*b* distance from grey that still counts as a neutral surface
MIN_NEUTRAL_SHARE = 0.03    # fewer neutral pixels than this: no cast measured (None)


def camera_path(gray_frames):
    """[(dx, dy)] per frame step in pixels (phase correlation, Hann-windowed)."""
    import cv2
    import numpy as np
    if len(gray_frames) < 2:
        return []
    h, w = gray_frames[0].shape
    window = cv2.createHanningWindow((w, h), cv2.CV_32F)
    steps, previous = [], np.float32(gray_frames[0])
    for frame in gray_frames[1:]:
        current = np.float32(frame)
        (dx, dy), _ = cv2.phaseCorrelate(previous, current, window)
        steps.append((dx, dy))
        previous = current
    return steps


def shake_score(steps, fps, width):
    """Median fast wobble of the camera path, % of frame width. None when too short to judge (< 1 s)."""
    import numpy as np
    if len(steps) < max(4, int(fps)):
        return None
    path = np.cumsum(np.asarray(steps, dtype=np.float64), axis=0)
    k = max(3, int(round(SMOOTH_SECONDS * fps)) | 1)
    pad = k // 2
    padded = np.pad(path, ((pad, pad), (0, 0)), mode="reflect", reflect_type="odd")   # a steady pan stays a line
    smooth = np.stack([np.convolve(padded[:, c], np.ones(k) / k, mode="valid") for c in (0, 1)], axis=1)
    wobble = np.hypot(*(path - smooth).T)
    return float(np.median(wobble) / width * 100)


def _linear(rgb8):
    import numpy as np
    c = rgb8.astype(np.float32) / 255.0
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def exposure_stops(rgb_frames):
    """log2 of the 95th-percentile linear luminance across the frames (the white level; 0 = clipped white)."""
    import numpy as np
    weights = np.array([0.2126, 0.7152, 0.0722], np.float32)
    lum = np.concatenate([(_linear(f) @ weights).ravel() for f in rgb_frames])
    return math.log2(max(1e-4, float(np.percentile(lum, 95))))


def colour_cast(rgb_frames):
    """(a*, b*) of near-neutral, mid-tone pixels, or None when there aren't enough of them."""
    import cv2
    import numpy as np
    picks = []
    for f in rgb_frames:
        lab = cv2.cvtColor(f, cv2.COLOR_RGB2LAB).reshape(-1, 3).astype(np.float32)
        L, a, b = lab[:, 0] * 100 / 255, lab[:, 1] - 128, lab[:, 2] - 128
        keep = (np.hypot(a, b) < NEUTRAL_CHROMA) & (L > 15) & (L < 90)
        if keep.mean() >= MIN_NEUTRAL_SHARE:
            picks.append((float(a[keep].mean()), float(b[keep].mean())))
    if not picks:
        return None
    return tuple(round(sum(p[i] for p in picks) / len(picks), 2) for i in (0, 1))


EXPOSURE_STEP = 0.4         # stops a shot must differ from both neighbours to be flagged
CAST_STEP = 6.0             # b* units (warm/cool): a clearly visible difference; 4 flagged shots that only
                            # looked more neutral than a warm market, which isn't clearly wrong
SHAKE_LIMIT = 0.8           # % of frame width: phone footage measured 0.2-0.4, real handheld shake ~1.5
NEIGHBOURS = 3


def _median(values):
    values = sorted(values)
    n = len(values)
    return None if not n else (values[n // 2] if n % 2 else (values[n // 2 - 1] + values[n // 2]) / 2)


def outliers(values, step):
    """For each value, the neighbour level it should move to, or None when it fits in.

    A value is out of place only when it differs by `step` from the shots on BOTH sides (median of up to
    NEIGHBOURS before and after), so a deliberate change of scene (day to night) isn't flagged, only a
    shot that doesn't belong with either side. It moves to the nearer side. None in `values` = unmeasured.
    """
    targets = []
    for i, v in enumerate(values):
        if v is None:
            targets.append(None)
            continue
        before = _median([x for x in values[max(0, i - NEIGHBOURS):i] if x is not None])
        after = _median([x for x in values[i + 1:i + 1 + NEIGHBOURS] if x is not None])
        sides = [s for s in (before, after) if s is not None]
        if sides and all(abs(v - s) >= step for s in sides):
            targets.append(min(sides, key=lambda s: abs(v - s)))
        else:
            targets.append(None)
    return targets
