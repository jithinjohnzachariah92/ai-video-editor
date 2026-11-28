"""`ave package <project> ...` - the video's YouTube package (see ave/youtube/package.py).

  ave package <project> --file - <<'PKG' ... PKG    validate and save package.json (JSON on stdin)
  ave package <project>                              show it, with any problems
  ave package <project> --final --links '{...}'      print the exact upload metadata (used by the studio)
"""
import json
import sys
from pathlib import Path

from ave.process_runner import log
from ave.render.storyboard_job import find_storyboard
from ave.youtube.package import final_metadata, load_package, problems, save_package, tags_length

HELP = "YouTube package (title, description, tags, thumbnail...): save, show, or --final"


def add_parser(subparsers):
    p = subparsers.add_parser("package", help=HELP)
    p.add_argument("project")
    p.add_argument("--file", help="JSON file to save as the package, or - for stdin")
    p.add_argument("--final", action="store_true", help="print the upload metadata as JSON")
    p.add_argument("--links", default="{}", help='with --final: {"project": "https://youtu.be/..."} already uploaded')
    p.set_defaults(run=run_command)


def run_command(args):
    project_dir = find_storyboard(args.project).parent
    if args.file:
        text = sys.stdin.read() if args.file == "-" else Path(args.file).expanduser().read_text()
        try:
            package = json.loads(text)
        except json.JSONDecodeError as error:
            raise SystemExit(f"package isn't valid JSON: {error}") from None
        path = save_package(project_dir, package)
        log(f"saved {path} ({len(package['title'])}-character title, tags {tags_length(package['tags'])}/500)")
        return
    package = load_package(project_dir)
    if args.final:
        print(json.dumps(final_metadata(project_dir, package, json.loads(args.links)), ensure_ascii=False))
        return
    print(json.dumps(package, indent=1, ensure_ascii=False))
    found = problems(package, project_dir)
    log("problems:\n- " + "\n- ".join(found) if found else "valid")
