"""Render one animated map shot to a silent 4K clip.

Leg shot (the planner beat before each stop), over its duration:
  0-18%   camera pulls back from the previous stop to frame the whole leg
  12-70%  the route draws itself (walk solid, boat long dashes, transit dashed arc) with a glowing head
  68-100% destination pin pops, its name appears, camera eases towards it
  always  planner card (stop n of N, name, time and distance), progress strip, earlier legs faded,
          upcoming stops as faint dots, OpenStreetMap credit
Overview shot: the whole trip (or a leg range) draws stop by stop: the "here's the full plan" beat.

The static map is drawn once per shot at the finest zoom the camera reaches; each frame is a
sub-pixel crop of it plus the overlay, piped straight into ffmpeg.
"""
import math
import subprocess
from dataclasses import dataclass

from PIL import Image, ImageDraw, ImageFilter, ImageFont

from ave.maps.base_map_drawing import draw_base_map
from ave.maps.journey import leg_for_shot
from ave.maps.map_themes import rgba, theme
from ave.maps.web_mercator import ground_metres_per_unit, to_xy
from ave.process_runner import log

RENDER_VERSION = 4                      # bump when the look changes, to invalidate cached map clips
MAX_BASE_SIDE = 14000                   # px; caps memory for very long camera moves
GLOW_DOWNSCALE = 4
FRAME_MARGINS = (0.10, 0.30, 0.10, 0.16)    # left, top, right, bottom: room for the card and strip
MIN_VIEW_GROUND_METRES = 650


# ---------- easing and geometry ----------

def ease_in_out(t):
    t = min(1.0, max(0.0, t))
    return 4 * t ** 3 if t < 0.5 else 1 - (-2 * t + 2) ** 3 / 2


def ease_out_back(t):
    t = min(1.0, max(0.0, t))
    c = 1.9
    return 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2


def phase(t, start, end):
    return min(1.0, max(0.0, (t - start) / (end - start)))


def cumulative_lengths(points):
    total, out = 0.0, [0.0]
    for (xa, ya), (xb, yb) in zip(points, points[1:]):
        total += math.hypot(xb - xa, yb - ya)
        out.append(total)
    return out


def partial_path(points, cumulative, length):
    """Points along the path up to `length`, ending exactly at that distance."""
    if length >= cumulative[-1]:
        return list(points)
    out = [points[0]]
    for i in range(1, len(points)):
        if cumulative[i] >= length:
            span = cumulative[i] - cumulative[i - 1] or 1.0
            f = (length - cumulative[i - 1]) / span
            (xa, ya), (xb, yb) = points[i - 1], points[i]
            out.append((xa + (xb - xa) * f, ya + (yb - ya) * f))
            return out
        out.append(points[i])
    return out


def dashes(points, dash, gap):
    """Split a polyline into dash polylines."""
    pieces, current, on, left = [], [points[0]], True, dash
    for (xa, ya), (xb, yb) in zip(points, points[1:]):
        seg = math.hypot(xb - xa, yb - ya)
        pos = 0.0
        while seg - pos > left:
            pos += left
            f = pos / seg
            p = (xa + (xb - xa) * f, ya + (yb - ya) * f)
            if on:
                current.append(p)
                pieces.append(current)
            current = [p]
            on, left = not on, gap if on else dash
        left -= seg - pos
        if on:
            current.append((xb, yb))
    if on and len(current) > 1:
        pieces.append(current)
    return pieces


def arc_points(points, bend=0.22, steps=48):
    """A gentle quadratic arc from first to last point (transit legs aren't on streets)."""
    (xa, ya), (xb, yb) = points[0], points[-1]
    mx, my = (xa + xb) / 2, (ya + yb) / 2
    cx, cy = mx - (yb - ya) * bend, my + (xb - xa) * bend
    return [((1 - t) ** 2 * xa + 2 * (1 - t) * t * cx + t * t * xb,
             (1 - t) ** 2 * ya + 2 * (1 - t) * t * cy + t * t * yb) for t in (i / steps for i in range(steps + 1))]


