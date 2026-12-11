"""Eval cases: the creator's approved videos, frozen, so changes to the toolkit, the agent's instructions or the
model can be checked against work the creator already signed off.

Two layers, because they cost very different amounts:
- **Toolkit check** (`snapshot` / `compare`): from a frozen storyboard and style, what the toolkit decides on its
  own: shot timing, chapters, text wrapping and the render-check findings. Free and deterministic: run it on
  every change. A difference is a change in behaviour to confirm, not automatically a bug.
- **Agent score** (`score`): a storyboard the agent produced from the case's brief, measured against the one the
  creator approved: structure, render-check fixes, a hook in the first 1.5 s, length, the same strong clips,
  and no cut in the middle of someone speaking. Re-running the agent costs plan usage, so this runs before
  merging a change to prompts, docs/agent or the model, not on every commit.

Cases live in the media workspace (evals/<case>/case.json), never in the repo: they hold the creator's own
storyboards, briefs and playbook. This module is pure; commands/eval_cases.py reads and writes the files.
"""
from ave import storyboard_edits as edits
from ave.analysis.render_checks import text_box, text_findings
from ave.render.chapters import build_chapters

HOOK_SECONDS = 1.5
LENGTH_TOLERANCE = 0.2       # within 20% of the approved length
MIN_CLIP_OVERLAP = 0.5       # at least half of the approved clips reused
SPEECH_MARGIN = 0.15         # seconds: a cut this close to a word's edge counts as inside it
KEEPS_SPEECH = {"original", "mix"}
BACKGROUND_DB = -10          # a shot turned down this far is background sound, not someone to listen to


def _starts(storyboard):
    rows, total = edits.shot_rows(storyboard)
    starts, cursor = [], 0.0
    for shot in storyboard.get("shots", []):
        starts.append(round(cursor, 3))
        dur, speed = shot.get("dur"), shot.get("speed", 1) or 1
        cursor += (dur / speed) if isinstance(dur, (int, float)) else 0.0
    return starts, (round(total, 3) if total is not None else round(cursor, 3))


def snapshot(storyboard, style):
    """What the toolkit decides from this storyboard and style, without footage or a render."""
    starts, total = _starts(storyboard)
    fmt = storyboard.get("format", "vertical")
    texts = []
    for number, shot in enumerate(storyboard.get("shots", []), start=1):
        for item in shot.get("text") or []:
            if isinstance(item, dict) and item.get("text"):
                _, role, _, lines = text_box(item, style, fmt)
                texts.append({"shot": number, "role": role, "lines": lines})
    return {
        "problems": edits.check(storyboard),
        "shot_starts": starts,
        "total_seconds": total,
        "chapters": build_chapters(storyboard, starts, total),
        "text_lines": texts,
        "findings": [{k: f[k] for k in ("level", "where", "problem")} for f in text_findings(storyboard, style)],
    }


def compare(expected, actual):
    """Human-readable differences between two snapshots (empty when they match)."""
    diffs = []
    for key in ("problems", "total_seconds", "shot_starts", "chapters", "text_lines", "findings"):
        if expected.get(key) != actual.get(key):
            diffs.append(f"{key}: was {_short(expected.get(key))}, now {_short(actual.get(key))}")
    return diffs


def _short(value, limit=240):
    text = repr(value)
    return text if len(text) <= limit else text[:limit] + "…"


def _clips(storyboard):
    return [s["clip"] for s in storyboard.get("shots", []) if isinstance(s, dict) and s.get("clip")]


def _hook_start(storyboard):
    """When the first title appears on the output timeline, or None."""
    starts, _ = _starts(storyboard)
    for start, shot in zip(starts, storyboard.get("shots", [])):
        for item in shot.get("text") or []:
            if isinstance(item, dict) and item.get("style", "title") == "title" and item.get("text"):
                return start + float(item.get("start", 0))
    return None


