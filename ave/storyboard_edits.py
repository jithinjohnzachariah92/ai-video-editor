"""Small, checked edits to a storyboard, so nobody (agent or person) rewrites storyboard.json by hand.

Pure functions on the storyboard dict: choose shots ("3", "2-5", "1,4,9-11", "all", "last"), set or unset
fields by dotted path ("grade.saturation", "text.0.y"), remove, move and insert shots, check what every
render stage relies on, and summarise shots as compact rows. `ave storyboard` (commands/storyboard.py)
reads and writes the file; this module never touches disk.

Shot numbers are 1-based everywhere a person or the agent sees them, as in the storyboard tables.
"""
import copy
import json
import math


class StoryboardEditError(ValueError):
    """An edit that can't be applied as asked; the message says what to change."""


def shot_indices(selection, count):
    """1-based selection -> sorted 0-based indices. Accepts "3", "2-5", "1,4,9-11", "all", "last"."""
    if count == 0:
        raise StoryboardEditError("the storyboard has no shots")
    chosen = set()
    for part in str(selection).replace(" ", "").split(","):
        if not part:
            continue
        if part == "all":
            chosen.update(range(count))
            continue
        bounds = [str(count) if b == "last" else b for b in part.split("-", 1)]
        try:
            first, last = (int(bounds[0]), int(bounds[-1]))
        except ValueError:
            raise StoryboardEditError(f"shot selection '{part}' isn't a number, a range like 2-5, 'all' or 'last'") from None
        if first > last:
            first, last = last, first
        if first < 1 or last > count:
            raise StoryboardEditError(f"shot {first if first < 1 else last} doesn't exist (the storyboard has shots 1-{count})")
        chosen.update(range(first - 1, last))
    if not chosen:
        raise StoryboardEditError("no shots selected")
    return sorted(chosen)


def parse_value(text):
    """JSON when it parses (numbers, true/false/null, quoted strings, lists, objects), else the plain text."""
    try:
        return json.loads(text)
    except ValueError:
        return text


def parse_assignment(text):
    """'grade.saturation=1.15' -> (['grade', 'saturation'], 1.15)."""
    key, sep, value = text.partition("=")
    if not sep or not key.strip():
        raise StoryboardEditError(f"'{text}' should look like field=value, e.g. dur=2.5 or grade.saturation=1.1")
    return _path(key), parse_value(value)


def _path(key):
    parts = [p for p in key.strip().split(".") if p]
    if not parts:
        raise StoryboardEditError(f"'{key}' isn't a field name")
    return parts


def _step(node, part, create):
    if isinstance(node, list):
        try:
            index = int(part)
        except ValueError:
            raise StoryboardEditError(f"'{part}' should be a list position (0, 1, ...)") from None
        if not -len(node) <= index < len(node):
            raise StoryboardEditError(f"position {index} doesn't exist (the list has {len(node)} items)")
        return index
    if not isinstance(node, dict):
        raise StoryboardEditError(f"can't go into '{part}': the value there isn't an object or a list")
    if part not in node and create:
        node[part] = {}
    return part


def set_path(target, path, value):
    node = target
    for part in path[:-1]:
        key = _step(node, part, create=True)
        if not isinstance(node[key], (dict, list)):
            node[key] = {}
        node = node[key]
    node[_step(node, path[-1], create=False) if isinstance(node, list) else path[-1]] = value


def unset_path(target, path):
    """Removes the field; True if it was there."""
    node = target
    for part in path[:-1]:
        if isinstance(node, dict) and part not in node:
            return False
        node = node[_step(node, part, create=False)]
    last = path[-1]
    if isinstance(node, list):
        del node[_step(node, last, create=False)]
        return True
    if isinstance(node, dict) and last in node:
        del node[last]
        return True
    return False


def _shots(storyboard):
    shots = storyboard.get("shots")
    if not isinstance(shots, list):
        raise StoryboardEditError("the storyboard has no \"shots\" list")
    return shots


def set_fields(storyboard, selection, assignments):
    """Sets each field on each selected shot (selection None = the storyboard's own fields). Returns a new dict."""
    result = copy.deepcopy(storyboard)
    targets = [result] if selection is None else [_shots(result)[i] for i in shot_indices(selection, len(_shots(result)))]
    for target in targets:
        for path, value in assignments:
            set_path(target, path, value)
    return result


def unset_fields(storyboard, selection, keys):
    result = copy.deepcopy(storyboard)
    targets = [result] if selection is None else [_shots(result)[i] for i in shot_indices(selection, len(_shots(result)))]
    for target in targets:
        for key in keys:
            unset_path(target, _path(key))
    return result