def display_path(leg):
    return arc_points(leg.points) if leg.mode == "transit" else leg.points


# ---------- camera ----------

@dataclass
class Camera:
    cx: float
    cy: float
    units_per_px: float

    def extent(self, width, height):
        hw, hh = width * self.units_per_px / 2, height * self.units_per_px / 2
        return self.cx - hw, self.cy - hh, self.cx + hw, self.cy + hh


def blend(a, b, t):
    """Pan linearly, zoom geometrically (constant perceived zoom speed)."""
    return Camera(a.cx + (b.cx - a.cx) * t, a.cy + (b.cy - a.cy) * t,
                  a.units_per_px * (b.units_per_px / a.units_per_px) ** t)


def fit_view(points, width, height, lat, margins=FRAME_MARGINS, min_ground_metres=MIN_VIEW_GROUND_METRES):
    """Camera that fits `points` inside the frame minus the margins (fractions of the frame)."""
    left, top, right, bottom = margins
    xs, ys = [p[0] for p in points], [p[1] for p in points]
    span_x, span_y = max(xs) - min(xs), max(ys) - min(ys)
    avail_w, avail_h = width * (1 - left - right), height * (1 - top - bottom)
    min_units = min_ground_metres / ground_metres_per_unit(lat) / width
    u = max(span_x / avail_w, span_y / avail_h, min_units)
    # centre of the available region, mapped back to the frame centre
    cx = (min(xs) + max(xs)) / 2 - (left - right) / 2 * width * u
    cy = (min(ys) + max(ys)) / 2 - (top - bottom) / 2 * height * u
    return Camera(cx, cy, u)


def centred_on(point, base, width, height, zoom, margins=FRAME_MARGINS):
    left, top, right, bottom = margins
    u = base.units_per_px * zoom
    return Camera(point[0] - (left - right) / 2 * width * u, point[1] - (top - bottom) / 2 * height * u, u)


# ---------- drawing helpers ----------

class Fonts:
    def __init__(self, fonts_dir, unit):
        self.dir, self.unit, self.cache = fonts_dir, unit, {}

    def get(self, weight, size):
        key = (weight, size)
        if key not in self.cache:
            path = self.dir / f"Poppins-{weight}.ttf"
            px = max(8, int(size * self.unit))
            self.cache[key] = ImageFont.truetype(str(path), px) if path.exists() else ImageFont.load_default(px)
        return self.cache[key]


def draw_pin(draw, x, y, unit, palette, scale=1.0, number=None, fonts=None):
    if scale <= 0.01:
        return
    halo, ring, core = 30 * unit * scale, 17 * unit * scale, 12 * unit * scale
    draw.ellipse((x - halo, y - halo, x + halo, y + halo), fill=rgba(palette["route"], 0.28))
    draw.ellipse((x - ring, y - ring, x + ring, y + ring), fill=rgba(palette["pin_ring"]))
    draw.ellipse((x - core, y - core, x + core, y + core), fill=rgba(palette["route"]))
    if number is not None and fonts and scale > 0.6:
        draw.text((x, y), str(number), font=fonts.get("Bold", 15 * scale), fill=rgba("#FFFFFF"), anchor="mm")
    else:
        dot = 4.5 * unit * scale
        draw.ellipse((x - dot, y - dot, x + dot, y + dot), fill=rgba(palette["pin_ring"]))


def draw_visited(draw, x, y, unit, palette):
    r, inner = 10 * unit, 7 * unit
    draw.ellipse((x - r, y - r, x + r, y + r), fill=rgba(palette["pin_ring"]))
    draw.ellipse((x - inner, y - inner, x + inner, y + inner), fill=rgba(palette["route"]))


def draw_upcoming(draw, x, y, unit, palette):
    r = 6 * unit
    draw.ellipse((x - r, y - r, x + r, y + r), outline=rgba(palette["upcoming"]), width=max(1, int(2.5 * unit)))


