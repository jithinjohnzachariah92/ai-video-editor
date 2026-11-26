"""Rank candidate shorts from a long route video.

Two lengths (the creator's default mix):
- "reel":  ~30 s, one leg (or two short ones): a hook, the map, the best scenes at that stop.
- "story": 45-60 s, two to four consecutive legs: a hook, an overview of those legs, each leg in turn.

Candidates are scored by how much usable footage they have; a greedy pick keeps the chosen shorts on
different parts of the route so together they tell the whole walk. Purely derived from the
storyboard, so it is fast, deterministic and testable; the agent explains and adjusts the picks.
"""
from dataclasses import asdict, dataclass

from ave.shorts.route_segments import route_segments

KINDS = {"reel": (25.0, 35.0), "story": (45.0, 60.0)}
MIN_SCENES = 2
MODE_WORDS = {"walk": "walk", "boat": "river boat", "transit": "Tube / bus"}


@dataclass
class Proposal:
    id: str
    kind: str                   # reel | story
    legs: list                  # storyboard leg indexes, consecutive
    title: str
    hook: str
    target_seconds: float
    footage_seconds: float
    scenes: int
    reason: str
    score: float

    def to_dict(self):
        return asdict(self)


def _slug(text):
    return "".join(c if c.isalnum() else "_" for c in text.lower()).strip("_")[:24].strip("_")


def _candidate(kind, group, origin_name):
    scenes = sum(len(s.scenes) for s in group)
    footage = sum(s.footage_seconds for s in group)
    low, high = KINDS[kind]
    target = min(high, max(low, footage * 0.8 + 4.5 * len(group) + 2.5))
    modes = sorted({MODE_WORDS.get(s.mode, s.mode) for s in group})
    stops = " → ".join([origin_name] + [s.title for s in group])
    if kind == "reel":
        title = f"{origin_name} → {group[-1].title}"
        hook = title
    else:
        title = f"{origin_name} to {group[-1].title}: {len(group)} stops"
        hook = f"{len(group)} stops · {origin_name} → {group[-1].title}"
    reason = (f"{scenes} scenes ({footage:.0f} s of footage) across {stops}; {' + '.join(modes)}; "
              f"fits a {round(target)} s {kind}")
    # footage depth, a little credit for variety of stops, penalty when footage can't fill the target
    score = min(footage, target) + 2.0 * scenes + (3.0 * len(group) if kind == "story" else 0.0)
    if footage < target * 0.5:
        score -= 15.0
    return Proposal(f"{kind}_{_slug(group[-1].destination)}", kind, [s.leg_index for s in group], title, hook,
                    round(target, 1), round(footage, 1), scenes, reason, round(score, 1))


def propose_shorts(storyboard, count=5):
    """Up to `count` proposals on non-overlapping legs, alternating story/reel, best first."""
    _, segments = route_segments(storyboard)
    usable = [s for s in segments if len(s.scenes) >= MIN_SCENES]
    places = storyboard.get("places") or {}
    name = lambda key: (places.get(key) or {}).get("name", key)
    candidates = []
    for i, segment in enumerate(segments):
        if segment in usable:
            candidates.append(_candidate("reel", [segment], name(segment.origin)))
        for size in (2, 3, 4):
            group = segments[i:i + size]
            if len(group) == size and sum(1 for s in group if s in usable) >= 2 and \
                    all(a.leg_index + 1 == b.leg_index for a, b in zip(group, group[1:])):
                candidates.append(_candidate("story", group, name(segment.origin)))
    by_kind = {kind: sorted((c for c in candidates if c.kind == kind), key=lambda c: -c.score) for kind in KINDS}
    chosen, used = [], set()
    order = ["story", "reel"]
    while len(chosen) < count and any(by_kind.values()):
        progressed = False
        for kind in order:
            pool = by_kind[kind]
            while pool and used.intersection(pool[0].legs):
                pool.pop(0)
            if pool and len(chosen) < count:
                pick = pool.pop(0)
                chosen.append(pick)
                used.update(pick.legs)
                progressed = True
        if not progressed:
            break
    return chosen
