"""YouTube chapters for a long video, from the storyboard's "chapters" or, if it has none, its route.

    "chapters": [{"shot": 0, "title": "Intro"}, {"shot": 8, "title": "Westminster"}, ...]

`shot` is the 0-based index of the shot the chapter starts on. Without "chapters", every route shot
that arrives somewhere ({"route": {"to": "borough"}}) starts a chapter named after that place, and
anything before the first one becomes "Intro".

YouTube only shows chapters when the first starts at 0:00, there are at least 3, and each lasts at
least 10 s, so chapters that are too short are merged into the one before (the first is never
dropped) and fewer than 3 means no chapters at all.
"""
MIN_CHAPTER_SECONDS = 10.0
MIN_CHAPTERS = 3


def _route_marks(storyboard):
    places = storyboard.get("places") or {}
    marks = []
    for index, shot in enumerate(storyboard.get("shots", [])):
        route = shot.get("route") or {}
        if route.get("to") and not route.get("overview"):
            marks.append((index, (places.get(route["to"]) or {}).get("name", route["to"])))
    return marks


def _marks(storyboard):
    explicit = storyboard.get("chapters")
    if explicit:
        return [(int(c["shot"]), str(c["title"])) for c in explicit]
    return _route_marks(storyboard)


def build_chapters(storyboard, shot_starts, total_seconds):
    """[{"start": seconds, "title": str}] meeting YouTube's rules, or [] when there aren't enough.
    `shot_starts[i]` is shot i's start on the output timeline."""
    entries = sorted((shot_starts[i], title) for i, title in _marks(storyboard) if 0 <= i < len(shot_starts))
    if not entries:
        return []
    if entries[0][0] > 0:
        entries.insert(0, (0.0, "Intro"))
    entries[0] = (0.0, entries[0][1])
    changed = True
    while changed and len(entries) > 1:
        changed = False
        ends = [e[0] for e in entries[1:]] + [total_seconds]
        for i, ((start, _), end) in enumerate(zip(entries, ends)):
            if end - start < MIN_CHAPTER_SECONDS:
                del entries[max(i, 1)]      # merge into the previous chapter; keep the first one
                changed = True
                break
    if len(entries) < MIN_CHAPTERS:
        return []
    return [{"start": round(start, 2), "title": title} for start, title in entries]


def timestamp(seconds):
    """YouTube description timestamp: 0:00, 4:05, 1:02:03."""
    whole = int(seconds)
    h, rest = divmod(whole, 3600)
    m, s = divmod(rest, 60)
    return f"{h}:{m:02d}:{s:02d}" if h else f"{m}:{s:02d}"


def chapters_text(chapters):
    """Lines ready to paste into a YouTube description."""
    return "\n".join(f"{timestamp(c['start'])} {c['title']}" for c in chapters) + ("\n" if chapters else "")