def remove_shots(storyboard, selection):
    result = copy.deepcopy(storyboard)
    shots = _shots(result)
    drop = set(shot_indices(selection, len(shots)))
    result["shots"] = [shot for i, shot in enumerate(shots) if i not in drop]
    return _shift_chapters(result, lambda i: None if i in drop else i - sum(1 for d in drop if d < i))


def move_shot(storyboard, from_number, to_number):
    """Moves shot <from_number> so it becomes shot <to_number> (both 1-based)."""
    result = copy.deepcopy(storyboard)
    shots = _shots(result)
    [source] = shot_indices(from_number, len(shots))
    [dest] = shot_indices(to_number, len(shots))
    shot = shots.pop(source)
    shots.insert(dest, shot)
    order = list(range(len(shots) + 0))
    moved = order.pop(source)
    order.insert(dest, moved)
    new_index = {old: new for new, old in enumerate(order)}
    return _shift_chapters(result, lambda i: new_index.get(i, i))


def insert_shot(storyboard, position, shot):
    """Inserts a shot so it becomes shot <position> (1-based; count+1 appends)."""
    if not isinstance(shot, dict):
        raise StoryboardEditError("a shot must be a JSON object, e.g. {\"clip\": \"IMG_1.mov\", \"in\": 2, \"dur\": 3}")
    result = copy.deepcopy(storyboard)
    shots = _shots(result)
    at = int(position) - 1
    if not 0 <= at <= len(shots):
        raise StoryboardEditError(f"position {position} is outside 1-{len(shots) + 1}")
    shots.insert(at, shot)
    return _shift_chapters(result, lambda i: i + 1 if i >= at else i)


def _shift_chapters(storyboard, remap):
    """Chapters point at shots by 0-based index; keep them on the same shots after a reorder."""
    chapters = storyboard.get("chapters")
    if isinstance(chapters, list):
        kept = []
        for chapter in chapters:
            if isinstance(chapter, dict) and isinstance(chapter.get("shot"), int):
                new = remap(chapter["shot"])
                if new is None:
                    continue
                chapter = {**chapter, "shot": new}
            kept.append(chapter)
        storyboard["chapters"] = kept
    return storyboard


def _number(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool)


DEFAULT_FPS = 30


def on_screen_length(shot, fps=DEFAULT_FPS):
    """Seconds a shot plays on screen, in whole frames exactly as the timeline cuts it (render/timeline.py),
    or None when it has no "dur" and plays to the end of its clip."""
    dur, speed = shot.get("dur"), shot.get("speed", 1)
    if not (_number(dur) and _number(speed) and dur > 0 and speed > 0):
        return None
    return max(1, round(float(dur) / float(speed) * fps)) / fps


def floor_seconds(seconds):
    """Seconds rounded down to 4 decimals, the precision storyboards are written in, so a time written to the
    storyboard never lands past the frame it was cut at. Shared with render/timeline_checks.py."""
    return math.floor(seconds * 10_000) / 10_000


def fit_keyframes(keyframes, length, ratio=1.0):
    """A keyframe list the renderer accepts for a shot of this on-screen length: times scaled by `ratio`, capped
    at the shot's last moment (rounded down), and kept strictly increasing; two that land on the same time keep
    the later one's values. Items without a time are kept as they are. The one rule for every fix-up of
    keyframe times (retime_shot, render/timeline_checks.py)."""
    cap, kept = floor_seconds(length), []
    for key in copy.deepcopy(keyframes):
        if isinstance(key, dict) and _number(key.get("t")):
            key["t"] = min(floor_seconds(key["t"] * ratio), cap)
            if kept and isinstance(kept[-1], dict) and _number(kept[-1].get("t")) and key["t"] <= kept[-1]["t"]:
                key["t"] = kept[-1]["t"]
                kept[-1] = key
                continue
        kept.append(key)
    return kept


def retime_shot(shot, old_length, new_length):
    """A copy of the shot with its keyframe times and text start/end scaled to a new on-screen length.

    Anything that changes a shot's length (beat snapping, trimming to frames) calls this, so a camera move
    or a title that ended with the shot still ends with it. Keyframes go through fit_keyframes, so the result
    is always one the renderer accepts; text times are capped at the new length, rounded down.
    """
    if not (old_length and new_length) or abs(old_length - new_length) < 1e-9:
        return copy.deepcopy(shot)
    ratio, cap = new_length / old_length, floor_seconds(new_length)
    fitted = copy.deepcopy(shot)
    if isinstance(fitted.get("keyframes"), list):
        fitted["keyframes"] = fit_keyframes(fitted["keyframes"], new_length, ratio)
    for item in fitted.get("text") or []:
        for field in ("start", "end"):
            if isinstance(item, dict) and _number(item.get(field)):
                item[field] = min(floor_seconds(item[field] * ratio), cap)
    return fitted


