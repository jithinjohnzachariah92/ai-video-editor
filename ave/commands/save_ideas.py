"""`ave ideas --file ideas.json` or `ave ideas --json '<json>'` - save video ideas for the studio.

Validates the ideas (see ave/ideas/idea_list.py for the format) and writes projects/_ideas/ideas.json,
which the studio shows as cards the creator can start. Nothing else is created.
"""
import json
from pathlib import Path

from ave import run_events
from ave.ideas.idea_list import save_ideas
from ave.process_runner import log

HELP = "save video ideas from the footage for the creator to pick (studio Ideas page)"


def add_parser(subparsers):
    p = subparsers.add_parser("ideas", help=HELP)
    source = p.add_mutually_exclusive_group(required=True)
    source.add_argument("--json", help="the ideas as JSON text")
    source.add_argument("--file", help="a JSON file with the ideas")
    p.set_defaults(run=run_command)


def run_command(args):
    text = args.json if args.json is not None else Path(args.file).expanduser().read_text()
    try:
        payload = json.loads(text)
    except json.JSONDecodeError as error:
        raise SystemExit(f"ideas aren't valid JSON: {error}") from None
    out = save_ideas(payload)
    saved = json.loads(out.read_text())["ideas"]
    for idea in saved:
        log(f"{idea['id']}: [{idea['kind']} · {idea['format']} · ~{round(idea['length_s'])}s] {idea['title']}")
    log(str(out))
    run_events.emit("output", kind="ideas", path=str(out), count=len(saved))