def is_talking_shot(shot, audio_mode):
    """Whether the storyboard keeps this shot's speech as something to listen to (not background):
    "music": false / "pauses" / "duck" mark talking shots; in "original" mode every shot not turned down is."""
    if shot.get("mute") or audio_mode not in KEEPS_SPEECH:
        return False
    if shot.get("music") is False or shot.get("music") in ("pauses", "duck"):
        return True
    quiet = isinstance(shot.get("audio_db"), (int, float)) and shot["audio_db"] <= BACKGROUND_DB
    return audio_mode == "original" and not quiet


def cuts_inside_speech(storyboard, speech_by_clip):
    """Edges of talking shots that cut into someone speaking.

    Only shots the storyboard treats as talking are judged (is_talking_shot): a music-led short with faint crowd
    noise isn't cutting anyone off. speech_by_clip: {clip name: [[start, end], ...]} from the footage scan.
    Returns [(shot number, edge, at)]."""
    mode = (storyboard.get("audio") or {}).get("mode", "original")
    found = []
    for number, shot in enumerate(storyboard.get("shots", []), start=1):
        clip, dur = shot.get("clip"), shot.get("dur")
        if not clip or not isinstance(dur, (int, float)) or not is_talking_shot(shot, mode):
            continue
        start = float(shot.get("in", 0))
        for edge, at in (("in", start), ("out", start + dur)):
            for a, b in speech_by_clip.get(clip, []):
                if a + SPEECH_MARGIN < at < b - SPEECH_MARGIN:
                    found.append((number, edge, round(at, 2)))
                    break
    return found


def score(candidate, approved, style, speech_by_clip=None):
    """How a storyboard the agent produced compares with the approved one. Each criterion: passed + detail."""
    checks = {}
    problems = edits.check(candidate)
    checks["structure"] = {"passed": not problems, "detail": problems or "valid storyboard"}
    if problems:
        return {"passed": False, "checks": checks}

    fixes = [f for f in text_findings(candidate, style) if f["level"] == "fix"]
    checks["render_check"] = {"passed": not fixes, "detail": [f"{f['where']}: {f['problem']}" for f in fixes] or "no text to fix"}

    hook = _hook_start(candidate)
    checks["hook"] = {"passed": hook is not None and hook < HOOK_SECONDS,
                      "detail": f"first title at {hook:.1f}s" if hook is not None else "no title"}

    _, length = _starts(candidate)
    _, target = _starts(approved)
    ratio = length / target if target else 0
    checks["length"] = {"passed": abs(ratio - 1) <= LENGTH_TOLERANCE,
                        "detail": f"{length:.1f}s against {target:.1f}s approved ({ratio:.0%})"}

    wanted, used = set(_clips(approved)), set(_clips(candidate))
    overlap = len(wanted & used) / len(wanted) if wanted else 1.0
    checks["same_strong_clips"] = {"passed": overlap >= MIN_CLIP_OVERLAP,
                                   "detail": f"{len(wanted & used)} of {len(wanted)} approved clips used ({overlap:.0%})"}

    if speech_by_clip is not None:
        cuts = cuts_inside_speech(candidate, speech_by_clip)
        checks["no_mid_sentence_cuts"] = {"passed": not cuts,
                                          "detail": [f"shot {n} {edge} at {at}s" for n, edge, at in cuts] or "every cut at a pause"}
    return {"passed": all(c["passed"] for c in checks.values()), "checks": checks}


def score_against_baseline(candidate, approved, style, speech_by_clip=None):
    """score(), plus the approved storyboard's own result per criterion. A regression is a criterion the approved
    video passes and the candidate fails: what should block a change to prompts or the model. A criterion the
    approved video also fails is reported, not counted (the agent should still fix it)."""
    result = score(candidate, approved, style, speech_by_clip)
    baseline = score(approved, approved, style, speech_by_clip)["checks"]
    for name, check in result["checks"].items():
        base = baseline.get(name)
        check["baseline_passed"] = base["passed"] if base else None
        check["regression"] = not check["passed"] and bool(base and base["passed"])
    result["regressions"] = [n for n, c in result["checks"].items() if c["regression"]]
    return result
