"""Thumbnail options for a video: a frame, sized for YouTube, with optional bold text.

Frames are "clean": taken from the original clip at that moment, graded and framed exactly as in the
render but without the video's own on-screen titles (which would clash with the thumbnail text).
Map shots, or `--from-export`, use the rendered frame instead.

Landscape videos give 1280x720 thumbnails, vertical ones 720x1280. Text is the house font (Poppins
Black), white with a dark outline, up to two lines, sized to fit, placed at the top or bottom. Each image
is a JPEG under YouTube's 2 MB limit, saved in projects/<name>/thumbnails/ (kept with the project: the
creator picks one). The agent chooses the moments (faces, emotion, the payoff) and the words.
"""
import subprocess
import tempfile
from pathlib import Path

from ave.workspace_paths import FONTS

LANDSCAPE, VERTICAL = (1280, 720), (720, 1280)
MAX_BYTES = 2 * 1024 * 1024


def clean_frame(job, shots, seconds, out_path):
    """The render's picture at `seconds` without burned-in text, or None for a map shot."""
    from ave.render.video_segments import framed_filtergraph
    shot = next((s for s in shots if s.start <= seconds < s.start + s.length), shots[-1])
    if shot.spec.get("route"):
        return None
    source_seconds = shot.source_in + (seconds - shot.start) * shot.speed
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-ss", f"{source_seconds:.3f}", "-i", shot.info["path"],
                    "-vf", framed_filtergraph(job, shot), "-frames:v", "1", str(out_path)], check=True)
    return out_path


def frame_at(video, seconds, out_path):
    """One full-quality frame of `video` at `seconds`, as PNG."""
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-ss", f"{seconds:.3f}", "-i", str(video), "-frames:v", "1",
                    str(out_path)], check=True)
    return out_path


def _font(size):
    from PIL import ImageFont
    for name in ("Poppins-Black.ttf", "Poppins-ExtraBold.ttf", "Poppins-Bold.ttf"):
        if (FONTS / name).exists():
            return ImageFont.truetype(str(FONTS / name), size)
    return ImageFont.load_default(size)


def _wrap(text, draw, font, max_width):
    words, lines, line = text.split(), [], ""
    for word in words:
        trial = f"{line} {word}".strip()
        if draw.textlength(trial, font=font) <= max_width or not line:
            line = trial
        else:
            lines.append(line)
            line = word
    return lines + ([line] if line else [])


def compose(frame_path, size, text=None, position="bottom"):
    """The frame cropped/scaled to `size` (cover), with `text` drawn on it. Returns a PIL image."""
    from PIL import Image, ImageDraw, ImageOps
    image = ImageOps.fit(Image.open(frame_path).convert("RGB"), size, Image.Resampling.LANCZOS)
    if not text:
        return image
    draw = ImageDraw.Draw(image)
    width, height = size
    words = text.upper()
    font_size = int(height * (0.16 if width > height else 0.075))
    while font_size > 18:
        font = _font(font_size)
        lines = _wrap(words, draw, font, width * 0.9)
        if len(lines) <= 2 and all(draw.textlength(l, font=font) <= width * 0.9 for l in lines):
            break
        font_size = int(font_size * 0.9)
    line_height = int(font_size * 1.1)
    block = line_height * len(lines)
    top = int(height * 0.06) if position == "top" else height - block - int(height * 0.07)
    stroke = max(3, font_size // 9)
    for i, line in enumerate(lines):
        x = (width - draw.textlength(line, font=font)) / 2
        draw.text((x, top + i * line_height), line, font=font, fill="white", stroke_width=stroke, stroke_fill="black")
    return image


def save_jpeg(image, out_path, max_bytes=MAX_BYTES):
    """JPEG at the best quality that stays under `max_bytes`."""
    for quality in (92, 85, 78, 70, 60):
        image.save(out_path, "JPEG", quality=quality, optimize=True)
        if Path(out_path).stat().st_size <= max_bytes:
            return out_path
    raise SystemExit(f"couldn't get {out_path.name} under 2 MB")


def make_thumbnails(video, out_dir, moments, vertical=False, start_index=1, clean=None):
    """moments = [(seconds, text or None, "top"|"bottom"), ...] -> list of saved paths.
    `clean(seconds, path)` returns a text-free frame (or None to fall back to the rendered one)."""
    out_dir.mkdir(parents=True, exist_ok=True)
    size = VERTICAL if vertical else LANDSCAPE
    saved = []
    with tempfile.TemporaryDirectory() as tmp:
        for i, (seconds, text, position) in enumerate(moments, start_index):
            frame = (clean(seconds, Path(tmp) / f"f{i}.png") if clean else None) or frame_at(video, seconds, Path(tmp) / f"f{i}.png")
            saved.append(save_jpeg(compose(frame, size, text, position), out_dir / f"thumb_{i}.jpg"))
    return saved
