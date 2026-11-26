"""`ave migrate-workspace [--dry-run]` - move caches from the old layout into _working/<project>/ and _working/_shared/.

Safe to run more than once. Only regenerable files move; storyboards, exports and footage stay put.
Moves happen on the same disk, so they are instant and nothing has to re-render (map shots re-encode once,
because their clip path changes).
"""
from ave.process_runner import log
from ave.workspace_paths import MEDIA_HOME
from ave.workspace_storage import migrate

HELP = "move old cache folders into _working/<project>/ and _working/_shared/"


def add_parser(subparsers):
    p = subparsers.add_parser("migrate-workspace", help=HELP)
    p.add_argument("--dry-run", action="store_true", help="only list what would move")
    p.set_defaults(run=run_command)


def run_command(args):
    moves, skipped = migrate(MEDIA_HOME, dry_run=args.dry_run)
    if not moves:
        log("nothing to migrate: the workspace already uses _working/")
        return
    for src, dst in moves:
        log(f"{'would move' if args.dry_run else 'moved'}: {src.relative_to(MEDIA_HOME)} -> {dst.relative_to(MEDIA_HOME)}")
    for path in skipped:
        log(f"kept (already exists in _working): {path.relative_to(MEDIA_HOME)}")