def draw_card(draw, fonts, palette, unit, lines, alpha, slide, width):
    """Top-left planner card. lines = [(text, weight, size, colour_key), ...]."""
    if alpha <= 0.01:
        return
    pad, gap = 30 * unit, 10 * unit
    measured = [(t, fonts.get(w, s), c) for t, w, s, c in lines if t]
    widths = [draw.textlength(t, font=f) for t, f, _ in measured]
    heights = [f.getbbox("Ag")[3] for _, f, _ in measured]
    card_w = min(max(widths) + 2 * pad, width - 120 * unit)
    card_h = sum(heights) + gap * (len(measured) - 1) + 2 * pad
    x0 = 56 * unit - (1 - slide) * 80 * unit
    y0 = 56 * unit
    draw.rounded_rectangle((x0, y0, x0 + card_w, y0 + card_h), radius=22 * unit, fill=rgba(palette["card"], alpha))
    draw.rounded_rectangle((x0, y0 + pad, x0 + 7 * unit, y0 + card_h - pad), radius=3 * unit,
                           fill=rgba(palette["card_accent"], alpha))
    y = y0 + pad
    for (text, font, colour), h in zip(measured, heights):
        draw.text((x0 + pad + 6 * unit, y), text, font=font, fill=rgba(palette[colour], alpha))
        y += h + gap


def draw_label(draw, fonts, palette, unit, x, y, text, alpha, frame_w):
    if alpha <= 0.01:
        return
    font = fonts.get("SemiBold", 30)
    w, h = draw.textlength(text, font=font), font.getbbox("Ag")[3]
    pad_x, pad_y, offset = 18 * unit, 10 * unit, 36 * unit
    left = x + offset if x + offset + w + 2 * pad_x < frame_w - 40 * unit else x - offset - w - 2 * pad_x
    top = y - h / 2 - pad_y
    draw.rounded_rectangle((left, top, left + w + 2 * pad_x, top + h + 2 * pad_y), radius=14 * unit,
                           fill=rgba(palette["card"], alpha))
    draw.text((left + pad_x, top + pad_y), text, font=font, fill=rgba(palette["text"], alpha))


def draw_progress_strip(draw, palette, unit, width, height, total_stops, reached, partial):
    """Dots for every stop along the bottom; `reached` stops done, `partial` (0..1) of the next segment."""
    if total_stops < 2:
        return
    span = min(width * 0.5, total_stops * 70 * unit)
    x0, y = (width - span) / 2, height - 52 * unit
    step = span / (total_stops - 1)
    draw.rounded_rectangle((x0 - 26 * unit, y - 22 * unit, x0 + span + 26 * unit, y + 22 * unit),
                           radius=22 * unit, fill=rgba(palette["card"]))
    done_x = x0 + step * min(total_stops - 1, reached + partial)
    draw.line((x0, y, x0 + span, y), fill=rgba(palette["upcoming"]), width=max(1, int(3 * unit)))
    draw.line((x0, y, done_x, y), fill=rgba(palette["route"]), width=max(1, int(4 * unit)))
    for i in range(total_stops):
        x = x0 + step * i
        r = (9 if i == reached + (1 if partial >= 1 else 0) else 6) * unit
        done = i <= reached or (i == reached + 1 and partial >= 1)
        fill = rgba(palette["route"]) if done else rgba(palette["land"])
        outline = rgba(palette["pin_ring"], 0.8) if done else rgba(palette["upcoming"])
        draw.ellipse((x - r, y - r, x + r, y + r), fill=fill, outline=outline, width=max(1, int(2 * unit)))


# ---------- the shot ----------

