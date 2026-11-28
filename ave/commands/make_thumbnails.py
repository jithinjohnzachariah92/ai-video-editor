"""`ave thumbnails <project> --at 12.5 --at "48:FAMILY DAY OUT" --at "90:TRIED IT ALL:top"` - thumbnail options.

Each --at is seconds[:TEXT[:top|bottom]] in the final render (export/<name>.mp4). Frames come from the
original clips without the video's own titles (ave/youtube/thumbnails.py); --from-export uses the rendered
frame as it is. Saves
projects/<name>/thumbnails/thumb_<n>.jpg (numbering continues after existing ones) and prints the paths.
"""
from ave.media_probe import probe
from ave.process_runner import log
from ave.render.storyboard_job import load_render_job
from ave.workspace_paths import EXPORT
from ave.render.route_clips import prepare_route_clips
from ave.render.timeline import build_timeline
from ave.youtube.thumbnails import clean_frame, make_thumbnails

HELP = "thumbnail options from the final render: --at seconds[:TEXT[:top|bottom]] (repeat)"


def add_parser(subparsers):
    p = subparsers.add_parser("thumbnails", help=HELP)
    p.add_argument("project")
    p.add_argument("--at", action="append", required=True, help="seconds[:TEXT[:top|bottom]]")
    p.add_argument("--from-export", action="store_true", help="use the rendered frame (with its titles)")
    p.set_defaults(run=run_command)


def parse_moment(spec):
    seconds, _, rest = spec.partition(":")
    text, _, position = rest.rpartition(":") if rest.endswith((":top", ":bottom")) else (rest, "", "bottom")
    try:
        return float(seconds), (text.strip() or None), (position or "bottom")
    except ValueError:
        raise SystemExit(f"--at must start with seconds, e.g. 48 or 48:TEXT (got '{spec}')") from None


def run_command(args):
    job = load_render_job(args.project)
    video = EXPORT / f"{job.name}.mp4"
    if not video.exists():
        raise SystemExit(f"no final render at {video}: thumbnails come from the final video")
    duration = probe(video)["duration"]
    moments = [parse_moment(s) for s in args.at]
    for seconds, _, _ in moments:
        if not 0 <= seconds < duration:
            raise SystemExit(f"{seconds} s is outside the video (0-{duration:.1f} s)")
    out_dir = job.project_dir / "thumbnails"
    existing = sorted(out_dir.glob("thumb_*.jpg"))
    start = 1 + max([int(p.stem.split("_")[1]) for p in existing if p.stem.split("_")[1].isdigit()], default=0)
    clean = None
    if not args.from_export:
        prepare_route_clips(job)                  # cached from the render: map shots need their clips
        shots, _ = build_timeline(job)
        clean = lambda seconds, path: clean_frame(job, shots, seconds, path)  # noqa: E731
    for path in make_thumbnails(video, out_dir, moments, vertical=job.output_format == "vertical",
                                start_index=start, clean=clean):
        log(f"thumbnails/{path.name}")
