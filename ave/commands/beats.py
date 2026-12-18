"""`ave beats <project> [--max-shift 0.25] [--dry-run]` - put the cuts of music-led stretches on the beat.

Finds the beats of the storyboard's music bed (from music_in; cached in the project cache), then moves each
cut that has the bed playing on both sides onto the nearest beat, by at most --max-shift seconds, changing
only the length of the shot before it. Talking shots ("music": false or "pauses") and their cuts are left
alone. Prints the tempo and the share of music-led cuts on the beat before and after.

For a short whose song is added later in the YouTube app there's no music file to listen to: use
`ave tempo --bpm` instead.
"""
import json
from pathlib import Path

from ave import storyboard_edits as edits
from ave.audio.beat_tracking import music_beats
from ave.commands.storyboard import _write
from ave.render.audio_track import find_music
from ave.render.beat_snap import (MAX_SHIFT, SnapShot, beat_share, cut_grid, is_music_led, snap_cuts,
                                  timeline_beats)
from ave.render.storyboard_job import find_storyboard, load_render_job
from ave.render.timeline import build_timeline

HELP = "move cuts in music-led stretches onto the music bed's beats"


def add_parser(subparsers):
    p = subparsers.add_parser("beats", help=HELP)
    p.add_argument("project")
    p.add_argument("--max-shift", type=float, default=MAX_SHIFT,
                   help=f"seconds a cut may move (default {MAX_SHIFT})")
    p.add_argument("--dry-run", action="store_true", help="report without changing the storyboard")
    p.set_defaults(run=run_command)


def run_command(args):
    if not 0.02 <= args.max_shift <= 1.0:
        raise SystemExit("--max-shift must be between 0.02 and 1.0 seconds")
    path = Path(find_storyboard(args.project))
    job = load_render_job(path)
    audio = job.storyboard.get("audio") or {}
    mode = audio.get("mode", "original")
    if mode not in ("music", "mix") or not audio.get("music"):
        raise SystemExit("beats: this storyboard has no music bed (audio mode music or mix with a music file); "
                         "for a song added in the YouTube app use `ave tempo --bpm`")
    music_file = find_music(job, audio["music"])
    if not music_file.exists():
        raise SystemExit(f"beats: music file not found: {audio['music']}")
    found = music_beats(music_file, float(audio.get("music_in", 0)), job.cache_dir)
    if not found["beats"]:
        raise SystemExit(f"beats: no steady beat found in {music_file.name}; nothing changed")

    shots, total = build_timeline(job, timing_only=True)
    beats, grid = cut_grid(timeline_beats(found["beats"], found["duration"], total), args.max_shift)
    snaps = [SnapShot(s.length, (s.info["duration"] - s.source_in) / s.speed, s.speed, is_music_led(s.spec, mode))
             for s in shots]
    music_cuts = [s.start + s.length for i, s in enumerate(shots[:-1]) if snaps[i].music_led and snaps[i + 1].music_led]
    lengths, report = snap_cuts(snaps, beats, job.fps, args.max_shift)

    after_cuts, cursor = [], 0.0
    for i, length in enumerate(lengths[:-1]):
        cursor += length
        if snaps[i].music_led and snaps[i + 1].music_led:
            after_cuts.append(cursor)
    before, after = beat_share(music_cuts, beats, job.fps), beat_share(after_cuts, beats, job.fps)
    print(f"{music_file.name}: {found['bpm']:g} BPM, {len(found['beats'])} beats from {float(audio.get('music_in', 0)):g}s; cutting on the {grid}")
    if before is None:
        print("no cut has the music bed on both sides: nothing to snap")
        return
    moved = [r for r in report if r[2] is not None and abs(r[2] - r[1]) > 0.5 / job.fps]
    for cut, old, new, reason in report:
        if new is None:
            print(f"cut after shot {cut} at {old:.2f}s: left, {reason}")
    print(f"{len(music_cuts)} music-led cuts: {before:.0%} on the {grid} before, {after:.0%} after "
          f"({len(moved)} moved, by up to {max((abs(r[2] - r[1]) for r in moved), default=0):.2f}s)")
    print(f"length {total:.2f}s -> {sum(lengths):.2f}s")
    if not moved:
        print("already on the beat: nothing to save")
        return
    updated = json.loads(path.read_text())          # the file as written, not the job's merged view
    for shot, length in zip(shots, lengths):
        if abs(length - shot.length) > 1e-9:
            fitted = edits.retime_shot(updated["shots"][shot.index], shot.length, length)
            fitted["dur"] = round(length * shot.speed, 4)
            updated["shots"][shot.index] = fitted
    problems = edits.check(updated)
    if problems:
        raise SystemExit("beats: not saved, the snapped storyboard has problems:\n- " + "\n- ".join(problems))
    if args.dry_run:
        print("dry run: the snapped storyboard passes the checks; nothing saved")
        return
    _write(path, updated)
    print(f"saved {path}")