def check(storyboard):
    """Problems a render would trip on, as messages naming the shot (1-based). Empty list = fine."""
    problems = []
    shots = storyboard.get("shots")
    if not isinstance(shots, list) or not shots:
        return ["the storyboard needs a non-empty \"shots\" list"]
    fps = int(storyboard["fps"]) if _number(storyboard.get("fps")) else DEFAULT_FPS  # as render/storyboard_job.py reads it
    for number, shot in enumerate(shots, start=1):
        if not isinstance(shot, dict):
            problems.append(f"shot {number} isn't an object")
            continue
        if not shot.get("clip") and not shot.get("route"):
            problems.append(f"shot {number} needs a \"clip\" or a \"route\"")
        if shot.get("route") and not _number(shot.get("dur")):
            problems.append(f"shot {number} is a route map and needs \"dur\" (seconds)")
        for key, low, inclusive in (("in", 0, True), ("dur", 0, False), ("speed", 0, False), ("zoom", 0, False)):
            if key in shot:
                value = shot[key]
                if not _number(value) or (value < low if inclusive else value <= low):
                    problems.append(f"shot {number}: \"{key}\" must be a number {'>=' if inclusive else '>'} {low} (got {value!r})")
        for key in ("j_cut", "l_cut"):
            if key in shot and (not _number(shot[key]) or not 0 <= shot[key] <= 2):
                problems.append(f"shot {number}: \"{key}\" must be seconds between 0 and 2 (got {shot[key]!r})")
        if "music" in shot and shot["music"] not in (True, False, "pauses", "duck"):
            problems.append(f"shot {number}: \"music\" must be true, false, \"pauses\" or \"duck\" (got {shot['music']!r})")
        if "crop_x" in shot and (not _number(shot["crop_x"]) or not 0 <= shot["crop_x"] <= 1):
            problems.append(f"shot {number}: \"crop_x\" must be between 0 and 1 (got {shot['crop_x']!r})")
        text = shot.get("text", [])
        if not isinstance(text, list) or any(not isinstance(t, dict) or not isinstance(t.get("text"), str) for t in text):
            problems.append(f"shot {number}: \"text\" must be a list of {{\"text\": ...}} items")
        length = on_screen_length(shot, fps)
        keyframes = shot.get("keyframes")
        if length is not None and isinstance(keyframes, list):
            for i, key in enumerate(keyframes, start=1):
                if isinstance(key, dict) and _number(key.get("t")) and key["t"] > length + 1e-6:
                    problems.append(f"shot {number}: keyframe {i} at t={key['t']:g}s is after the shot ends "
                                    f"({length:.2f}s); move it, or make the shot longer")
    for chapter in storyboard.get("chapters") or []:
        if isinstance(chapter, dict) and isinstance(chapter.get("shot"), int) and not 0 <= chapter["shot"] < len(shots):
            problems.append(f"chapter \"{chapter.get('title', '?')}\" points at shot index {chapter['shot']}, which doesn't exist")
    return problems


def _clock(seconds):
    return f"{int(seconds // 60)}:{seconds % 60:04.1f}"


def shot_rows(storyboard, selection=None):
    """Compact rows for a table: number, start on the timeline, source, in, length, text and flags.

    Start times assume each shot plays "dur" seconds at its speed; a shot without "dur" (plays to the end of
    its clip) makes later start times unknown, shown as "?".
    """
    shots = _shots(storyboard)
    chosen = set(shot_indices(selection, len(shots))) if selection else None
    rows, cursor = [], 0.0
    for i, shot in enumerate(shots):
        dur, speed = shot.get("dur"), shot.get("speed", 1) or 1
        length = dur / speed if _number(dur) and _number(speed) else None
        if chosen is None or i in chosen:
            route = shot.get("route") or {}
            source = (f"map: {'overview' if route.get('overview') else 'to ' + str(route.get('to', '?'))}"
                      if shot.get("route") else str(shot.get("clip", "?")))
            flags = [f for f, on in (("muted", shot.get("mute")), ("no-captions", shot.get("captions") is False),
                                     (f"music:{shot.get('music')}", "music" in shot), (f"x{speed}", speed != 1),
                                     (f"crop_x={shot.get('crop_x')}", "crop_x" in shot), (f"zoom={shot.get('zoom')}", "zoom" in shot),
                                     ("keyframes", "keyframes" in shot)) if on]
            rows.append({
                "shot": i + 1,
                "start": _clock(cursor) if cursor is not None else "?",
                "source": source,
                "in": shot.get("in", 0) if not shot.get("route") else "-",
                "length": round(length, 2) if length is not None else "to end",
                "text": " | ".join(t.get("text", "") for t in shot.get("text", []) if isinstance(t, dict)),
                "flags": " ".join(flags),
            })
        cursor = cursor + length if cursor is not None and length is not None else None
    return rows, cursor
