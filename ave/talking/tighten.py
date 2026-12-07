"""Tighten talking shots: keep the speech, drop the long pauses and the takes the speaker restarted.

Silences come from the scan's speech intervals (Silero VAD: precise to ~30 ms). Whisper's word timings are
too coarse to cut on (they snap to about a second), so words are only used to spot a restarted take: a phrase
that starts with the same three words as the next one is the one the speaker abandoned. Each kept stretch
becomes its own shot with the original's settings; consecutive pieces alternate a slight punch-in so the jump
cuts read as deliberate. Pure: commands/tighten.py reads and writes the storyboard.
"""
import copy
import re

PAD_BEFORE = 0.12         # seconds of room kept before a word starts
PAD_AFTER = 0.20          # and after it ends
MIN_SILENCE = 0.6         # pauses at least this long are cut (shorter ones are breathing, kept)
MIN_PIECE = 0.5           # a kept stretch shorter than this joins its neighbour instead
RESTART_WORDS = 3
PHRASE_GAP = 0.5          # a pause this long between words ends a phrase


def keep_ranges(start, end, speech, min_silence=MIN_SILENCE):
    """Stretches of [start, end] to keep: the speech, padded, with pauses >= min_silence removed.
    Returns [(from, to)] in source seconds; [(start, end)] when there's no speech data to go on."""
    spans = []
    for a, b in sorted(speech):
        a, b = max(start, a - PAD_BEFORE), min(end, b + PAD_AFTER)
        if b <= a:
            continue
        if spans and a - spans[-1][1] < min_silence:
            spans[-1] = (spans[-1][0], max(spans[-1][1], b))
        else:
            spans.append((a, b))
    if not spans:
        return [(start, end)]
    merged = []
    for a, b in spans:
        if merged and (b - a < MIN_PIECE or merged[-1][1] - merged[-1][0] < MIN_PIECE):
            merged[-1] = (merged[-1][0], b)
        else:
            merged.append((a, b))
    return [(round(a, 2), round(b, 2)) for a, b in merged]


def _norm(word):
    return re.sub(r"[^\w]", "", word.lower())


def restarted_takes(words, start, end):
    """[(from, to)] source ranges of phrases the speaker abandoned and said again."""
    inside = [w for w in words if w["s"] >= start and w["e"] <= end and _norm(w["w"])]
    phrases, current = [], []
    for w in inside:
        if current and w["s"] - current[-1]["e"] >= PHRASE_GAP:
            phrases.append(current)
            current = []
        current.append(w)
    if current:
        phrases.append(current)
    dropped = []
    for this, following in zip(phrases, phrases[1:]):
        head = [_norm(w["w"]) for w in this[:RESTART_WORDS]]
        if len(head) == RESTART_WORDS and head == [_norm(w["w"]) for w in following[:RESTART_WORDS]]:
            dropped.append((round(this[0]["s"], 2), round(this[-1]["e"], 2)))
    return dropped


def subtract(ranges, removed):
    """ranges minus removed, both [(from, to)]."""
    result = []
    for a, b in ranges:
        pieces = [(a, b)]
        for ra, rb in removed:
            pieces = [p for x, y in pieces for p in ((x, min(y, ra)), (max(x, rb), y)) if p[1] - p[0] > 0.05]
        result.extend(pieces)
    return [(round(a, 2), round(b, 2)) for a, b in result]


def tighten_shot(shot, speech, words=None, min_silence=MIN_SILENCE, punch_in=1.08):
    """The shot split into the pieces to keep. Returns (shots, kept seconds, original seconds)."""
    start = float(shot.get("in", 0))
    end = start + float(shot["dur"])
    ranges = keep_ranges(start, end, speech, min_silence)
    if words:
        ranges = subtract(ranges, restarted_takes(words, start, end))
    ranges = [r for r in ranges if r[1] - r[0] >= 0.2] or [(start, end)]
    pieces = []
    for k, (a, b) in enumerate(ranges):
        piece = copy.deepcopy(shot)
        piece["in"], piece["dur"] = a, round(b - a, 2)
        if k > 0:
            piece.pop("text", None)                 # titles stay with the first piece
            piece.pop("fade_in", None)
        if k < len(ranges) - 1:
            piece.pop("fade_out", None)
        if punch_in and punch_in > 1 and not shot.get("keyframes") and k % 2 == 1:
            piece["zoom"] = round(float(shot.get("zoom", 1.0)) * punch_in, 3)
        pieces.append(piece)
    if pieces and pieces[0].get("text"):
        first_len = pieces[0]["dur"] / float(shot.get("speed", 1) or 1)
        for item in pieces[0]["text"]:
            if isinstance(item, dict) and "end" in item and float(item["end"]) > first_len:
                item["end"] = round(first_len, 2)
    kept = sum(b - a for a, b in ranges)
    return pieces, round(kept, 2), round(end - start, 2)


def tighten_storyboard(storyboard, indices, speech_by_clip, words_by_clip=None, min_silence=MIN_SILENCE, punch_in=1.08):
    """Tightens the shots at 0-based `indices`. Returns (new storyboard, report rows). Chapters stay on their shots."""
    result = copy.deepcopy(storyboard)
    new_shots, new_index, report = [], {}, []
    for i, shot in enumerate(result.get("shots", [])):
        new_index[i] = len(new_shots)
        clip = shot.get("clip")
        if i not in indices or not clip or not isinstance(shot.get("dur"), (int, float)):
            new_shots.append(shot)
            continue
        speech = speech_by_clip.get(clip)
        if speech is None:
            report.append({"shot": i + 1, "clip": clip, "skipped": "no speech data (scan the footage first)"})
            new_shots.append(shot)
            continue
        pieces, kept, original = tighten_shot(shot, speech, (words_by_clip or {}).get(clip), min_silence, punch_in)
        report.append({"shot": i + 1, "clip": clip, "pieces": len(pieces), "kept": kept, "original": original})
        new_shots.extend(pieces)
    result["shots"] = new_shots
    for chapter in result.get("chapters") or []:
        if isinstance(chapter, dict) and isinstance(chapter.get("shot"), int) and chapter["shot"] in new_index:
            chapter["shot"] = new_index[chapter["shot"]]
    return result, report
