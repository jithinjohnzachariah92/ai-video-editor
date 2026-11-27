"""`ave render <project or storyboard.json> [--out file] [--detach] [--resume-of run]` - render in 4K.

Renders to export/<name>.mp4, checks it, records a manifest in projects/<name>/renders/ and, for videos
with chapters, writes export/<name>.chapters.txt. Events go to _working/<name>/runs/ (ave/run_events.py).

--detach starts the render as its own background process (own session, output in
_working/<name>/logs/render-<run>.log) and returns at once with the run id. It keeps going if the agent
or the studio stops; the studio follows it, resumes it if the system interrupts it, and reports when it
ends. Long renders should always be detached.
"""
import os
import subprocess
import sys

from ave import run_events
from ave.commands.check_video import check_video
from ave.process_runner import log
from ave.render.chapters import chapters_text
from ave.render.pipeline import render_storyboard
from ave.render.render_manifest import chapters, write_manifest
from ave.render.storyboard_job import load_render_job

HELP = "render a storyboard to export/<name>.mp4 in 4K (--detach for long renders)"


def add_parser(subparsers):
    p = subparsers.add_parser("render", help=HELP)
    p.add_argument("storyboard", help="project name, project folder or path to storyboard.json")
    p.add_argument("--out", help="output file (default export/<name>.mp4)")
    p.add_argument("--detach", action="store_true", help="run in the background and return the run id")
    p.add_argument("--resume-of", help="run id this render resumes (recorded; set by the studio)")
    p.set_defaults(run=run_command)


def detach(job, args):
    """Start this render as a background process in its own session; returns (run id, log path)."""
    run_id = run_events.new_run_id()
    logs = job.working_dir / "logs"
    logs.mkdir(parents=True, exist_ok=True)
    log_path = logs / f"render-{run_id}.log"
    argv = [sys.executable, "-m", "ave", "render", str(job.storyboard_path)]
    if args.out:
        argv += ["--out", args.out]
    if args.resume_of:
        argv += ["--resume-of", args.resume_of]
    with open(log_path, "ab") as out:
        subprocess.Popen(argv, stdin=subprocess.DEVNULL, stdout=out, stderr=subprocess.STDOUT,
                         start_new_session=True, env={**os.environ, "AVE_RUN_ID": run_id})
    return run_id, log_path


def run_command(args):
    job = load_render_job(args.storyboard)
    if args.detach:
        run_id, log_path = detach(job, args)
        log(f"render started in the background: run {run_id} (project {job.name})")
        log(f"progress: the studio's project page, or {job.working_dir / 'runs' / f'{run_id}.events.jsonl'}")
        log(f"output log: {log_path}")
        return
    extra = {"resume_of": args.resume_of} if args.resume_of else {}
    with run_events.run("render", events_dir=job.working_dir / "runs", project=job.name,
                        storyboard=str(job.storyboard_path), **extra):
        result = render_storyboard(job, args.out)
        with run_events.stage("check"):
            summary = check_video(result.output)
        manifest = write_manifest(job, result.shots, result.total_seconds, result.text_events, result.output,
                                  run_events.active_run_id(), result.render_seconds, summary)
        log(f"manifest: {manifest}")
        run_events.emit("output", kind="manifest", path=str(manifest))
        found = chapters(job, result.shots, result.total_seconds)
        if found:
            sidecar = result.output.with_suffix(".chapters.txt")
            sidecar.write_text(chapters_text(found))
            log(f"chapters ({len(found)}): {sidecar}")
            run_events.emit("output", kind="chapters", path=str(sidecar), count=len(found))
