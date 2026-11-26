"""Titles, subtitles and labels placed by the storyboard (not speech captions)."""
from ave.text.ass_subtitle_format import ass_color, escape_text
from ave.workspace_paths import OUTPUT_SIZES


def text_event(item, style, output_format, start, end):
    """item: {"text", "style": title|subtitle|label|caption, "y": % from top, "color": "#RRGGBB"}."""
    width, height = OUTPUT_SIZES[output_format]
    role = item.get("style", "title")
    role_style = style.get(role, {})
    y = height * float(item.get("y", role_style.get("y", 20))) / 100
    text = item.get("text", "")
    if role_style.get("uppercase"):
        text = text.upper()
    fade = int(role_style.get("fade_ms", 200))
    tags = f"\\an5\\pos({width/2:.0f},{y:.0f})\\fad({fade},{fade})"
    if item.get("color"):
        tags += f"\\c{ass_color(item['color'])}"
    return (start, end, role, f"{{{tags}}}{escape_text(text)}")
