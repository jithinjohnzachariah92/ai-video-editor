"""`ave check <video>` - verify an export: 4K?, codec, fps, bitrate, loudness, plus a frame sheet to look at,
and findings a viewer would notice (analysis/render_checks.py): black gaps, loudness off target, clipping and,
when the video's project is known, text under the Shorts player or too small for a phone."""
import json
import re
import shutil
import tempfile
from pathlib import Path

from ave import run_events
from ave.analysis.contact_sheets import contact_sheet
from ave.analysis.face_check import face_findings
from ave.analysis.render_checks import audio_findings, black_findings, text_findings
from ave.media_probe import probe
from ave.process_runner import log, run
from ave.video.thumbnails import save_thumbnail
from ave.workspace_paths import EXPORT, OUTPUT_SIZES, PROJECTS, WORKING

HELP = "resolution, codec, loudness, frame sheet"


def add_parser(subparsers):
    p = subparsers.add_parser("check", help=HELP)
    p.add_argument("video", help="file name in export/ or any path")
    p.add_argument("--frames", type=int, default=8)
    p.set_defaults(run=run_command)


def _measure(path):
    """One decoding pass: integrated loudness, true peak, and black stretches (picture scaled down first)."""
    text = run(["ffmpeg", "-hide_banner", "-i", path,
                "-vf", "fps=10,scale=320:-2,blackdetect=d=0.3:pix_th=0.10", "-af", "ebur128=peak=true", "-f", "null", "-"],
               capture=True, check=False).stderr.decode(errors="ignore")
    return parse_measurements(text)


def parse_measurements(text):
    loudness = re.findall(r"I:\s+(-?[\d.]+) LUFS", text)
    peak = re.findall(r"Peak:\s+(-?[\d.]+) dBFS", text)
    black = [(float(a), float(b)) for a, b in re.findall(r"black_start:\s*([\d.]+)\s+black_end:\s*([\d.]+)", text)]
    return (float(loudness[-1]) if loudness else None), (float(peak[-1]) if peak else None), black


def _project_job(path):
    """The render job of the project this export belongs to, if any (export/<project>[.app].mp4)."""
    name = path.name.split(".")[0]
    if not (PROJECTS / name / "storyboard.json").exists():
        return None
    from ave.render.storyboard_job import load_render_job
    try:
        return load_render_job(name)
    except SystemExit:
        return None


def _faces(frames):
    """Cut-off faces on the check frames (skipped without the face model, or if a frame can't be read)."""
    from PIL import Image
    readable = []
    for frame, label in frames:
        try:
            readable.append((float(label.rstrip("s")), Image.open(frame).convert("RGB")))
        except (OSError, ValueError):
            continue
    try:
        return face_findings(readable)
    except Exception as error:  # the check must never stop a render's report
        log(f"face check skipped: {error}")
        return []


def findings_for(job, duration, loudness, peak, black):
    target = None
    if job is not None:
        target = (job.storyboard.get("audio") or {}).get("target_lufs", (job.style.get("audio") or {}).get("target_lufs", -14.0))
    text = text_findings(job.storyboard, job.style) if job is not None else []
    return text + audio_findings(loudness, peak, target if job is not None else -14.0) + black_findings(black, duration)


def check_video(path, frame_count=8, job=None):
    path = Path(path).expanduser()
    if not path.exists() and (EXPORT / path.name).exists():
        path = EXPORT / path.name
    info = probe(path)
    loudness, peak, black = _measure(path)
    findings = findings_for(job or _project_job(path), info["duration"], loudness, peak, black)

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
    findings += _faces(frames)
    shutil.rmtree(tmp, ignore_errors=True)

    size = path.stat().st_size
    summary = {"file": str(path), "resolution": f"{info.get('width')}x{info.get('height')}",
               "is_4k": (info.get("width"), info.get("height")) in OUTPUT_SIZES.values(),
               "codec": info.get("codec"), "fps": info.get("fps"), "duration": round(info["duration"], 2),
               "size_mb": round(size / 1e6, 1), "mbps": round(size * 8 / max(info["duration"], 0.01) / 1e6, 1),
               "loudness_lufs": loudness, "true_peak_dbfs": peak, "frame_sheet": str(sheet), "findings": findings}
    log(json.dumps({k: v for k, v in summary.items() if k != "findings"}, indent=1))
    for f in findings:
        log(f"{f['level'].upper()} {f['where']}: {f['problem']} -> {f['suggestion']}")
    if not findings:
        log("no findings: text placement, size, black gaps and loudness look fine")
    run_events.emit("check", **summary)
    run_events.emit("output", kind="frame_sheet", path=str(sheet))
    return summary


def run_command(args):
    check_video(args.video, args.frames)
