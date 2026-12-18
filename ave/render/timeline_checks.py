"""Problems only the real timeline shows: a shot asking for more seconds than its clip has left, and camera
moves that end after the shot as the renderer actually cuts it.

`storyboard_edits.check` judges the storyboard alone (frame-exact, but it can't know a clip's length).
The renderer shortens a shot to what its clip holds after "in" (render/timeline.py), so a keyframe timed to
the written "dur" can land past the real end and stop the render. These findings come from build_timeline
itself, in whole frames, so they agree with the renderer by construction. Each carries the one
`ave storyboard` change that fixes it, and applying it leaves nothing to find.
"""
import json

from ave.render.storyboard_job import load_render_job
from ave.render.timeline import build_timeline
from ave.storyboard_edits import fit_keyframes, floor_seconds


def _not_checked(error):
    return [{"level": "warn", "where": "timeline", "problem": f"timing not checked: {error}",
             "suggestion": "fix what's named, then check again", "command": None}]


def storyboard_timeline_findings(path):
    """timeline_findings for a storyboard file; a storyboard the renderer can't load (an unknown format, say)
    is one warning too, so the rest of `ave storyboard check` still runs."""
    try:
        job = load_render_job(path)
    except (SystemExit, Exception) as error:  # the toolkit reports bad input with SystemExit
        return _not_checked(error)
    return timeline_findings(job)


def timeline_findings(job):
    """Findings ({level, where, problem, suggestion, command}) for the storyboard's shots against their clips.

    If the timeline can't be built (a clip that can't be found or read, a map not drawn yet), that is one
    warning saying timing wasn't checked, so the rest of a storyboard check still runs.
    """
    try:
        shots, _ = build_timeline(job, timing_only=True)
    except (SystemExit, Exception) as error:  # the toolkit reports a missing clip with SystemExit
        return _not_checked(error)
    findings = []
    for shot in shots:
        if shot.info.get("route"):
            continue
        number, spec = shot.index + 1, shot.spec
        asked = spec.get("dur")
        # in frames, exactly as build_timeline cuts the shot, so speed can't skew the tolerance
        if isinstance(asked, (int, float)) and max(1, round(asked / shot.speed * job.fps)) > shot.frames:
            fits = floor_seconds(shot.frames / job.fps * shot.speed)
            findings.append({
                "level": "warn", "where": f"shot {number}",
                "problem": f"asks for {asked:g}s but {spec.get('clip')} has only {shot.info['duration'] - shot.source_in:.2f}s "
                           f"after in={shot.source_in:g}; the render plays {shot.length:.2f}s",
                "suggestion": "set dur to what the clip holds (and time keyframes and text inside it)",
                "command": f"bin/ave storyboard <p> set {number} dur={fits}"})
        keyframes = spec.get("keyframes")
        if not isinstance(keyframes, list):
            continue
        late = [i for i, k in enumerate(keyframes, start=1)
                if isinstance(k, dict) and isinstance(k.get("t"), (int, float)) and k["t"] > shot.length + 1e-6]
        if late:
            fitted = fit_keyframes(keyframes, shot.length)
            findings.append({
                "level": "fix", "where": f"shot {number}",
                "problem": f"keyframe{'s' if len(late) > 1 else ''} {', '.join(map(str, late))} after the shot ends "
                           f"({shot.length:.4f}s as rendered); the render will stop on it",
                "suggestion": "end the camera move on the shot's last moment",
                "command": f"bin/ave storyboard <p> set {number} 'keyframes={json.dumps(fitted, separators=(',', ':'))}'"})
    return findings
