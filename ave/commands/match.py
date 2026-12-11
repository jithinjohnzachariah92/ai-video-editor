"""`ave match <name> [--shots 3-9] [--no-shake] [--apply]` - find shots that shake or don't match their neighbours.

Per shot: camera shake (% of frame width), exposure (stops) and colour cast (a*, b*), measured on the picture
as framed and graded. A shot is flagged when it differs from the shots on both sides of it; the suggested
"grade" (exposure, warmth) is rendered and measured again before it's offered, and corrected once if it
missed. Shaky shots get "stabilize": true. --apply writes the suggestions through the storyboard checks.
Measurements are cached per shot in the project cache.
"""
import json
import math
import subprocess
from dataclasses import replace
from pathlib import Path

from ave import storyboard_edits as edits
from ave.analysis.shot_look import (CAST_STEP, EXPOSURE_STEP, SHAKE_LIMIT, camera_path, colour_cast,
                                    exposure_stops, outliers, shake_score)
from ave.commands.storyboard import _write
from ave.process_runner import log, short_hash
from ave.render.storyboard_job import find_storyboard, load_render_job
from ave.render.timeline import build_timeline
from ave.render.video_segments import framed_filtergraph
from ave.style_sheets import deep_merge

HELP = "find shots that shake or don't match their neighbours' exposure/colour; suggest stabilize and grade"
SHAKE_FPS = 30
SMALL = (320, 180)
SAMPLES = (0.2, 0.5, 0.8)        # where in the shot colour/exposure frames are taken
WARMTH_PROBE = 0.5
MAX_EXPOSURE = 1.5
CACHE_VERSION = 2


def add_parser(subparsers):
    p = subparsers.add_parser("match", help=HELP)
    p.add_argument("project")
    p.add_argument("--shots", help="e.g. 3-9,12 (default: all)")
    p.add_argument("--no-shake", action="store_true", help="skip the shake measurement (it decodes every frame)")
    p.add_argument("--apply", action="store_true", help="write the suggested grade/stabilize into the storyboard")
    p.set_defaults(run=run_command)


def _ffmpeg_frames(shot, vf, at_seconds, fmt, channels):
    w, h = SMALL
    frames = []
    for t in at_seconds:
        out = subprocess.run(["ffmpeg", "-v", "error", "-ss", f"{shot.source_in + t * shot.speed:.3f}", "-i", shot.info["path"],
                              "-vf", f"{vf},scale={w}:{h},format={fmt}", "-frames:v", "1", "-f", "rawvideo", "-"],
                             capture_output=True).stdout
        if len(out) >= w * h * channels:
            import numpy as np
            frames.append(np.frombuffer(out[:w * h * channels], np.uint8).reshape(h, w, channels))
    return frames


def _look(job, shot, grade=None):
    """(exposure stops, cast) of the shot as framed, with `grade` in place of its own when given."""
    spec = dict(shot.spec)
    if grade is not None:
        spec["grade"] = grade
    graph = framed_filtergraph(job, replace(shot, spec=spec))
    frames = _ffmpeg_frames(shot, graph, [f * shot.length for f in SAMPLES], "rgb24", 3)
    if not frames:
        return None, None
    return exposure_stops(frames), colour_cast(frames)


