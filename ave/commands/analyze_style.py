"""`ave style <reference videos> --name N [--compare <project>]` - measure reference videos and draft a style sheet.

Pacing is measured as a profile (typical shot, spread, how fast it opens, pace by thirds) plus the share of
cuts on the music's beat next to what random cutting would score. --compare puts a project's storyboard
next to the references on the same measures. References are the creator's own uploads or files they put in
reference/ themselves (docs/agent/non_negotiable_rules.md: no downloading other creators' videos).

Per reference: <name>.sheet.jpg (24 frames) and <name>.style.json (pacing, palette, saturation,
loudness) in reference/. With --name, a draft styles/<N>.json is written for the agent to finish by eye.
"""
import json
from pathlib import Path

from ave.analysis.contact_sheets import contact_sheet
from ave.audio.beat_tracking import music_beats
from ave.analysis.reference_measurements import (music_cut_share, pacing_profile)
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
    p.add_argument("--compare", metavar="PROJECT", help="show a project's pacing next to the references'")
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
             "sheet": str(REFERENCE / f"{path.stem}.sheet.jpg"),
             **pacing_profile(cuts, info["duration"])}
    found = (music_beats(path, 0.0, REFERENCE_FRAMES / "beats", ignore_times=cuts)   # a cut is not a beat
             if info.get("has_audio", True) else {"beats": []})
    stats["music_cuts"] = music_cut_share(cuts, found["beats"], info["duration"], frames=2)
    if stats["music_cuts"] and info.get("has_audio", True):
        # in a finished mix a cut's own sound can pass for a beat: the reading with cut sounds left in is an
        # upper bound, the one with them hidden a lower one (on-beat cuts hide some beats). Keep both.
        plain = music_cut_share(cuts, music_beats(path, 0.0, REFERENCE_FRAMES / "beats")["beats"], info["duration"], frames=2)
        if plain:
            stats["music_cuts"]["share_with_cut_sounds"] = plain["share"]
    stats["music_bpm"] = found.get("bpm")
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
    for key in ("median_shot_sec", "shot_p10_sec", "shot_p90_sec", "cuts_first_15s", "cuts_first_30s"):
        values = [s[key] for s in all_stats if s.get(key) is not None]
        if values:
            style["pacing"][key] = round(float(np.median(values)), 2)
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


def project_pacing(name):
    """The same pacing measures for a project, from its storyboard (and its music bed's beats)."""
    from ave.render.audio_track import find_music
    from ave.render.storyboard_job import find_storyboard, load_render_job
    from ave.render.timeline import build_timeline
    job = load_render_job(find_storyboard(name))
    shots, total = build_timeline(job, timing_only=True)
    cuts = [s.start for s in shots[1:]]
    stats = {"file": f"{name} (storyboard)", "duration": round(total, 1), "cuts": len(cuts),
             "cuts_per_min": round(len(cuts) / max(total, 1) * 60, 1), **pacing_profile(cuts, total)}
    audio = job.storyboard.get("audio") or {}
    if audio.get("mode") in ("music", "mix") and audio.get("music"):
        found = music_beats(find_music(job, audio["music"]), float(audio.get("music_in", 0)), job.cache_dir)
        from ave.render.beat_snap import timeline_beats
        stats["music_cuts"] = music_cut_share(cuts, timeline_beats(found["beats"], found["duration"], total), total, frames=2)   # same yardstick as the references
        stats["music_bpm"] = found.get("bpm")
    return stats


COMPARE_ROWS = (("length", lambda s: f"{s['duration']:.0f}s"),
                ("cuts per minute", lambda s: f"{s['cuts_per_min']:g}"),
                ("typical shot", lambda s: f"{s['median_shot_sec']:g}s" if s.get("median_shot_sec") else "-"),
                ("short..long shots (p10..p90)", lambda s: f"{s['shot_p10_sec']:g}..{s['shot_p90_sec']:g}s" if s.get("shot_p10_sec") else "-"),
                ("cuts in first 15 s", lambda s: str(s.get("cuts_first_15s", "-"))),
                ("cuts in first 30 s", lambda s: str(s.get("cuts_first_30s", "-"))),
                ("cuts/min by third", lambda s: " / ".join(f"{v:g}" for v in s["cuts_per_min_by_third"]) if s.get("cuts_per_min_by_third") else "-"),
                ("cuts on the music", lambda s: _music_cell(s.get("music_cuts"))))


def _music_cell(m):
    if not m:
        return "-"
    low, high = sorted((m["share"], m.get("share_with_cut_sounds", m["share"])))
    value = f"{low:.0%}" if high - low <= 0.1 else f"{low:.0%}-{high:.0%}"
    return f"{value} (chance {m['chance']:.0%})"


def print_comparison(columns):
    width = max(len(c["file"]) for c in columns) + 2
    print(f"{'':30}" + "".join(f"{c['file'][:width - 2]:<{width}}" for c in columns))
    for label, cell in COMPARE_ROWS:
        print(f"{label:30}" + "".join(f"{cell(c):<{width}}" for c in columns))


def run_command(args):
    refs = [Path(p).expanduser() for p in args.refs] or videos_in(REFERENCE)
    all_stats, all_images = [], []
    for ref in refs:
        stats, images = measure_reference(ref)
        all_stats.append(stats)
        all_images += images
        log(json.dumps({k: v for k, v in stats.items() if k != "palette"}))
    if args.compare:
        print_comparison(all_stats + [project_pacing(args.compare)])
    if args.name and all_stats:
        log(f"draft style sheet: {draft_style(args.name, all_stats, all_images)}")
