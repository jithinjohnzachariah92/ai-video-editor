"""`ave style <reference videos> --name N` - measure reference videos and draft a style sheet.

Per reference: <name>.sheet.jpg (24 frames) and <name>.style.json (pacing, palette, saturation,
loudness) in reference/. With --name, a draft styles/<N>.json is written for the agent to finish by eye.
"""
import json
from pathlib import Path

from ave.analysis.contact_sheets import contact_sheet
from ave.analysis.reference_measurements import (dominant_colors, integrated_loudness,
                                                 saturation_and_brightness, scene_cut_times)
from ave.clip_files import videos_in
from ave.media_probe import probe
from ave.process_runner import log
from ave.style_sheets import DEFAULT_STYLE, deep_merge
from ave.video.thumbnails import save_thumbnail
from ave.workspace_paths import REFERENCE, REFERENCE_FRAMES, USER_STYLES

HELP = "measure reference videos, write a draft style sheet"
FRAMES_PER_REFERENCE = 24


def add_parser(subparsers):
    p = subparsers.add_parser("style", help=HELP)
    p.add_argument("refs", nargs="*", help="defaults to every video in reference/")
    p.add_argument("--name", help="write styles/<name>.json from the measurements")
    p.set_defaults(run=run_command)


def measure_reference(path):
    import numpy as np
    info = probe(path)
    cuts = scene_cut_times(str(path))
    bounds = [0.0] + cuts + [info["duration"]]
    shot_lengths = [round(b - a, 2) for a, b in zip(bounds, bounds[1:]) if b - a > 0.05]

    frame_dir = REFERENCE_FRAMES / path.stem
    frame_dir.mkdir(parents=True, exist_ok=True)
    frames = []
    for j in range(FRAMES_PER_REFERENCE):
        t = info["duration"] * (j + 0.5) / FRAMES_PER_REFERENCE
        frame = frame_dir / f"{j:02d}.jpg"
        if frame.exists() or save_thumbnail(info, t, 384, frame):
            frames.append((frame, f"{t:5.1f}s"))
    images = [f for f, _ in frames]
    saturation, brightness = saturation_and_brightness(images)

    stats = {"file": path.name, "duration": round(info["duration"], 1),
             "aspect": f"{info.get('width')}x{info.get('height')}", "orientation": info.get("orientation"),
             "cuts": len(cuts),
             "avg_shot_sec": round(float(np.mean(shot_lengths)), 2) if shot_lengths else None,
             "median_shot_sec": round(float(np.median(shot_lengths)), 2) if shot_lengths else None,
             "cuts_per_min": round(len(cuts) / max(info["duration"], 1) * 60, 1),
             "mean_saturation": round(saturation, 3) if saturation is not None else None,
             "mean_brightness": round(brightness, 3) if brightness is not None else None,
             "loudness_lufs": integrated_loudness(path), "palette": dominant_colors(images),
             "sheet": str(REFERENCE / f"{path.stem}.sheet.jpg")}
    contact_sheet(frames, REFERENCE / f"{path.stem}.sheet.jpg", columns=6,
                  tile_width=256 if info.get("orientation") == "vertical" else 384,
                  title=f"{path.name}  avg shot {stats['avg_shot_sec']}s  {stats['cuts_per_min']} cuts/min")
    (REFERENCE / f"{path.stem}.style.json").write_text(json.dumps(stats, indent=1))
    return stats, images


def draft_style(name, all_stats, all_images):
    import numpy as np
    style = deep_merge(DEFAULT_STYLE, {"name": name})
    shot_lengths = [s["avg_shot_sec"] for s in all_stats if s["avg_shot_sec"]]
    style["pacing"]["avg_shot_sec"] = round(float(np.median(shot_lengths)), 2) if shot_lengths else 2.0
    orientations = [s["orientation"] for s in all_stats]
    style["format"] = max(set(orientations), key=orientations.count)
    style["reference_palette"] = dominant_colors(all_images)
    saturations = [s["mean_saturation"] for s in all_stats if s["mean_saturation"] is not None]
    if saturations:
        style["grade"]["saturation"] = round(min(1.35, max(0.9, 1.0 + (float(np.mean(saturations)) - 0.35) * 1.2)), 2)
    loudness = [s["loudness_lufs"] for s in all_stats if s["loudness_lufs"]]
    if loudness:
        style["audio"]["target_lufs"] = round(float(np.median(loudness)), 1)
    style["_notes"] = ("Draft from measurements. Look at the reference sheets and set fonts, caption "
                       "colours, sizes, positions and transitions by eye before using it.")
    USER_STYLES.mkdir(parents=True, exist_ok=True)
    path = USER_STYLES / f"{name}.json"
    path.write_text(json.dumps(style, indent=1))
    return path


def run_command(args):
    refs = [Path(p).expanduser() for p in args.refs] or videos_in(REFERENCE)
    all_stats, all_images = [], []
    for ref in refs:
        stats, images = measure_reference(ref)
        all_stats.append(stats)
        all_images += images
        log(json.dumps({k: v for k, v in stats.items() if k != "palette"}))
    if args.name and all_stats:
        log(f"draft style sheet: {draft_style(args.name, all_stats, all_images)}")
