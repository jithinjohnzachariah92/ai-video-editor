"""Build a vertical short's storyboard from its parent route video and a proposal.

The short is its own project, linked to its long video in project.json (short_identity), re-cut from the original clips (not the rendered
long video) so maps are drawn for the vertical frame and text is laid out for it. Places and legs are
copied whole, so map shots still show "stop n of N" for the full route.

Layout: hook (best scene + title) -> [overview of the short's legs, stories only] ->
for each leg: its map shot, then a selection of its scenes. The last scene carries an end line.
"""
import copy

from ave.shorts.route_segments import route_segments

HOOK_SECONDS = 2.5
MAP_SECONDS = 4.0
OVERVIEW_SECONDS = 3.5
SCENE_MIN, SCENE_MAX = 1.5, 3.5
END_LINE = "Full route on my channel"
SCENE_KEYS = ("clip", "in", "dur", "speed", "stabilize", "grade")      # landscape framing/text stays behind


def _scene(shot, seconds):
    scene = {k: copy.deepcopy(v) for k, v in shot.items() if k in SCENE_KEYS}
    scene["dur"] = round(max(SCENE_MIN, min(float(shot.get("dur", seconds)), seconds)), 2)
    return scene


def _pick_evenly(items, n):
    if n >= len(items):
        return list(items)
    step = len(items) / n
    return [items[int(i * step + step / 2)] for i in range(n)]


def _scenes_for(scenes, budget):
    """Scenes in story order whose lengths add up to about `budget` seconds."""
    if not scenes or budget < SCENE_MIN:
        return []
    count = max(1, min(len(scenes), int(budget // 2.4)))
    picked = _pick_evenly(scenes, count)
    each = budget / len(picked)
    return [_scene(s, each) for s in picked]


def short_identity(parent_name, proposal):
    """What goes in the short's project.json (ave/project_meta.py): the link to its long video."""
    return {"parent": parent_name,
            "short": {"proposal": proposal["id"], "kind": proposal["kind"], "legs": proposal["legs"],
                      "title": proposal["title"]}}


def build_short_storyboard(parent, parent_name, proposal, name, style, map_area=None):
    """`proposal` is a dict as written by `ave propose-shorts`; `style` the short's style name."""
    _, segments = route_segments(parent)
    by_leg = {s.leg_index: s for s in segments}
    group = [by_leg[i] for i in proposal["legs"] if i in by_leg]
    if not group:
        raise SystemExit(f"proposal {proposal['id']}: none of its legs {proposal['legs']} are in {parent_name}")
    pool = {id(s): [sc for sc in s.scenes] for s in group}

    hook_source = max((sc for s in group for sc in s.scenes), key=lambda sc: float(sc.get("dur", 0)), default=None)
    shots = []
    if hook_source is not None:
        for s in group:
            pool[id(s)] = [sc for sc in pool[id(s)] if sc is not hook_source]
        title = group[-1].title if proposal["kind"] == "reel" else f"{len(group)} stops"
        hook = _scene(hook_source, HOOK_SECONDS)
        hook["text"] = [{"text": title, "style": "title", "start": 0, "end": HOOK_SECONDS},
                        {"text": proposal["hook"], "style": "subtitle", "start": 0.2, "end": HOOK_SECONDS}]
        shots.append(hook)

    used = HOOK_SECONDS + MAP_SECONDS * len(group)
    if proposal["kind"] == "story":
        shots.append({"route": {"overview": True, "legs": [group[0].leg_index, group[-1].leg_index],
                                "kicker": "THE ROUTE", "title": f"{len(group)} stops",
                                "subtitle": f"{group[0].title.split(' &')[0]} → {group[-1].title.split(' &')[0]}"},
                      "dur": OVERVIEW_SECONDS})
        used += OVERVIEW_SECONDS
    budget = max(0.0, float(proposal["target_seconds"]) - used)
    footage = sum(sum(float(sc.get("dur", 0)) for sc in pool[id(s)]) for s in group) or 1.0
    for s in group:
        route = {k: v for k, v in s.route_shot["route"].items()}
        shots.append({"route": route, "dur": MAP_SECONDS})
        share = budget * sum(float(sc.get("dur", 0)) for sc in pool[id(s)]) / footage
        shots.extend(_scenes_for(pool[id(s)], share))

    last = shots[-1]
    if "clip" in last:
        last.setdefault("text", []).append({"text": END_LINE, "style": "label",
                                            "start": max(0.0, round(last["dur"] - 2.0, 2)), "end": last["dur"]})
    storyboard = {
        "name": name,
        "format": "vertical",
        "fps": parent.get("fps", 30),
        "style": style,
        "source_dir": parent.get("source_dir", "raw footage"),
        "captions": "none",
        "audio": copy.deepcopy(parent.get("audio") or {"mode": "original"}),
        "fade_in": 0.2, "fade_out": 0.8,
        "places": copy.deepcopy(parent.get("places") or {}),
        "legs": copy.deepcopy(parent.get("legs") or []),
        "shots": shots,
        "overlays": [],
    }
    if map_area:
        storyboard["map_area"] = list(map_area)
    elif parent.get("map_area"):
        storyboard["map_area"] = list(parent["map_area"])
    return storyboard
