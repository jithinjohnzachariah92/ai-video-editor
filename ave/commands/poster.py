"""`ave poster <project>` - a small still of the project's newest final render, for the studio's lists.

Cached per render in _working/<name>/posters/<run id>.jpg (regenerable, like everything in _working/),
so a new render gets a new poster and asking again is free. The frame is a third of the way in, past
intros and titles; 640 px wide in the video's own frame. Prints the path. Quiet: it records no toolkit run,
so it never shows as a project's latest run.
"""
import json
from pathlib import Path

from ave.media_probe import probe
from ave.process_runner import run
from ave.render.storyboard_job import find_storyboard
from ave.workspace_paths import project_working_dir

HELP = "a small still of the newest final render (cached per render), for the studio's lists"
QUIET = True
WIDTH = 640


def add_parser(subparsers):
    p = subparsers.add_parser("poster", help=HELP)
    p.add_argument("project")
    p.set_defaults(run=run_command)


def newest_final_render(project_dir):
    """(run id, video path) of the newest final render's manifest, or None."""
    best = None
    for path in Path(project_dir, "renders").glob("*.manifest.json"):
        try:
            manifest = json.loads(path.read_text())
        except (OSError, json.JSONDecodeError):
            continue
        if manifest.get("purpose", "final") != "final" or not (manifest.get("output") or {}).get("path"):
            continue
        key = manifest.get("rendered_at") or ""
        if best is None or key > best[0]:
            best = (key, manifest.get("run_id") or path.name.split(".")[0], Path(manifest["output"]["path"]))
    return best[1:] if best else None


def poster_path(project_name, run_id):
    return project_working_dir(project_name) / "posters" / f"{run_id}.jpg"


def run_command(args):
    project_dir = find_storyboard(args.project).parent
    found = newest_final_render(project_dir)
    if not found:
        raise SystemExit(f"{project_dir.name} has no final render yet")
    run_id, video = found
    out = poster_path(project_dir.name, run_id)
    if not out.exists():
        if not video.exists():
            raise SystemExit(f"the final render is missing: {video}")
        at = max(0.0, probe(video)["duration"] / 3)
        out.parent.mkdir(parents=True, exist_ok=True)
        partial = out.with_suffix(".part.jpg")
        run(["ffmpeg", "-y", "-v", "error", "-ss", f"{at:.2f}", "-i", video, "-frames:v", "1",
             "-vf", f"scale={WIDTH}:-2", "-q:v", "4", partial])
        partial.replace(out)                    # never a half-written poster
    print(out)
