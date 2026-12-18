"""A project's identity, kept apart from its storyboard: projects/<name>/project.json.

The storyboard is creative content the agent rewrites freely; facts about the project itself must
survive that, so they live here and only toolkit commands write them (`ave new`, `ave make-short`,
`ave mark`):

  {"purpose": "test",                      missing = a real video; "test" = scratch/trial (ave mark)
   "idea": "lights_route",                 the suggested idea it was started from (ave new --idea)
   "parent": "london_christmas_lights",    the long video a short was cut from (ave make-short)
   "short": {"proposal": "reel_borough", "kind": "reel", "legs": [1], "title": "..."},
   "footage": ["Family "]}                 raw footage/ folders picked at creation, exact names (ave new --footage)

Projects made before this file existed carried these keys in storyboard.json; they are still read
from there when project.json doesn't have them.
"""
import json
import os
from pathlib import Path

KEYS = ("purpose", "idea", "parent", "short", "footage")
FILE_NAME = "project.json"


def meta_path(project_dir):
    return Path(project_dir) / FILE_NAME


def load_meta(project_dir, storyboard=None):
    """The project's identity: project.json, falling back to old storyboard keys."""
    path = meta_path(project_dir)
    meta = json.loads(path.read_text()) if path.exists() else {}
    if storyboard is None:
        board = Path(project_dir) / "storyboard.json"
        storyboard = json.loads(board.read_text()) if board.exists() else {}
    for key in KEYS:
        if key not in meta and storyboard.get(key) is not None:
            meta[key] = storyboard[key]
    return {k: v for k, v in meta.items() if v is not None}


def update_meta(project_dir, **changes):
    """Set (or, with None, remove) keys in project.json, written atomically. Returns the new identity."""
    unknown = set(changes) - set(KEYS)
    if unknown:
        raise ValueError(f"unknown project keys: {', '.join(sorted(unknown))}")
    path = meta_path(project_dir)
    meta = json.loads(path.read_text()) if path.exists() else {}
    for key, value in changes.items():
        if value is None:
            meta.pop(key, None)
        else:
            meta[key] = value
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(meta, indent=1, ensure_ascii=False))
    os.replace(tmp, path)
    return meta


def project_kind(meta):
    return "short" if meta.get("parent") else "video"
