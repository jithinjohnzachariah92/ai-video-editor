"""Write ASS subtitle files that ffmpeg (libass) burns into the video.

All on-screen text (titles, labels, captions) is an "event": (start, end, role, ass_text).
Roles map to styles defined in the header: title, subtitle, label, caption.
"""
from pathlib import Path

from ave.workspace_paths import OUTPUT_SIZES

ROLES = ("title", "subtitle", "label", "caption")

STYLE_FIELDS = ("Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, "
                "Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, "
                "Shadow, Alignment, MarginL, MarginR, MarginV, Encoding")


def ass_color(hex_color, default="#FFFFFF"):
    """'#RRGGBB' or '#RRGGBBAA' (AA = opacity) -> ASS '&HAABBGGRR' (ASS alpha 00 = opaque)."""
    h = (hex_color or default).lstrip("#")
    r, g, b = h[0:2], h[2:4], h[4:6]
    opacity = int(h[6:8], 16) if len(h) == 8 else 255
    return f"&H{255 - opacity:02X}{b}{g}{r}".upper()


def ass_time(seconds):
    seconds = max(0.0, seconds)
    hours, rest = divmod(seconds, 3600)
    minutes, secs = divmod(rest, 60)
    return f"{int(hours)}:{int(minutes):02d}:{secs:05.2f}"


def escape_text(text):
    """Make user text safe inside an ASS event (braces start override tags)."""
    return str(text).replace("\\", "/").replace("{", "(").replace("}", ")").replace("\n", "\\N")


def _style_line(role, s, width, short_side):
    size = short_side * float(s.get("size", 5)) / 100
    boxed = bool(s.get("box"))
    outline_color = s.get("box_color", "#000000B0") if boxed else s.get("outline_color", "#000000")
    outline = short_side * float(s.get("box_pad" if boxed else "outline", 1.2 if boxed else 0.35)) / 100
    margin = int(width * float(s.get("margin", 8)) / 100)
    shadow = short_side * float(s.get("shadow", 0.15)) / 100
    return (f"Style: {role},{s.get('font', 'Poppins')},{size:.0f},{ass_color(s.get('color'))},"
            f"{ass_color(s.get('highlight', '#FFD54A'))},{ass_color(outline_color)},"
            f"{ass_color(s.get('shadow_color', '#00000080'))},{-1 if s.get('bold', True) else 0},0,0,0,100,100,"
            f"{float(s.get('spacing', 0)):.1f},0,{3 if boxed else 1},{outline:.1f},"
            f"{shadow:.1f},5,{margin},{margin},0,1")


def ass_header(style, output_format):
    width, height = OUTPUT_SIZES[output_format]
    short_side = min(width, height)
    lines = ["[Script Info]", "ScriptType: v4.00+", f"PlayResX: {width}", f"PlayResY: {height}",
             "WrapStyle: 0", "ScaledBorderAndShadow: yes", "", "[V4+ Styles]", f"Format: {STYLE_FIELDS}"]
    lines += [_style_line(role, style.get(role, {}), width, short_side) for role in ROLES]
    lines += ["", "[Events]", "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text"]
    return "\n".join(lines) + "\n"


def write_ass_window(path, header, events, window_start, window_end):
    """Write the events that overlap [window_start, window_end], shifted to start at 0.

    Each video segment gets its own file. Returns True if any event was written.
    """
    lines = [header]
    for start, end, role, text in sorted(events):
        if end <= window_start or start >= window_end:
            continue
        lines.append(f"Dialogue: 0,{ass_time(max(start, window_start) - window_start)},"
                     f"{ass_time(min(end, window_end) - window_start)},{role},,0,0,0,,{text}")
    Path(path).write_text("\n".join(lines) + "\n", encoding="utf-8")
    return len(lines) > 1