def _shake(shot):
    import numpy as np
    w, h = SMALL
    out = subprocess.run(["ffmpeg", "-v", "error", "-ss", f"{shot.source_in:.3f}", "-t", f"{shot.source_duration:.3f}",
                          "-i", shot.info["path"], "-vf", f"fps={SHAKE_FPS},scale={w}:{h},format=gray",
                          "-f", "rawvideo", "-"], capture_output=True).stdout
    frames = np.frombuffer(out[:len(out) // (w * h) * w * h], np.uint8).reshape(-1, h, w)
    return shake_score(camera_path(list(frames)), SHAKE_FPS, w)


def _measure(job, shot, with_shake):
    cache = job.cache_dir / "look" / f"{short_hash([CACHE_VERSION, shot.info['path'], shot.source_in, shot.source_duration, shot.speed, framed_filtergraph(job, shot)])}.json"
    data = json.loads(cache.read_text()) if cache.exists() else {}
    if "exposure" not in data:
        data["exposure"], data["cast"] = _look(job, shot)
    if with_shake and "shake" not in data:
        data["shake"] = _shake(shot)
    cache.parent.mkdir(parents=True, exist_ok=True)
    cache.write_text(json.dumps(data))
    return data


def solve(measure, target, start, low, high, tolerance, steps=5):
    """Find a setting whose measurement hits `target`, for a measurement that rises with the setting.

    Measures rather than assumes the response: a grade control's effect depends on the footage (HDR, the
    style's own grade). Secant steps inside a shrinking bracket [low, high]; returns (setting, measured) of
    the best try, so the caller can see when even the limit of the control doesn't get there."""
    tries = {}

    def at(x):
        x = round(max(low, min(high, x)), 3)
        if x not in tries:
            tries[x] = measure(x)
        return x, tries[x]

    x0, y0 = at(start)
    if y0 is None:
        return None, None
    lo, hi = low, high
    x1, y1 = at(start + (0.25 if target > y0 else -0.25))
    for _ in range(steps):
        if y1 is None or abs(y1 - target) <= tolerance:
            break
        if y1 < target:
            lo = max(lo, x1)
        else:
            hi = min(hi, x1)
        guess = x1 + (target - y1) * (x1 - x0) / (y1 - y0) if y1 != y0 else (lo + hi) / 2
        if guess >= hi or guess <= lo:
            edge = hi if guess >= hi else lo
            # past the bracket: if that side is the control's own limit and untried, try the limit itself
            # (the target may simply be out of reach); otherwise bisect
            guess = edge if edge in (low, high) and round(edge, 3) not in tries else (lo + hi) / 2
        x0, y0 = x1, y1
        x1, y1 = at(guess)
        if x1 in (low, high) and y1 is not None and (y1 < target if x1 == high else y1 > target):
            break                       # even the limit falls short: out of reach
        if hi - lo < 0.01:
            break
    best = min(((x, y) for x, y in tries.items() if y is not None), key=lambda xy: abs(xy[1] - target))
    return best


def _suggest_grade(job, shot, own, measured, target_exposure, target_b):
    """A grade that brings the shot to its neighbours, found by rendering and measuring candidates.
    Returns (grade, exposure, cast, notes) - notes say when a control can't get all the way."""
    grade, notes = dict(own), []
    effective = deep_merge(job.style.get("grade", {}), own)     # what the shot renders with now
    if target_exposure is not None:
        e, got = solve(lambda x: _look(job, shot, dict(grade, exposure=x))[0], target_exposure,
                       effective.get("exposure", 0.0), -MAX_EXPOSURE, MAX_EXPOSURE, 0.1)
        if e is not None:
            grade["exposure"] = round(e, 2)
            if abs(got - target_exposure) > 0.2:
                notes.append(f"exposure control limit: reaches {got:+.2f}")
    if target_b is not None and measured["cast"]:
        def warm(x):
            cast = _look(job, shot, dict(grade, warmth=x))[1]
            return cast[1] if cast else None
        w, got = solve(warm, target_b, effective.get("warmth", 0.0), -1.0, 1.0, 1.0)
        if w is not None:
            grade["warmth"] = round(w, 2)
            if abs(got - target_b) > 2.0:
                notes.append(f"warmth limit: b* reaches {got:+.1f}")
    exposure, cast = _look(job, shot, grade)
    return grade, exposure, cast, notes


def run_command(args):
    path = Path(find_storyboard(args.project))
    job = load_render_job(path)
    shots, _ = build_timeline(job, timing_only=True)
    chosen = set(edits.shot_indices(args.shots, len(shots))) if args.shots else set(range(len(shots)))
    footage = [s for s in shots if s.info.get("path") and not s.info.get("route")]
    measured = {}
    for n, shot in enumerate(footage, 1):
        log(f"measuring shot {shot.index + 1} ({n}/{len(footage)})")
        measured[shot.index] = _measure(job, shot, not args.no_shake and shot.index in chosen)

    order = [s.index for s in footage]
    exp_targets = dict(zip(order, outliers([measured[i]["exposure"] for i in order], EXPOSURE_STEP)))
    casts = [measured[i]["cast"][1] if measured[i]["cast"] else None for i in order]
    cast_targets = dict(zip(order, outliers(casts, CAST_STEP)))

    data = json.loads(path.read_text())
    changes = 0
    print(f"{'shot':>4}  {'clip':<16} {'shake':>6} {'exposure':>8} {'cast a/b':>11}  suggestion")
    for shot in footage:
        i, m = shot.index, measured[shot.index]
        if i not in chosen:
            continue
        cast = m["cast"]
        notes, new = [], {}
        if m.get("shake") is not None and m["shake"] >= SHAKE_LIMIT and not shot.spec.get("stabilize"):
            notes.append(f"stabilize (shake {m['shake']:.2f}%)")
            new["stabilize"] = True
        te, tb = exp_targets.get(i), cast_targets.get(i)
        if te is not None or tb is not None:
            own = (data["shots"][i].get("grade") or {})
            grade, after_e, after_c, limits = _suggest_grade(job, shot, own, m, te, tb)
            parts = []
            if te is not None:
                parts.append(f"exposure {m['exposure']:+.2f} -> {after_e:+.2f} (neighbours {te:+.2f})")
            if tb is not None and "warmth" in grade and after_c:
                parts.append(f"b* {cast[1]:+.1f} -> {after_c[1]:+.1f} (neighbours {tb:+.1f})")
            if parts:
                notes.append("grade " + json.dumps({k: v for k, v in grade.items() if own.get(k) != v}) + ": "
                             + "; ".join(parts + limits))
                new["grade"] = grade
        shake = f"{m['shake']:.2f}%" if m.get("shake") is not None else "-"
        print(f"{i + 1:>4}  {shot.info['name'][:16]:<16} {shake:>6} {m['exposure']:>+8.2f} "
              f"{(f'{cast[0]:+.1f}/{cast[1]:+.1f}' if cast else '-'):>11}  {' | '.join(notes) or 'ok'}")
        if new:
            data["shots"][i].update(new)
            changes += 1
    print(f"{changes} shot(s) with suggestions" + ("" if changes else ": every shot fits its neighbours"))
    if args.apply and changes:
        try:
            _write(path, data)
        except edits.StoryboardEditError as error:
            raise SystemExit(f"match: {error}") from None
        print(f"saved {path}")
    elif changes:
        print("nothing saved (run with --apply after the creator agrees)")
