"""`ave render <project or storyboard.json> [--out file]` - render to export/<name>.mp4 in 4K, check it,
and record a manifest in projects/<name>/renders/. Events go to _working/<name>/runs/ (see ave/run_events.py).
"""
from ave import run_events
from ave.commands.check_video import check_video
from ave.process_runner import log
from ave.render.pipeline import render_storyboard
from ave.render.render_manifest import write_manifest
from ave.render.storyboard_job import load_render_job

HELP = "render a storyboard to export/<name>.mp4 in 4K"


def add_parser(subparsers):
    p = subparsers.add_parser("render", help=HELP)
    p.add_argument("storyboard", help="project name, project folder or path to storyboard.json")
    p.add_argument("--out", help="output file (default export/<name>.mp4)")
    p.set_defaults(run=run_command)


def run_command(args):
    job = load_render_job(args.storyboard)
    with run_events.run("render", events_dir=job.working_dir / "runs", project=job.name,
                        storyboard=str(job.storyboard_path)):
        result = render_storyboard(job, args.out)
        with run_events.stage("check"):
            summary = check_video(result.output)
        manifest = write_manifest(job, result.shots, result.total_seconds, result.text_events, result.output,
                                  run_events.active_run_id(), result.render_seconds, summary)
        log(f"manifest: {manifest}")
        run_events.emit("output", kind="manifest", path=str(manifest))
