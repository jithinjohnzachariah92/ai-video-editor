"""Problems a viewer would notice, found in code instead of by eye: text hidden under the Shorts player,
text too small to read on a phone, black gaps, and sound that is too quiet, too loud or clipping.

Text checks need only the storyboard and style, so they run before any render (`ave storyboard <p> check`)
as well as after one (`ave check`). Each finding says where (shot number or time), what is wrong, and the
`ave storyboard` change that fixes it.

The thresholds are heuristics, kept here in one place:
- SHORTS_UI: the area the YouTube Shorts player covers on a 1080x1920 frame (top bar 144 px, the bottom
  title/channel/subscribe block 470 px, the right-hand buttons 178 px wide in the lower half), as measured
  for organic Shorts; scaled to 4K. Published templates differ (some keep the bottom 672 px clear): these
  are the measured player, not an ad-safe margin.
- MIN_TEXT_SIZE: the smallest text size (percent of the frame's short side, the style's unit) that stays
  readable on a phone, per format. A style can set "min_text_size" to change it.
"""
import math
from pathlib import Path

from ave.workspace_paths import FONTS, OUTPUT_SIZES

SHORTS_UI = {"top": 144 / 1920, "bottom": 470 / 1920, "right": 178 / 1080, "left": 48 / 1080,
             # the right-hand buttons (like, dislike, comment, share, remix) stack in the lower half, above the
             # bottom block: a wide title near the top is clear of them
             "right_from": 0.45}
MIN_TEXT_SIZE = {"vertical": 6.0, "square": 5.0, "landscape": 4.0}
LOUDNESS_TOLERANCE_LU = 1.5
MAX_TRUE_PEAK_DBFS = -1.0
MIN_BLACK_SECONDS = 0.3
EDGE_SECONDS = 0.7          # fades at the very start and end are intended
LINE_HEIGHT = 1.0           # an ASS font size is already the line height


def libass_em_ratio(font_path):
    """libass makes an ASS font size equal to the font's Windows line height (OS/2 usWinAscent + usWinDescent),
    so the em it draws is size * unitsPerEm / (winAscent + winDescent): 0.5675 for Poppins. Checked against
    libass itself: Poppins Bold at size 281 draws "£11 SALT BEEF BAGEL" 1577 px wide; this predicts 1584."""
    import struct
    data = Path(font_path).read_bytes()
    tables = {}
    for i in range(struct.unpack(">H", data[4:6])[0]):
        tag, _, offset, _ = struct.unpack(">4sIII", data[12 + 16 * i:28 + 16 * i])
        tables[tag] = offset
    units_per_em = struct.unpack(">H", data[tables[b"head"] + 18:tables[b"head"] + 20])[0]
    win_ascent, win_descent = struct.unpack(">HH", data[tables[b"OS/2"] + 74:tables[b"OS/2"] + 78])
    return units_per_em / (win_ascent + win_descent)


def _font(role_style, size_px):
    """The font at the em size libass draws for this ASS size, or None without the font file."""
    from PIL import ImageFont
    path = FONTS / ("Poppins-Bold.ttf" if role_style.get("bold", True) else "Poppins-Regular.ttf")
    try:
        return ImageFont.truetype(str(path), max(1, round(size_px * libass_em_ratio(path))))
    except (OSError, KeyError, ValueError):
        return None


def _text_width(font, text, size_px):
    if font is None:
        return len(text) * size_px * 0.33      # Poppins' average advance at libass scale, without the font file
    return font.getlength(text)


def wrap_lines(text, font, size_px, max_width):
    """Lines as libass's smart wrap would break them (by words, at the style's margins)."""
    lines = []
    for paragraph in str(text).split("\n"):
        words, line = paragraph.split(), ""
        for word in words:
            candidate = f"{line} {word}".strip()
            if line and _text_width(font, candidate, size_px) > max_width:
                lines.append(line)
                line = word
            else:
                line = candidate
        lines.append(line)
    return lines


def text_box(item, style, output_format):
    """(left, top, right, bottom) in output pixels, the role, the size in percent, and the lines."""
    width, height = OUTPUT_SIZES[output_format]
    short_side = min(width, height)
    role = item.get("style", "title")
    role_style = style.get(role, {})
    size_pct = float(role_style.get("size", 5))
    size_px = short_side * size_pct / 100
    margin = width * float(role_style.get("margin", 8)) / 100
    text = str(item.get("text", ""))
    if role_style.get("uppercase"):
        text = text.upper()
    font = _font(role_style, size_px)
    lines = wrap_lines(text, font, size_px, width - 2 * margin)
    line_width = max((_text_width(font, line, size_px) for line in lines), default=0)
    pad = short_side * float(role_style.get("box_pad", 0)) / 100 if role_style.get("box") else 0
    box_w, box_h = line_width + 2 * pad, len(lines) * size_px * LINE_HEIGHT + 2 * pad
    cy = height * float(item.get("y", role_style.get("y", 20))) / 100
    return (width / 2 - box_w / 2, cy - box_h / 2, width / 2 + box_w / 2, cy + box_h / 2), role, size_pct, lines


