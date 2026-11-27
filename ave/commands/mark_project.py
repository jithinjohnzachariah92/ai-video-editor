"""`ave mark <project> test|video` - say what a project is for ("purpose" in projects/<name>/project.json).

- video (the default when "purpose" is missing): a real video, heading for YouTube.
- test: a scratch or trial project; the studio lists it under Tests & scratch, never as publishable.

Previews of a real video don't need a test project: render them with `ave render <project> --test`.
"""
from ave.process_runner import log
from ave.project_meta import update_meta
from ave.render.storyboard_job import find_storyboard

HELP = "mark a project as a real video or a test (studio grouping)"
PURPOSES = ("video", "test")


def add_parser(subparsers):
    p = subparsers.add_parser("mark", help=HELP)
    p.add_argument("project")
    p.add_argument("purpose", choices=PURPOSES)
    p.set_defaults(run=run_command)


def run_command(args):
    project_dir = find_storyboard(args.project).parent
    update_meta(project_dir, purpose="test" if args.purpose == "test" else None)
    log(f"{project_dir.name}: {args.purpose}")
