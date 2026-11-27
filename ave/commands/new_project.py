"""`ave new <name> [--format vertical|landscape|square] [--idea <id>]` - create projects/<name>/storyboard.json.

`--idea` records which suggested idea (projects/_ideas/ideas.json) the project was started from, in
projects/<name>/project.json (see ave/project_meta.py), so the studio links the two whatever it's called.
"""
import json

from ave.process_runner import log
from ave.project_meta import update_meta
from ave.workspace_paths import OUTPUT_SIZES, PROJECTS

HELP = "create a project with a storyboard template"

STORYBOARD_TEMPLATE = {
    "name": "my_video",
    "format": "vertical",
    "fps": 30,
    "style": "default",
    "source_dir": "raw footage",
    "captions": "none",
    "captions_lang": "en",
    "audio": {"mode": "original", "mute_speech": False, "music": None},
    "fade_in": 0.0, "fade_out": 0.4,
    "shots": [
        {"clip": "IMG_0001.MOV", "in": 2.0, "dur": 2.5, "crop_x": 0.5,
         "text": [{"text": "Hook line here", "style": "title", "start": 0.0, "end": 2.5}]},
        {"clip": "IMG_0002.MOV", "in": 0.0, "dur": 2.0},
    ],
    "overlays": [],
}


def add_parser(subparsers):
    p = subparsers.add_parser("new", help=HELP)
    p.add_argument("name")
    p.add_argument("--format", default="vertical", choices=list(OUTPUT_SIZES))
    p.add_argument("--force", action="store_true", help="overwrite an existing storyboard")
    p.add_argument("--idea", help="id of the suggested idea this project starts from")
    p.set_defaults(run=run_command)


def run_command(args):
    project = PROJECTS / args.name
    project.mkdir(parents=True, exist_ok=True)
    path = project / "storyboard.json"
    if path.exists() and not args.force:
        raise SystemExit(f"exists: {path} (use --force)")
    storyboard = dict(STORYBOARD_TEMPLATE, name=args.name, format=args.format,
                      style="default_reel" if args.format == "vertical" else "default_youtube")
    path.write_text(json.dumps(storyboard, indent=1))
    if args.idea:
        update_meta(project, idea=args.idea)
    log(str(path))
