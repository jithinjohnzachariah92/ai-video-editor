"""`ave propose-shorts <parent> [--count 5]` - rank short candidates from a long route video.

Writes projects/<parent>/shorts_proposals.json and prints one line per proposal. Nothing is created;
the creator picks, then `ave make-short <parent> <id>` builds the linked short project.
"""
import json

from ave import run_events
from ave.process_runner import log
from ave.render.storyboard_job import find_storyboard
from ave.shorts.proposals import propose_shorts

HELP = "propose shorts from a long route video (writes shorts_proposals.json)"


def add_parser(subparsers):
    p = subparsers.add_parser("propose-shorts", help=HELP)
    p.add_argument("parent", help="project name of the long video")
    p.add_argument("--count", type=int, default=5)
    p.set_defaults(run=run_command)


def run_command(args):
    path = find_storyboard(args.parent)
    storyboard = json.loads(path.read_text())
    if not storyboard.get("legs"):
        raise SystemExit(f"{args.parent} has no route (\"legs\"); route shorts need a route video")
    proposals = propose_shorts(storyboard, args.count)
    if not proposals:
        raise SystemExit("no leg has enough footage for a short (need at least 2 scenes after a map shot)")
    out = path.parent / "shorts_proposals.json"
    out.write_text(json.dumps({"parent": path.parent.name, "proposals": [p.to_dict() for p in proposals]}, indent=1))
    for p in proposals:
        log(f"{p.id}: [{p.kind} ~{round(p.target_seconds)}s] {p.title} - {p.reason}")
        run_events.emit("short_proposed", id=p.id, kind=p.kind, title=p.title, seconds=p.target_seconds,
                        legs=p.legs, reason=p.reason)
    log(str(out))
    run_events.emit("output", kind="shorts_proposals", path=str(out), count=len(proposals))
