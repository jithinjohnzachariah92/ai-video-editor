"""Animated creator signature (e.g. a handwritten name) over the end of the video, then an end card.

The storyboard's top-level "signature" names two transparent PNG layers (white artwork on alpha):
the letters, which are written on left to right with a soft edge and a drop shadow, and optional
sparkle dots, which pop in one by one and twinkle. Near the end the background fades to black so the
video finishes on the signature alone (the end card).

    "signature": {"letters": "styles/branding/signature_letters.png", "dots": "styles/branding/signature_dots.png",
                  "duration": 5.0, "x": 0.68, "y": 0.5, "height": 0.42, "end_card": 1.2}

It is rendered once per settings to a transparent QuickTime (qtrle, compact for mostly empty frames) in
the project's working files, and composited only into the shots it overlaps (see video_segments.py).
"""
import json
import subprocess
from dataclasses import dataclass
from pathlib import Path

from ave.process_runner import log, short_hash
from ave.workspace_paths import MEDIA_HOME, OUTPUT_SIZES

DEFAULTS = {"duration": 5.0, "x": 0.68, "y": 0.5, "height": 0.42, "end_card": 1.2,
            "write_on": 1.3, "card_fade": 0.6, "shadow": 0.45}


@dataclass
class Signature:
    path: Path           # transparent animation, `duration` seconds long, output frame size
    start: float         # seconds on the output timeline
    duration: float


def signature_settings(storyboard):
    raw = storyboard.get("signature")
    if not raw:
        return None
    settings = {**DEFAULTS, **raw}
    if not settings.get("letters"):
        raise SystemExit('"signature" needs "letters": a transparent PNG of the signature artwork')
    if settings["end_card"] + settings["card_fade"] > settings["duration"]:
        raise SystemExit('"signature": end_card + card_fade must fit inside duration')
    return settings


def _layer(path):
    from PIL import Image
    import numpy as np
    file = Path(path).expanduser()
    file = file if file.is_absolute() else MEDIA_HOME / file
    if not file.exists():
        raise SystemExit(f"signature artwork not found: {file}")
    return np.asarray(Image.open(file).convert("RGBA")).astype(np.float32) / 255.0, file


def _scaled_alpha(rgba, height_px):
    from PIL import Image
    import numpy as np
    h, w = rgba.shape[:2]
    scale = height_px / h
    img = Image.fromarray((rgba[..., 3] * 255).astype(np.uint8)).resize(
        (max(1, round(w * scale)), max(1, round(height_px))), Image.LANCZOS)
    return np.asarray(img).astype(np.float32) / 255.0


def _ease(t):
    t = min(1.0, max(0.0, t))
    return t * t * (3 - 2 * t)


