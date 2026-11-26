"""`ave check <video>` - verify an export: 4K?, codec, fps, bitrate, loudness, plus a frame sheet to look at."""
import json
import re
import shutil
import tempfile
from pathlib import Path

from ave import run_events
from ave.analysis.contact_sheets import contact_sheet
from ave.media_probe import probe
from ave.process_runner import log, run
from ave.video.thumbnails import save_thumbnail
from ave.workspace_paths import EXPORT, OUTPUT_SIZES, WORKING

HELP = "resolution, codec, loudness, frame sheet"


def add_parser(subparsers):
    p = subparsers.add_parser("check", help=HELP)
    p.add_argument("video", help="file name in export/ or any path")
    p.add_argument("--frames", type=int, default=8)
    p.set_defaults(run=run_command)


def _loudness_and_peak(path):
    text = run(["ffmpeg", "-hide_banner", "-i", path, "-vn", "-af", "ebur128=peak=true", "-f", "null", "-"],
               capture=True, check=False).stderr.decode(errors="ignore")
    loudness = re.findall(r"I:\s+(-?[\d.]+) LUFS", text)
    peak = re.findall(r"Peak:\s+(-?[\d.]+) dBFS", text)
    return (float(loudness[-1]) if loudness else None), (float(peak[-1]) if peak else None)


def check_video(path, frame_count=8):
    path = Path(path).expanduser()
    if not path.exists() and (EXPORT / path.name).exists():
        path = EXPORT / path.name
    info = probe(path)
    loudness, peak = _loudness_and_peak(path)

    WORKING.mkdir(parents=True, exist_ok=True)
    tmp = Path(tempfile.mkdtemp(prefix=f"check_{path.stem}_", dir=WORKING))
    frames = []
    for j in range(frame_count):
        t = info["duration"] * (j + 0.5) / frame_count
        frame = tmp / f"{j:02d}.jpg"
        save_thumbnail(info, t, 480, frame)
        frames.append((frame, f"{t:.1f}s"))
    sheet = path.with_name(f"{path.stem}.check.jpg")
    contact_sheet(frames, sheet, columns=4, tile_width=480 if info.get("orientation") == "landscape" else 270)
    shutil.rmtree(tmp, ignore_errors=True)

    size = path.stat().st_size
    summary = {"file": str(path), "resolution": f"{info.get('width')}x{info.get('height')}",
               "is_4k": (info.get("width"), info.get("height")) in OUTPUT_SIZES.values(),
               "codec": info.get("codec"), "fps": info.get("fps"), "duration": round(info["duration"], 2),
               "size_mb": round(size / 1e6, 1), "mbps": round(size * 8 / max(info["duration"], 0.01) / 1e6, 1),
               "loudness_lufs": loudness, "true_peak_dbfs": peak, "frame_sheet": str(sheet)}
    log(json.dumps(summary, indent=1))
    run_events.emit("check", **summary)
    run_events.emit("output", kind="frame_sheet", path=str(sheet))
    return summary


def run_command(args):
    check_video(args.video, args.frames)
