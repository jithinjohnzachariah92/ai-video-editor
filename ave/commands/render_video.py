"""`ave render <project or storyboard.json> [--out file]` - render to export/<name>.mp4 in 4K, then check it."""
from ave.commands.check_video import check_video
from ave.render.pipeline import render_storyboard

HELP = "render a storyboard to export/<name>.mp4 in 4K"


def add_parser(subparsers):
    p = subparsers.add_parser("render", help=HELP)
    p.add_argument("storyboard", help="project name, project folder or path to storyboard.json")
    p.add_argument("--out", help="output file (default export/<name>.mp4)")
    p.set_defaults(run=run_command)


def run_command(args):
    check_video(render_storyboard(args.storyboard, args.out))
