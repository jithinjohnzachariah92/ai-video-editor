"""`ave playbook [init|show|path]` - the creator's playbook in <AVE_HOME>/playbook/ (see ave/playbook.py).

init: create the files from templates where missing (never overwrites); show: print it; path: where it is.
"""
from ave.playbook import init_playbook, read_playbook
from ave.process_runner import log
from ave.workspace_paths import PLAYBOOK

HELP = "the creator's playbook (how they like videos made): init | show | path"


def add_parser(subparsers):
    p = subparsers.add_parser("playbook", help=HELP)
    p.add_argument("action", nargs="?", default="show", choices=("init", "show", "path"))
    p.set_defaults(run=run_command)


def run_command(args):
    if args.action == "init":
        created = init_playbook()
        log(f"playbook: {PLAYBOOK} ({len(created)} new file(s) from templates)")
    elif args.action == "path":
        log(str(PLAYBOOK))
    else:
        text = read_playbook()
        log(text or f"no playbook yet: run `ave playbook init` ({PLAYBOOK})")
