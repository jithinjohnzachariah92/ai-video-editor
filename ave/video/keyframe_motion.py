"""Keyframed camera moves inside a shot: a virtual camera that zooms and pans over the source frame.

A shot's "keyframes" list sets zoom / crop_x / crop_y at times in seconds from the shot start
(output timeline, i.e. after any speed change):

    "keyframes": [{"t": 0, "zoom": 1.0, "crop_x": 0.2},
                  {"t": 2.5, "zoom": 1.35, "crop_x": 0.7, "ease": "in_out"}]

- A keyframe's missing values carry over from the previous keyframe (the first one from the shot's
  own zoom / crop_x / crop_y, defaults 1.0 / 0.5 / 0.5).
- "ease" shapes the move *into* that keyframe: linear | in | out | in_out (default in_out).
- Zoom changes geometrically (constant perceived speed); position changes linearly.
- Before the first and after the last keyframe the camera holds still.

Rendering: the source is cropped once to the area the camera ever sees (less to process), then
ffmpeg's perspective filter, evaluated per output frame, maps the moving camera rectangle onto the
frame with sub-pixel sampling, so slow pushes don't step pixel by pixel as zoompan's integer crop
does. The filter runs after the fps filter, so time is exactly frame_index / fps.
"""
import math
from dataclasses import dataclass

EASINGS = ("linear", "in", "out", "in_out")
_SAMPLES_PER_SEGMENT = 64


@dataclass(frozen=True)
class Keyframe:
    t: float
    zoom: float
    crop_x: float
    crop_y: float
    ease: str


@dataclass(frozen=True)
class CameraMove:
    src_w: int
    src_h: int
    base_w: float          # camera rectangle at zoom 1 (output aspect ratio, as large as fits)
    base_h: float
    keyframes: tuple
    region: tuple          # (w, h, x, y) source area the camera ever sees; cropped first

    def rect_at(self, t):
        """(w, h, x, y) of the camera rectangle in source pixels at shot time t (seconds)."""
        zoom, cx, cy = _state_at(self.keyframes, t)
        w, h = self.base_w / zoom, self.base_h / zoom
        return w, h, (self.src_w - w) * cx, (self.src_h - h) * cy

    def filtergraph(self, fps, out_w, out_h):
        """perspective (camera move over the cropped region) + scale to the 4K output size."""
        t = f"(in/{fps})"
        zoom = f"exp({_piecewise(self.keyframes, t, lambda k: math.log(k.zoom))})"
        cx = _piecewise(self.keyframes, t, lambda k: k.crop_x)
        cy = _piecewise(self.keyframes, t, lambda k: k.crop_y)
        _, _, rx, ry = self.region
        w, h = f"({_num(self.base_w)}/{zoom})", f"({_num(self.base_h)}/{zoom})"
        x = f"(({self.src_w}-{w})*{cx}-{rx})"
        y = f"(({self.src_h}-{h})*{cy}-{ry})"
        corners = {"x0": x, "y0": y, "x1": f"{x}+{w}", "y1": y,
                   "x2": x, "y2": f"{y}+{h}", "x3": f"{x}+{w}", "y3": f"{y}+{h}"}
        options = ":".join(f"{name}='{expr}'" for name, expr in corners.items())
        return (f"perspective={options}:interpolation=cubic:sense=source:eval=frame,"
                f"scale={out_w}:{out_h}:flags=lanczos")


def camera_move(info, out_w, out_h, shot, shot_length):
    """CameraMove for a shot with "keyframes", or None for a static shot.

    Raises ValueError with a message naming the problem for an invalid keyframe list."""
    raw = shot.get("keyframes")
    if not raw:
        return None
    if shot.get("fit", "fill") != "fill":
        raise ValueError('"keyframes" need "fit": "fill" (a camera move crops the frame)')
    keyframes = _parse(raw, shot, shot_length)
    src_w, src_h = info["width"], info["height"]
    base_w, base_h = _base_size(src_w, src_h, out_w, out_h)
    move = CameraMove(src_w, src_h, base_w, base_h, keyframes, (src_w, src_h, 0, 0))
    return CameraMove(src_w, src_h, base_w, base_h, keyframes, _visible_region(move, shot_length))


