"""Validate and store the agent's video ideas: projects/_ideas/ideas.json (+ dated copies in history/).

One idea:
  {"id": "london_lights_route",                 project name it would get (letters, digits, - _)
   "title": "London Christmas lights: the whole route in one walk",
   "kind": "long" | "short" | "reel",
   "format": "landscape" | "vertical" | "square",
   "length_s": 480,
   "folder": "lights",                          footage folder under raw footage/
   "pitch": "One or two sentences: what the viewer gets.",
   "evidence": ["185 clips, 12 GPS-tagged stops", "little talking: suits music + titles"],
   "brief": "What the agent should make when the creator starts this idea.",
   "shorts": ["Covent Garden in 30 s", ...]}   optional spin-offs

The creator sees these as cards in the studio and decides; nothing is created here.
"""
import json
import re
from datetime import datetime, timezone

from ave.workspace_paths import PROJECTS, RAW_FOOTAGE

IDEAS_DIR = PROJECTS / "_ideas"
KINDS = ("long", "short", "reel")
FORMATS = ("landscape", "vertical", "square")
ID_PATTERN = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$")
REQUIRED = ("id", "title", "kind", "format", "length_s", "folder", "pitch", "evidence", "brief")


def validate_idea(idea, raw_footage=RAW_FOOTAGE):
    """The idea, normalised; SystemExit naming the first problem."""
    if not isinstance(idea, dict):
        raise SystemExit("each idea must be an object")
    missing = [k for k in REQUIRED if k not in idea]
    label = idea.get("id", "?")
    if missing:
        raise SystemExit(f"idea {label}: missing {', '.join(missing)}")
    if not ID_PATTERN.match(str(idea["id"])) or ".." in str(idea["id"]):
        raise SystemExit(f"idea {label}: id must be a project name (letters, digits, - or _)")
    if idea["kind"] not in KINDS:
        raise SystemExit(f"idea {label}: kind must be one of {', '.join(KINDS)}")
    if idea["format"] not in FORMATS:
        raise SystemExit(f"idea {label}: format must be one of {', '.join(FORMATS)}")
    if not (raw_footage / str(idea["folder"])).is_dir():
        raise SystemExit(f"idea {label}: footage folder 'raw footage/{idea['folder']}' doesn't exist")
    evidence = idea["evidence"]
    if not isinstance(evidence, list) or not evidence or not all(isinstance(e, str) for e in evidence):
        raise SystemExit(f"idea {label}: evidence must be a non-empty list of strings (what in the footage supports it)")
    shorts = idea.get("shorts", [])
    if not isinstance(shorts, list) or not all(isinstance(s, str) for s in shorts):
        raise SystemExit(f"idea {label}: shorts must be a list of strings")
    return {**{k: idea[k] for k in REQUIRED}, "length_s": float(idea["length_s"]), "shorts": shorts}


def save_ideas(payload, folder=IDEAS_DIR, raw_footage=RAW_FOOTAGE):
    """payload = {"ideas": [...], "vision": optional str, "folders": optional [str]}; returns the file written."""
    ideas = payload.get("ideas") if isinstance(payload, dict) else payload
    if not isinstance(ideas, list) or not ideas:
        raise SystemExit("give a list of ideas (or {\"ideas\": [...]})")
    checked = [validate_idea(i, raw_footage) for i in ideas]
    ids = [i["id"] for i in checked]
    if len(ids) != len(set(ids)):
        raise SystemExit("idea ids must be unique")
    now = datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")
    record = {"saved_at": now, "vision": (payload.get("vision") if isinstance(payload, dict) else None) or None,
              "folders": sorted({i["folder"] for i in checked}), "ideas": checked}
    folder.mkdir(parents=True, exist_ok=True)
    (folder / "history").mkdir(exist_ok=True)
    text = json.dumps(record, indent=1, ensure_ascii=False)
    (folder / "history" / f"{now.replace(':', '')}.json").write_text(text)
    out = folder / "ideas.json"
    out.write_text(text)
    return out