def _blur(alpha, radius):
    from PIL import Image, ImageFilter
    import numpy as np
    img = Image.fromarray((alpha * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(radius))
    return np.asarray(img).astype(np.float32) / 255.0


def _dot_blobs(alpha):
    """Split the dots layer into individual sparkles: [(mask, (cy, cx)), ...] left to right."""
    import numpy as np
    on = alpha > 0.2
    seen = np.zeros_like(on)
    blobs = []
    for y, x in zip(*np.nonzero(on)):
        if seen[y, x]:
            continue
        stack, pixels = [(y, x)], []
        seen[y, x] = True
        while stack:
            cy, cx = stack.pop()
            pixels.append((cy, cx))
            for ny in (cy - 1, cy, cy + 1):
                for nx in (cx - 1, cx, cx + 1):
                    if 0 <= ny < on.shape[0] and 0 <= nx < on.shape[1] and on[ny, nx] and not seen[ny, nx]:
                        seen[ny, nx] = True
                        stack.append((ny, nx))
        ys, xs = zip(*pixels)
        y0, y1, x0, x1 = max(0, min(ys) - 3), max(ys) + 4, max(0, min(xs) - 3), max(xs) + 4
        mask = np.zeros_like(alpha)
        mask[y0:y1, x0:x1] = alpha[y0:y1, x0:x1]
        blobs.append((mask, ((y0 + y1) / 2, (x0 + x1) / 2)))
    return sorted(blobs, key=lambda b: b[1][1])


def signature_frames(settings, width, height, fps):
    """Yield RGBA uint8 frames (height, width, 4) of the animation."""
    import numpy as np
    letters_rgba, _ = _layer(settings["letters"])
    box_h = settings["height"] * height
    letters = _scaled_alpha(letters_rgba, box_h)
    dots = None
    if settings.get("dots"):
        dots_rgba, _ = _layer(settings["dots"])
        dots = _scaled_alpha(dots_rgba, box_h)
        if dots.shape != letters.shape:            # layers share one canvas; pad/crop to letters
            fixed = np.zeros_like(letters)
            h, w = min(dots.shape[0], fixed.shape[0]), min(dots.shape[1], fixed.shape[1])
            fixed[:h, :w] = dots[:h, :w]
            dots = fixed
    bh, bw = letters.shape
    x0 = int(round(settings["x"] * width - bw / 2))
    y0 = int(round(settings["y"] * height - bh / 2))
    x0, y0 = max(0, min(width - bw, x0)), max(0, min(height - bh, y0))
    shadow_off = max(2, int(height * 0.006))
    blur_r = max(1, height * 0.004)
    blobs = _dot_blobs(dots) if dots is not None else []
    # reveal coordinate: left-to-right, slightly slanted like handwriting
    yy, xx = np.mgrid[0:bh, 0:bw].astype(np.float32)
    reveal_axis = (xx + 0.25 * (bh - yy)) / (bw + 0.25 * bh)
    soft = 0.06
    duration, write_on = settings["duration"], settings["write_on"]
    card_start = duration - settings["end_card"] - settings["card_fade"]
    frames = int(round(duration * fps))
    for i in range(frames):
        t = i / fps
        progress = _ease(t / write_on) * (1 + soft)
        mask = np.clip((progress - reveal_axis) / soft, 0, 1)
        art = letters * mask
        for k, (blob, _) in enumerate(blobs):     # sparkles pop in after the write-on, then twinkle
            appear = write_on * 0.85 + k * 0.08
            if t < appear:
                continue
            pop = min(1.0, (t - appear) / 0.18)
            overshoot = 1 + 0.6 * np.sin(np.pi * pop) * (pop < 1)
            twinkle = 0.75 + 0.25 * np.cos((t - appear) * 7 + k * 1.7)
            art = np.maximum(art, np.clip(blob * pop * overshoot, 0, 1) * twinkle)
        shadow = np.zeros_like(art)
        shadow[shadow_off:, shadow_off:] = art[:-shadow_off, :-shadow_off]
        shadow = _blur(shadow, blur_r) * settings["shadow"]
        card = _ease((t - card_start) / settings["card_fade"]) if t >= card_start else 0.0
        frame = np.zeros((height, width, 4), np.float32)
        frame[..., 3] = card                       # black end card fading in behind the signature
        region = frame[y0:y0 + bh, x0:x0 + bw]
        a_sh = shadow * (1 - art)
        out_a = art + a_sh + region[..., 3] * (1 - art - a_sh)
        rgb = (art[..., None] * 1.0 + region[..., :3] * region[..., 3:4] * (1 - art - a_sh)[..., None])
        region[..., :3] = np.where(out_a[..., None] > 0, rgb / np.maximum(out_a[..., None], 1e-6), 0)
        region[..., 3] = out_a
        yield (np.clip(frame, 0, 1) * 255).astype(np.uint8)


def prepare_signature(job, total_seconds):
    """Render (or reuse) the animation; returns a Signature placed at the end of the video, or None."""
    settings = signature_settings(job.storyboard)
    if not settings:
        return None
    width, height = OUTPUT_SIZES[job.output_format]
    sources = [_layer(settings[k])[1] for k in ("letters", "dots") if settings.get(k)]
    key = short_hash([json.dumps(settings, sort_keys=True), width, height, job.fps,
                      [(str(p), p.stat().st_size, p.stat().st_mtime) for p in sources]])
    folder = job.working_dir / "signature"
    folder.mkdir(parents=True, exist_ok=True)
    out = folder / f"signature_{key}.mov"
    if not out.exists():
        log(f"signature: rendering {settings['duration']}s animation")
        tmp = out.with_suffix(".tmp.mov")
        proc = subprocess.Popen(["ffmpeg", "-y", "-v", "error", "-f", "rawvideo", "-pix_fmt", "rgba",
                                 "-s", f"{width}x{height}", "-r", str(job.fps), "-i", "-",
                                 "-c:v", "qtrle", "-pix_fmt", "argb", str(tmp)], stdin=subprocess.PIPE)
        for frame in signature_frames(settings, width, height, job.fps):
            proc.stdin.write(frame.tobytes())
        proc.stdin.close()
        if proc.wait() != 0:
            raise SystemExit("signature: ffmpeg failed to write the animation")
        tmp.rename(out)
        for old in folder.glob("signature_*.mov"):
            if old != out:
                old.unlink()
    duration = float(settings["duration"])
    return Signature(out, max(0.0, total_seconds - duration), duration)
