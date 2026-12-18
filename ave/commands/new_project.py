"""`ave new <name> [--format vertical|landscape|square] [--idea <id>] [--footage <folder>]` - create
projects/<name>/storyboard.json.

`--idea` records which suggested idea (projects/_ideas/ideas.json) the project was started from, in
projects/<name>/project.json (see ave/project_meta.py), so the studio links the two whatever it's called.

`--footage <folder>` (repeatable) names the folders directly under raw footage/ that hold the project's clips,
exactly as they are on disk (the studio's folder picker passes the real names, trailing spaces and all), so
nobody has to type or guess a path. They're recorded in project.json; with exactly one, the storyboard's
source_dir points at it. Pass a name that starts with "-" as --footage=<name>.
"""
import json

from ave.process_runner import log
from ave.project_meta import update_meta
from ave.workspace_paths import OUTPUT_SIZES, PROJECTS, RAW_FOOTAGE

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
    p.add_argument("--footage", action="append", help="a folder directly under raw footage/ with this project's clips (repeatable)")
    p.set_defaults(run=run_command)


def check_footage(folder):
    """A footage folder name, refused unless it is a real (not linked, not hidden) folder directly under
    raw footage/: no paths, no "..", nothing empty."""
    if not folder or "/" in folder or "\\" in folder or folder.startswith("."):
        raise SystemExit(f"--footage must be the name of a folder in raw footage/ (got {folder!r})")
    path = RAW_FOOTAGE / folder
    if path.is_symlink() or not path.is_dir():
        raise SystemExit(f"--footage: no folder called {folder!r} in {RAW_FOOTAGE}")
    return folder


def run_command(args):
    footage = getattr(args, "footage", None)
    footage = list(dict.fromkeys(check_footage(f) for f in footage)) if footage is not None else []
    project = PROJECTS / args.name
    project.mkdir(parents=True, exist_ok=True)
    path = project / "storyboard.json"
    if path.exists() and not args.force:
        raise SystemExit(f"exists: {path} (use --force)")
    storyboard = dict(STORYBOARD_TEMPLATE, name=args.name, format=args.format,
                      style="default_reel" if args.format == "vertical" else "default_youtube")
    if len(footage) == 1:
        storyboard["source_dir"] = f"raw footage/{footage[0]}"
    path.write_text(json.dumps(storyboard, indent=1))
    if args.idea:
        update_meta(project, idea=args.idea)
    if footage:
        update_meta(project, footage=footage)
    log(str(path))