def _text_items(storyboard):
    """(where, item) for every placed text: per-shot items and overlays."""
    for number, shot in enumerate(storyboard.get("shots") or [], start=1):
        for k, item in enumerate(shot.get("text") or []):
            if isinstance(item, dict) and item.get("text"):
                yield {"shot": number, "item": k, "field": f"text.{k}"}, item
    for k, item in enumerate(storyboard.get("overlays") or []):
        if isinstance(item, dict) and item.get("text"):
            yield {"overlay": k + 1, "at": item.get("start")}, item


def _where(place):
    return f"shot {place['shot']}" if "shot" in place else f"overlay {place['overlay']} (at {place.get('at')}s)"


def text_findings(storyboard, style):
    """Text hidden under the Shorts player (vertical videos), too small for a phone, or running off the frame."""
    output_format = storyboard.get("format", "vertical")
    if output_format not in OUTPUT_SIZES:
        return []
    width, height = OUTPUT_SIZES[output_format]
    minimum = float(style.get("min_text_size", MIN_TEXT_SIZE[output_format]))
    findings = []
    for place, item in _text_items(storyboard):
        (left, top, right, bottom), role, size_pct, lines = text_box(item, style, output_format)
        quote = " / ".join(lines)[:60]
        fix_target = f"{place['shot']} {place['field']}" if "shot" in place else None
        if output_format == "vertical":
            ui_top, ui_bottom = height * SHORTS_UI["top"], height * (1 - SHORTS_UI["bottom"])
            safe_right = width * (1 - SHORTS_UI["right"])
            if bottom > ui_bottom:
                y_ok = math.floor((ui_bottom - (bottom - top) / 2) / height * 100)
                findings.append(_finding("fix", place, "text_under_player_bottom", f'"{quote}" ({role}) sits under the Shorts player\'s title and subscribe area',
                                         f"move it up to y={y_ok} or less", fix_target and f"bin/ave storyboard <p> set {fix_target}.y={y_ok}"))
            elif top < ui_top:
                y_ok = math.ceil((ui_top + (bottom - top) / 2) / height * 100)
                findings.append(_finding("fix", place, "text_under_player_top", f'"{quote}" ({role}) sits under the Shorts player\'s top bar',
                                         f"move it down to y={y_ok} or more", fix_target and f"bin/ave storyboard <p> set {fix_target}.y={y_ok}"))
            if right > safe_right and bottom > height * SHORTS_UI["right_from"] and top < ui_bottom:
                findings.append(_finding("warn", place, "text_under_player_right", f'"{quote}" ({role}) is wide enough to run under the like/comment buttons on the right',
                                         "shorten it, or break it into two lines", None))
        if size_pct < minimum:
            findings.append(_finding("warn", place, "text_too_small", f'"{quote}" ({role}) is {size_pct:g}% of the frame: small to read on a phone',
                                     f"use {minimum:g}% or more for the style's {role} (styles/<style>.json, \"{role}\".size)", None))
        if left < 0 or right > width:
            findings.append(_finding("fix", place, "text_too_wide", f'"{quote}" ({role}) is wider than the frame', "shorten it", None))
    return findings


def audio_findings(loudness_lufs, true_peak_dbfs, target_lufs):
    findings = []
    if loudness_lufs is not None and target_lufs is not None and abs(loudness_lufs - target_lufs) > LOUDNESS_TOLERANCE_LU:
        direction = "quieter" if loudness_lufs < target_lufs else "louder"
        findings.append({"level": "warn", "code": "loudness_off", "where": "whole video",
                         "problem": f"loudness {loudness_lufs:g} LUFS is {abs(loudness_lufs - target_lufs):.1f} LU {direction} than the target {target_lufs:g}",
                         "suggestion": "re-render; if it persists, check audio.target_lufs and per-shot audio_db", "command": None})
    if true_peak_dbfs is not None and true_peak_dbfs > MAX_TRUE_PEAK_DBFS:
        findings.append({"level": "fix", "code": "true_peak", "where": "whole video",
                         "problem": f"true peak {true_peak_dbfs:g} dBFS: likely to clip after YouTube's encoding",
                         "suggestion": f"keep peaks at {MAX_TRUE_PEAK_DBFS:g} dBFS or lower (lower the loudest shot's audio_db)", "command": None})
    return findings


def black_findings(intervals, duration):
    """intervals: [(start, end)] from ffmpeg blackdetect. Fades at the very start and end are intended."""
    findings = []
    for start, end in intervals:
        if end - start < MIN_BLACK_SECONDS:
            continue
        if start <= EDGE_SECONDS or end >= duration - EDGE_SECONDS:
            continue
        findings.append({"level": "fix", "code": "black_gap", "where": f"{start:.1f}-{end:.1f}s",
                         "problem": f"{end - start:.1f}s of black picture in the middle of the video",
                         "suggestion": "check the shot at that time (bin/ave storyboard <p> show) for a missing or too-short clip",
                         "command": None})
    return findings


def _finding(level, place, code, problem, suggestion, command):
    return {"level": level, "code": code, "where": _where(place), "problem": problem, "suggestion": suggestion, "command": command}
