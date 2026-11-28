"""`ave link <short> <long video>` (or `ave link <short> --unlink`) - make a project a short of a long video.

Writes "parent" in the short's projects/<name>/project.json (ave/project_meta.py): the studio lists it
under the long video, and its YouTube description can link to it. `ave make-short` does this itself;
this command is for shorts made any other way.
"""
from ave.process_runner import log
from ave.project_meta import load_meta, update_meta
from ave.render.storyboard_job import find_storyboard

HELP = "link a project to the long video it promotes (or --unlink)"


def add_parser(subparsers):
    p = subparsers.add_parser("link", help=HELP)
    p.add_argument("short", help="the short's project name")
    p.add_argument("long", nargs="?", help="the long video's project name")
    p.add_argument("--unlink", action="store_true", help="remove the link")
    p.set_defaults(run=run_command)


def run_command(args):
    short_dir = find_storyboard(args.short).parent
    if args.unlink:
        update_meta(short_dir, parent=None, short=None)
        log(f"{short_dir.name}: no longer linked")
        return
    if not args.long:
        raise SystemExit("name the long video, or use --unlink")
    long_dir = find_storyboard(args.long).parent
    if long_dir == short_dir:
        raise SystemExit("a project can't be a short of itself")
    if load_meta(long_dir).get("parent"):
        raise SystemExit(f"{long_dir.name} is itself a short; link to the long video instead")
    update_meta(short_dir, parent=long_dir.name)
    log(f"{short_dir.name}: short of {long_dir.name}")
