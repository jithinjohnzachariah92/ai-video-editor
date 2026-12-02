"""`ave tempo <project> --bpm 104 [--beats 2] [--dry-run]` - cut a short to a song's tempo.

For a short whose music is added later in the YouTube app (a trending sound, `ave render --for-app`):
each shot's time on screen is snapped to a whole number of cuts, a cut being `--beats` beats at `--bpm`
(so with --beats 2 at 104 BPM, shots last 1.15 s, 2.31 s, 3.46 s...). A shot never asks for more of its
clip than exists: if the nearest whole cut is too long it's rounded down, and a clip shorter than one cut
stays as it is (reported). The storyboard records "tempo": {"bpm", "beats_per_cut"}; the song's start
point is chosen in the app, so its first beat lines up with the first cut.
"""
import json
import math
import os
from pathlib import Path

from ave.process_runner import log
from ave.render.storyboard_job import find_storyboard, load_render_job
from ave.render.timeline import build_timeline

HELP = "snap a short's shots to whole beats of a song (--bpm), for a sound added in the YouTube app"


def add_parser(subparsers):
    p = subparsers.add_parser("tempo", help=HELP)
    p.add_argument("project", help="the short's project name")
    p.add_argument("--bpm", type=float, required=True, help="the song's tempo in beats per minute (40-220)")
    p.add_argument("--beats", type=int, default=2, help="beats per cut (default 2; 4 = one bar for slower edits)")
    p.add_argument("--dry-run", action="store_true", help="show the new lengths without changing the storyboard")
    p.set_defaults(run=run_command)


def snap_length(on_screen, available, unit):
    """Seconds on screen snapped to whole units without exceeding `available`; None if not even one unit fits."""
    whole = max(1, round(on_screen / unit))
    if whole * unit > available + 1e-6:
        whole = math.floor(available / unit + 1e-9)
    return whole * unit if whole >= 1 else None


def run_command(args):
    if not 40 <= args.bpm <= 220:
        raise SystemExit("--bpm must be between 40 and 220")
    if not 1 <= args.beats <= 16:
        raise SystemExit("--beats must be between 1 and 16")
    path = find_storyboard(args.project)
    job = load_render_job(path)
    shots, total = build_timeline(job)
    unit = args.beats * 60.0 / args.bpm
    data = json.loads(path.read_text())
    new_total, kept = 0.0, []
    for shot in shots:
        available = (shot.info["duration"] - shot.source_in) / shot.speed  # all the clip left, on screen
        snapped = snap_length(shot.length, available, unit)
        if snapped is None:
            kept.append(shot.index + 1)
            new_total += shot.length
            continue
        data["shots"][shot.index]["dur"] = round(snapped * shot.speed, 4)
        new_total += snapped
    data["tempo"] = {"bpm": args.bpm, "beats_per_cut": args.beats}
    log(f"{path.parent.name}: {len(shots)} shots at {args.bpm:g} BPM, {args.beats} beats a cut ({unit:.3f} s): "
        f"{total:.1f} s -> {new_total:.1f} s")
    if kept:
        log(f"left as they are (clip shorter than one cut): shots {', '.join(map(str, kept))}")
    if args.dry_run:
        return
    tmp = Path(f"{path}.part")
    tmp.write_text(json.dumps(data, indent=1, ensure_ascii=False) + "\n")
    os.replace(tmp, path)
    log(f"saved {path}")
