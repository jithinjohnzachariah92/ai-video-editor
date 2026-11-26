"""`ave scan [folder] [--speech]` - inventory clips: size, length, HDR, GPS, talking share, contact sheets.

Results go to projects/_library/<folder>/ (clips.json, thumbs/, sheet_XX.jpg) and are reused on re-scan.
"""
import json
from pathlib import Path

from ave import run_events
from ave.analysis.contact_sheets import contact_sheet
from ave.audio.audio_io import decode_audio
from ave.audio.speech_detection import speech_intervals
from ave.clip_files import videos_in
from ave.media_probe import probe
from ave.process_runner import log
from ave.video.thumbnails import save_thumbnail
from ave.workspace_paths import CLIP_LIBRARY, RAW_FOOTAGE

HELP = "inventory clips, contact sheets, GPS, speech share"
CLIPS_PER_SHEET = 30


def add_parser(subparsers):
    p = subparsers.add_parser("scan", help=HELP)
    p.add_argument("folder", nargs="?", help="defaults to raw footage/")
    p.add_argument("--speech", action="store_true", help="also measure how much of each clip is talking")
    p.set_defaults(run=run_command)


def _describe(info):
    text = f"{info['name']} {info.get('width')}x{info.get('height')} {info['duration']:.1f}s"
    if info.get("hdr"):
        text += " HDR"
    if "speech_share" in info:
        text += f" speech {int(info['speech_share'] * 100)}%"
    return text


def run_command(args):
    folder = Path(args.folder).expanduser() if args.folder else RAW_FOOTAGE
    clips = videos_in(folder)
    if not clips:
        raise SystemExit(f"no videos in {folder}")
    out = CLIP_LIBRARY / folder.name
    (out / "thumbs").mkdir(parents=True, exist_ok=True)
    index_path = out / "clips.json"
    previous = {c["path"]: c for c in json.loads(index_path.read_text())} if index_path.exists() else {}

    results = []
    for i, clip in enumerate(clips):
        info = previous.get(str(clip)) or probe(clip)
        thumb = out / "thumbs" / f"{clip.stem}.jpg"
        if not thumb.exists():
            save_thumbnail(info, max(0.0, info["duration"] * 0.5), 384, thumb)
        if args.speech and "speech_share" not in info and info.get("has_audio"):
            intervals = speech_intervals(decode_audio(str(clip)))
            info["speech"] = intervals
            info["speech_share"] = round(sum(b - a for a, b in intervals) / max(info["duration"], 0.01), 2)
        results.append(info)
        log(f"[{i + 1}/{len(clips)}] {_describe(info)}")
        run_events.emit("clip_scanned", index=i, total=len(clips), clip=info["name"],
                        duration=round(info["duration"], 2), speech_share=info.get("speech_share"))
    index_path.write_text(json.dumps(results, indent=1))

    sheets = []
    for start in range(0, len(results), CLIPS_PER_SHEET):
        batch = results[start:start + CLIPS_PER_SHEET]
        items = []
        for info in batch:
            label = f"{Path(info['path']).stem} {info['duration']:.0f}s"
            if "speech_share" in info:
                label += f" talk {int(info['speech_share'] * 100)}%"
            items.append((out / "thumbs" / f"{Path(info['path']).stem}.jpg", label))
        sheet = out / f"sheet_{start // CLIPS_PER_SHEET + 1:02d}.jpg"
        sheets.append(str(contact_sheet(items, sheet, title=f"{folder.name} {start + 1}-{start + len(batch)}")))
        run_events.emit("output", kind="contact_sheet", path=sheets[-1])
    total = sum(i["duration"] for i in results)
    log(json.dumps({"clips": len(results), "total_min": round(total / 60, 1), "index": str(index_path),
                    "sheets": sheets}, indent=1))
