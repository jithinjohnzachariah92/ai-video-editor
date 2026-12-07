"""`ave render <project or storyboard.json> [--test [--shots 3-17] | --for-app] [--out file] [--detach] [--resume-of run]`.

A final render goes to export/<name>.mp4 in 4K, is checked, gets a manifest in projects/<name>/renders/
and, for videos with chapters, export/<name>.chapters.txt. export/ holds only deliverables: final renders
and their app versions.

--for-app renders the same edit without the music bed and music cues, to export/<name>.app.mp4, for a short
posted from the YouTube app with a trending sound added there (the upload API can't attach those sounds).
The shots' own sound stays ("mix" becomes "original"; "music" only becomes silence). Its manifest and check
sheet stay in _working/<name>/app/ (purpose "app"), so it is never taken for the final render.

--test renders a preview (all shots, or --shots A-B, 1-based) to _working/<name>/tests/<name>.test.mp4
with its check sheet and manifest beside it: regenerable, cleared with the project's working files, and
never a deliverable. It leaves the final render's cached shots alone.
Events go to _working/<name>/runs/ (ave/run_events.py).

--detach starts the render as its own background process (own session, output in
_working/<name>/logs/render-<run>.log) and returns at once with the run id. It keeps going if the agent
or the studio stops; the studio follows it, resumes it if the system interrupts it, and reports when it
ends. Long renders should always be detached.
"""
import dataclasses
import os
import re
import subprocess
import sys

from ave import run_events
from ave.commands.check_video import check_video
from ave.process_runner import log
from ave.render.chapters import chapters_text
from ave.render.pipeline import render_storyboard
from ave.render.render_manifest import chapters, write_manifest
from ave.render.storyboard_job import load_render_job
from ave.workspace_paths import EXPORT

HELP = "render a storyboard to export/<name>.mp4 in 4K (--detach for long renders)"


def add_parser(subparsers):
    p = subparsers.add_parser("render", help=HELP)
    p.add_argument("storyboard", help="project name, project folder or path to storyboard.json")
    p.add_argument("--out", help="output file (default export/<name>.mp4, or the tests folder with --test)")
    p.add_argument("--test", action="store_true", help="a preview: kept in _working/<name>/tests/, not export/")
    p.add_argument("--for-app", action="store_true",
                   help="the edit without its music, to export/<name>.app.mp4, for adding a trending sound in the YouTube app")
    p.add_argument("--shots", help="with --test: only these shots, e.g. 3-17 or 5 (1-based, inclusive)")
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
    if args.test:
        argv += ["--test"] + (["--shots", args.shots] if args.shots else [])
    if args.for_app:
        argv += ["--for-app"]
    if args.resume_of:
        argv += ["--resume-of", args.resume_of]
    with open(log_path, "ab") as out:
        subprocess.Popen(argv, stdin=subprocess.DEVNULL, stdout=out, stderr=subprocess.STDOUT,
                         start_new_session=True, env={**os.environ, "AVE_RUN_ID": run_id})
    return run_id, log_path


def shot_range(spec, count):
    """'3-17' or '5' (1-based, inclusive) -> (start, end) 0-based slice bounds, checked against `count`."""
    match = re.fullmatch(r"\s*(\d+)\s*(?:-\s*(\d+)\s*)?", spec or "")
    if not match:
        raise SystemExit(f"--shots must look like 3-17 or 5 (got '{spec}')")
    first, last = int(match.group(1)), int(match.group(2) or match.group(1))
    if not 1 <= first <= last <= count:
        raise SystemExit(f"--shots {spec}: the storyboard has shots 1-{count}")
    return first - 1, last


def test_job(job, shots):
    """The job limited to the chosen shots (the storyboard on disk is not changed)."""
    if not shots:
        return job
    start, end = shot_range(shots, len(job.storyboard["shots"]))
    return dataclasses.replace(job, storyboard={**job.storyboard, "shots": job.storyboard["shots"][start:end]})


APP_AUDIO_MODES = {"mix": "original", "music": "none"}


def app_job(job):
    """The job without its music (bed and cues), for the YouTube app version; the storyboard on disk is unchanged."""
    audio = dict(job.storyboard.get("audio") or {})
    audio["mode"] = APP_AUDIO_MODES.get(audio.get("mode", "original"), audio.get("mode", "original"))
    audio.pop("music", None)
    audio.pop("cues", None)
    shots = [{k: v for k, v in shot.items() if k != "music"} for shot in job.storyboard.get("shots", [])]
    return dataclasses.replace(job, storyboard={**job.storyboard, "audio": audio, "shots": shots})


def run_command(args):
    job = load_render_job(args.storyboard)
    if args.shots and not args.test:
        raise SystemExit("--shots only works with --test (a final render is always the whole storyboard)")
    if args.for_app and args.test:
        raise SystemExit("--for-app and --test don't go together: the app version is a deliverable of the whole edit")
    if args.detach:
        run_id, log_path = detach(job, args)
        log(f"render started in the background: run {run_id} (project {job.name})")
        log(f"progress: the studio's project page, or {job.working_dir / 'runs' / f'{run_id}.events.jsonl'}")
        log(f"output log: {log_path}")
        return
    extra = {"resume_of": args.resume_of} if args.resume_of else {}
    purpose = "test" if args.test else "app" if args.for_app else "final"
    if args.test:
        job = test_job(job, args.shots)
        extra["shots"] = args.shots or "all"
    if args.for_app:
        job = app_job(job)
    tests_dir = job.working_dir / "tests"
    side_dir = tests_dir if args.test else job.working_dir / "app" if args.for_app else None
    out = args.out or (str(tests_dir / f"{job.name}.test.mp4") if args.test
                       else str(EXPORT / f"{job.name}.app.mp4") if args.for_app else None)
    with run_events.run("render", events_dir=job.working_dir / "runs", project=job.name,
                        storyboard=str(job.storyboard_path), purpose=purpose, **extra):
        if side_dir:
            side_dir.mkdir(parents=True, exist_ok=True)
        result = render_storyboard(job, out, prune_cache=purpose == "final")
        with run_events.stage("check"):
            summary = check_video(result.output, job=job)
        manifest = write_manifest(job, result.shots, result.total_seconds, result.text_events, result.output,
                                  run_events.active_run_id(), result.render_seconds, summary,
                                  purpose=purpose, folder=side_dir)
        log(f"manifest: {manifest}")
        run_events.emit("output", kind="manifest", path=str(manifest))
        if purpose != "final":
            return
        found = chapters(job, result.shots, result.total_seconds)
        if found:
            sidecar = result.output.with_suffix(".chapters.txt")
            sidecar.write_text(chapters_text(found))
            log(f"chapters ({len(found)}): {sidecar}")
            run_events.emit("output", kind="chapters", path=str(sidecar), count=len(found))