class RouteShot:
    def __init__(self, journey, spec, frames, fps, size, fonts_dir):
        self.journey, self.spec, self.frames, self.fps = journey, spec, frames, fps
        self.width, self.height = size
        self.unit = min(size) / 1000
        self.fonts = Fonts(fonts_dir, self.unit)
        self.duration = frames / fps
        self.lat = journey.legs[0].origin.lat
        self.overview = bool(spec.get("overview"))
        if self.overview:
            first, last = spec.get("legs", [0, len(journey.legs) - 1])
            self.legs = journey.legs[first:last + 1]
            self.leg = None
        else:
            self.leg = leg_for_shot(journey, spec)
            self.legs = [self.leg]
        theme_name = spec.get("theme") or (self.leg.spec.get("theme") if self.leg else None) or "night"
        self.palette = theme(theme_name)
        self._plan_camera()

    # camera plan
    def _plan_camera(self):
        w, h = self.width, self.height
        if self.overview:
            points = [p for leg in self.legs for p in display_path(leg)]
            view = fit_view(points, w, h, self.lat, margins=(0.08, 0.26, 0.08, 0.14))
            self.keys = [(0.0, centred_on((view.cx, view.cy), view, w, h, 1.02, (0, 0, 0, 0))),
                         (1.0, centred_on((view.cx, view.cy), view, w, h, 0.97, (0, 0, 0, 0)))]
            return
        leg = self.leg
        view = fit_view(display_path(leg), w, h, self.lat)
        start = centred_on(leg.origin.xy, view, w, h, 0.6)
        mid = ((view.cx + leg.destination.xy[0]) / 2, (view.cy + leg.destination.xy[1]) / 2)
        end = Camera(mid[0], mid[1], view.units_per_px * 0.84)
        self.keys = [(0.0, start), (0.18, view), (0.70, view), (1.0, end)]

    def camera(self, t):
        for (t0, a), (t1, b) in zip(self.keys, self.keys[1:]):
            if t <= t1:
                return blend(a, b, ease_in_out(phase(t, t0, t1)))
        return self.keys[-1][1]

    # base map
    def build_base(self, layers):
        samples = [self.camera(i / 40) for i in range(41)]
        extents = [c.extent(self.width, self.height) for c in samples]
        x0, y0 = min(e[0] for e in extents), min(e[1] for e in extents)
        x1, y1 = max(e[2] for e in extents), max(e[3] for e in extents)
        u = min(c.units_per_px for c in samples)
        u = max(u, (x1 - x0) / MAX_BASE_SIDE, (y1 - y0) / MAX_BASE_SIDE)
        self._warn_if_outside_area(x0, y0, x1, y1)
        pad = 4 * u
        self.base_extent = (x0 - pad, y0 - pad, x1 + pad, y1 + pad)
        self.base_u = u
        self.base = draw_base_map(layers, self.palette, self.base_extent, u)

    def _warn_if_outside_area(self, x0, y0, x1, y1):
        south, west, north, east = self.journey.area
        ax0, ay0 = to_xy(north, west)
        ax1, ay1 = to_xy(south, east)
        if x0 < ax0 or y0 < ay0 or x1 > ax1 or y1 > ay1:
            log("warning: the map camera sees beyond map_area, so frame edges will be empty; "
                "widen \"map_area\" (taller for vertical video)")

    def _base_frame(self, cam):
        x0, y0, x1, y1 = cam.extent(self.width, self.height)
        bx, by, u = self.base_extent[0], self.base_extent[1], self.base_u
        box = ((x0 - bx) / u, (y0 - by) / u, (x1 - bx) / u, (y1 - by) / u)
        return self.base.transform((self.width, self.height), Image.Transform.EXTENT, box,
                                   resample=Image.Resampling.BILINEAR)

    # frame
    def frame(self, index):
        t = index / max(1, self.frames - 1)
        seconds = index / self.fps
        cam = self.camera(t)
        x0, y0, _, _ = cam.extent(self.width, self.height)
        to_screen = lambda pts: [((x - x0) / cam.units_per_px, (y - y0) / cam.units_per_px) for x, y in pts]
        image = self._base_frame(cam).convert("RGBA")
        overlay = Image.new("RGBA", image.size, (0, 0, 0, 0))
        draw = ImageDraw.Draw(overlay)
        glow_lines = []
        unit, palette = self.unit, self.palette
        stops = self.journey.stops

        if self.overview:
            state = self._overview_state(t)
        else:
            state = self._leg_state(t)

        # earlier legs (faded)
        for leg in state["done_legs"]:
            self._stroke(draw, to_screen(display_path(leg)), leg.mode, palette["route_done"], 6)
        # legs being drawn
        for leg, progress in state["drawing"]:
            path = display_path(leg)
            cumulative = cumulative_lengths(path)
            drawn = to_screen(partial_path(path, cumulative, cumulative[-1] * progress))
            if len(drawn) > 1:
                glow_lines.append(drawn)
                self._stroke(draw, drawn, leg.mode, palette["route"], 9)
                if progress < 1:
                    hx, hy = drawn[-1]
                    r = 11 * unit
                    draw.ellipse((hx - r, hy - r, hx + r, hy + r), fill=rgba("#FFFFFF"),
                                 outline=rgba(palette["route"]), width=int(4 * unit))
        # stops
        for i, place in enumerate(stops):
            x, y = to_screen([place.xy])[0]
            kind = state["stop_kind"](i)
            if kind == "upcoming":
                draw_upcoming(draw, x, y, unit, palette)
            elif kind == "visited":
                draw_visited(draw, x, y, unit, palette)
            elif kind[0] == "pin":
                number = i + 1 if self.overview else None
                draw_pin(draw, x, y, unit, palette, kind[1], number, self.fonts)
        if state.get("label"):
            place, alpha = state["label"]
            x, y = to_screen([place.xy])[0]
            draw_label(draw, self.fonts, palette, unit, x, y, place.name, alpha, self.width)

        draw_card(draw, self.fonts, palette, unit, state["card"], min(1.0, seconds / 0.35),
                  ease_in_out(seconds / 0.45), self.width)
        draw_progress_strip(draw, palette, unit, self.width, self.height, len(stops),
                            state["strip"][0], state["strip"][1])
        draw.text((self.width - 28 * unit, self.height - 18 * unit), "© OpenStreetMap contributors",
                  font=self.fonts.get("Medium", 15), fill=rgba(palette["credit"]), anchor="rs")

        if glow_lines:
            image = Image.alpha_composite(image, self._glow(glow_lines))
        return Image.alpha_composite(image, overlay).convert("RGB")

    def _stroke(self, draw, points, mode, colour, width_units):
        width = max(1, int(width_units * self.unit))
        fill = rgba(colour)
        if mode == "walk":
            draw.line(points, fill=fill, width=width, joint="curve")
            return
        dash, gap = (26, 16) if mode == "boat" else (12, 12)
        for piece in dashes(points, dash * self.unit, gap * self.unit):
            draw.line(piece, fill=fill, width=width, joint="curve")

    def _glow(self, lines):
        small = (self.width // GLOW_DOWNSCALE, self.height // GLOW_DOWNSCALE)
        mask = Image.new("L", small, 0)
        d = ImageDraw.Draw(mask)
        for line in lines:
            d.line([(x / GLOW_DOWNSCALE, y / GLOW_DOWNSCALE) for x, y in line], fill=170,
                   width=max(2, int(26 * self.unit / GLOW_DOWNSCALE)), joint="curve")
        mask = mask.filter(ImageFilter.GaussianBlur(10 * self.unit / GLOW_DOWNSCALE)).resize(
            (self.width, self.height), Image.Resampling.BILINEAR)
        glow = Image.new("RGBA", (self.width, self.height), rgba(self.palette["route_glow"]))
        glow.putalpha(mask)
        return glow

    # per-shot animation state
    def _leg_state(self, t):
        leg, d = self.leg, self.duration
        stop_number = leg.index + 1                 # destination index in journey.stops
        progress = ease_in_out(phase(t, 0.12, 0.70))
        pop = ease_out_back((t - 0.68) * d / 0.45) if t >= 0.68 else 0.0
        label_alpha = phase(t, 0.72, 0.72 + 0.3 / d)

        def stop_kind(i):
            if i < stop_number:
                return "visited"
            if i == stop_number:
                return ("pin", pop) if pop > 0 else "upcoming"
            return "upcoming"

        total = len(self.journey.stops)
        return {
            "done_legs": self.journey.legs[:leg.index],
            "drawing": [(leg, progress)],
            "stop_kind": stop_kind,
            "label": (leg.destination, label_alpha),
            "card": [(f"STOP {stop_number + 1} OF {total}", "Bold", 21, "card_accent"),
                     (leg.destination.name, "Bold", 50, "text"),
                     (leg.summary, "Medium", 29, "muted"),
                     (leg.spec.get("note"), "Medium", 25, "muted")],
            "strip": (stop_number - 1, progress if pop <= 0 else 1.0),
        }

    def _overview_state(self, t):
        legs = self.legs
        weights = [math.sqrt(max(1.0, cumulative_lengths(display_path(l))[-1])) for l in legs]
        total_w = sum(weights)
        progress = ease_in_out(phase(t, 0.10, 0.82)) * total_w
        done, drawing, acc = [], [], 0.0
        reached = legs[0].index                    # journey stop index reached so far
        for leg, w in zip(legs, weights):
            if progress >= acc + w:
                drawing.append((leg, 1.0))
                reached = leg.index + 1
            elif progress > acc:
                drawing.append((leg, (progress - acc) / w))
            acc += w
        first_stop, last_stop = legs[0].index, legs[-1].index + 1
        pops = {}
        for i in range(first_stop, reached + 1):
            pops[i] = 1.0

        def stop_kind(i):
            if i < first_stop:
                return "visited"
            if i in pops:
                return ("pin", 1.0)
            return "upcoming" if i <= last_stop else "upcoming"

        walk_km = sum(l.metres for l in legs if l.mode == "walk") / 1000
        stop_count = last_stop - first_stop + 1
        return {
            "done_legs": self.journey.legs[:legs[0].index],
            "drawing": drawing,
            "stop_kind": stop_kind,
            "label": None,
            "card": [(self.spec.get("kicker", "THE FULL ROUTE"), "Bold", 21, "card_accent"),
                     (self.spec.get("title", f"{stop_count} stops in one day"), "Bold", 50, "text"),
                     (self.spec.get("subtitle", f"{walk_km:.1f} km on foot"), "Medium", 29, "muted")],
            "strip": (max(0, reached - 1), 1.0 if reached > first_stop else 0.0),
        }


def render_route_clip(journey, layers, spec, frames, fps, size, encoder_args, fonts_dir, out_path):
    """Write the shot to out_path (silent mp4). Written to a temp name and renamed when complete."""
    shot = RouteShot(journey, spec, frames, fps, size, fonts_dir)
    shot.build_base(layers)
    width, height = size
    tmp = out_path.with_suffix(".tmp.mp4")
    encoder = subprocess.Popen(["ffmpeg", "-y", "-v", "error", "-f", "rawvideo", "-pix_fmt", "rgb24",
                                "-s", f"{width}x{height}", "-r", str(fps), "-i", "-", "-an"]
                               + encoder_args + ["-r", str(fps), str(tmp)],
                               stdin=subprocess.PIPE, stderr=subprocess.PIPE)
    try:
        for i in range(frames):
            encoder.stdin.write(shot.frame(i).tobytes())
        encoder.stdin.close()
    except BrokenPipeError:
        pass
    if encoder.wait():
        raise SystemExit(f"map clip encode failed: {encoder.stderr.read().decode(errors='ignore')[-2000:]}")
    tmp.rename(out_path)
    return out_path