def _parse(raw, shot, shot_length):
    if not isinstance(raw, list):
        raise ValueError('"keyframes" must be a list of {"t": seconds, "zoom", "crop_x", "crop_y"}')
    zoom = float(shot.get("zoom", 1.0))
    cx, cy = float(shot.get("crop_x", 0.5)), float(shot.get("crop_y", 0.5))
    keyframes, last_t = [], -1.0
    for i, k in enumerate(raw):
        if "t" not in k:
            raise ValueError(f'keyframe {i + 1} has no "t" (seconds from the shot start)')
        t = float(k["t"])
        if t <= last_t:
            raise ValueError(f"keyframe {i + 1}: times must increase (t={t} after t={last_t})")
        if t > shot_length + 1e-6:
            raise ValueError(f"keyframe {i + 1}: t={t} is after the shot ends ({shot_length:.2f} s)")
        zoom, cx, cy = float(k.get("zoom", zoom)), float(k.get("crop_x", cx)), float(k.get("crop_y", cy))
        if zoom < 1.0:
            raise ValueError(f"keyframe {i + 1}: zoom {zoom} < 1 would show past the frame edge")
        if not (0.0 <= cx <= 1.0 and 0.0 <= cy <= 1.0):
            raise ValueError(f"keyframe {i + 1}: crop_x / crop_y must be between 0 and 1")
        ease = k.get("ease", "in_out")
        if ease not in EASINGS:
            raise ValueError(f"keyframe {i + 1}: ease {ease!r} is not one of {', '.join(EASINGS)}")
        keyframes.append(Keyframe(t, zoom, cx, cy, ease))
        last_t = t
    return tuple(keyframes)


def _base_size(src_w, src_h, out_w, out_h):
    """Largest output-shaped rectangle in the source (zoom 1), unrounded: the camera moves in
    sub-pixel steps. Same geometry as frame_fitting.crop_box, which rounds for a static crop."""
    target = out_w / out_h
    if src_w / src_h > target:
        return src_h * target, float(src_h)
    return float(src_w), src_w / target


def _ease(p, kind):
    if kind == "in":
        return p * p
    if kind == "out":
        return 1 - (1 - p) * (1 - p)
    if kind == "in_out":
        return p * p * (3 - 2 * p)
    return p


def _ease_expr(p, kind):
    if kind == "in":
        return f"({p}*{p})"
    if kind == "out":
        return f"(1-(1-{p})*(1-{p}))"
    if kind == "in_out":
        return f"({p}*{p}*(3-2*{p}))"
    return p


def _state_at(keyframes, t):
    """(zoom, crop_x, crop_y) at time t; mirrors the ffmpeg expressions in CameraMove.filtergraph."""
    if t <= keyframes[0].t:
        k = keyframes[0]
        return k.zoom, k.crop_x, k.crop_y
    for a, b in zip(keyframes, keyframes[1:]):
        if t < b.t:
            e = _ease((t - a.t) / (b.t - a.t), b.ease)
            zoom = math.exp(math.log(a.zoom) + (math.log(b.zoom) - math.log(a.zoom)) * e)
            return zoom, a.crop_x + (b.crop_x - a.crop_x) * e, a.crop_y + (b.crop_y - a.crop_y) * e
    k = keyframes[-1]
    return k.zoom, k.crop_x, k.crop_y


def _piecewise(keyframes, t, value):
    """ffmpeg expression for value(keyframe) interpolated over time t (holds outside the range)."""
    expr = _num(value(keyframes[-1]))
    for a, b in reversed(list(zip(keyframes, keyframes[1:]))):
        va, vb = value(a), value(b)
        if abs(vb - va) < 1e-9:
            segment = _num(va)
        else:
            p = f"clip(({t}-{_num(a.t)})/{_num(b.t - a.t)},0,1)"
            segment = f"({_num(va)}+{_num(vb - va)}*{_ease_expr(p, b.ease)})"
        expr = segment if expr == segment else f"if(lt({t},{_num(b.t)}),{segment},{expr})"
    return expr


def _visible_region(move, shot_length):
    """Even-sized (w, h, x, y) bounding box of every camera rectangle during the shot."""
    times = [0.0, shot_length] + [k.t for k in move.keyframes]
    for a, b in zip(move.keyframes, move.keyframes[1:]):
        times += [a.t + (b.t - a.t) * i / _SAMPLES_PER_SEGMENT for i in range(1, _SAMPLES_PER_SEGMENT)]
    rects = [move.rect_at(t) for t in times]
    left = max(0, math.floor(min(x for _, _, x, _ in rects)) - 2)
    top = max(0, math.floor(min(y for _, _, _, y in rects)) - 2)
    right = min(move.src_w, math.ceil(max(x + w for w, _, x, _ in rects)) + 2)
    bottom = min(move.src_h, math.ceil(max(y + h for _, h, _, y in rects)) + 2)
    left, top = left // 2 * 2, top // 2 * 2
    w, h = (right - left) // 2 * 2, (bottom - top) // 2 * 2
    return w, h, left, top


def _num(value):
    return f"{value:.6g}"
