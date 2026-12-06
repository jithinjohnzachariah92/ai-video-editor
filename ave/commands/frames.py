"""`ave frames <source> ...` - one small labelled sheet of frames to look at, instead of ad-hoc ffmpeg grabs.

    ave frames IMG_8437.MOV --project lights_short --at 1,3.5,6     frames of a clip at those times
    ave frames lights_short --shots 4,7                             3 frames from each shot's source range
    ave frames london_christmas_lights.mp4 --every 30               a final render every 30 s
    ave frames lights_short --test --count 8                        the latest test render, 8 frames

With --shots, each frame shows the part the render keeps, computed by the renderer's own code: the crop
for the project's frame from crop_x / crop_y / zoom, or, for a keyframed shot, where the moving camera
is at that moment. The rest is dimmed.

<source> is a project (its final render, or --test for the latest test render), a file in export/, a clip
name (found like the renderer finds it, in the project's source_dir and raw footage), or a path.
The sheet goes to _working/<project>/frames/ (or _working/_shared/frames/) and its path is printed:
open that one image. Frames are small (tile 480 px landscape, 270 px vertical) to keep looking cheap.
"""
import hashlib
import json
import shutil
import tempfile
from pathlib import Path

from ave.analysis.contact_sheets import contact_sheet
from ave.clip_files import resolve_clip
from ave.media_probe import probe
from ave.render.storyboard_job import load_render_job
from ave.video.frame_fitting import crop_box
from ave.video.keyframe_motion import camera_move
from ave.video.thumbnails import save_thumbnail
from ave.workspace_paths import EXPORT, OUTPUT_SIZES, PROJECTS, SHARED_WORKING, project_working_dir

HELP = "a small labelled sheet of frames from a clip, shots, a render or a test render"
QUIET = True
MAX_FRAMES = 24
FRAMES_PER_SHOT = 3


def add_parser(subparsers):
    p = subparsers.add_parser("frames", help=HELP, description=__doc__,
                              formatter_class=__import__("argparse").RawDescriptionHelpFormatter)
    p.add_argument("source", help="project, export file name, clip name or path")
    p.add_argument("--project", help="project whose clips and working folder to use (default: the source, if it is one)")
    p.add_argument("--at", help="comma-separated times in seconds, e.g. 1,3.5,6")
    p.add_argument("--every", type=float, help="one frame every N seconds")
    p.add_argument("--count", type=int, help="this many frames spread over the video (default 8)")
    p.add_argument("--shots", help="with a project: frames from these shots' source ranges, e.g. 4,7 or 2-5")
    p.add_argument("--test", action="store_true", help="with a project: its latest test render")
    p.set_defaults(run=run_command)


def plan_times(duration, at=None, every=None, count=None):
    """Seconds to grab, inside the video, at most MAX_FRAMES."""
    if at:
        times = [float(t) for t in str(at).split(",") if t.strip()]
    elif every:
        times = [round(k * every, 2) for k in range(int(duration // every) + 1)]
    else:
        n = max(1, count or 8)
        times = [round(duration * (k + 0.5) / n, 2) for k in range(n)]
    inside = [min(max(t, 0.0), max(duration - 0.05, 0.0)) for t in times]
    return inside[:MAX_FRAMES]


def shot_frame_times(shot, available):
    """FRAMES_PER_SHOT times spread over the part of the source a shot uses."""
    start = float(shot.get("in", 0))
    length = float(shot.get("dur", max(available - start, 0.1)))
    return [round(start + length * (k + 0.5) / FRAMES_PER_SHOT, 2) for k in range(FRAMES_PER_SHOT)]


def crop_rect(info, shot, output_format, frame_size, source_t=None):
    """The part of the source the render keeps at source time source_t, scaled to a frame of frame_size.

    None when nothing is cut away. Keyframed shots use the camera position at that moment."""
    out_w, out_h = OUTPUT_SIZES[output_format]
    src_w, src_h = info["width"], info["height"]
    if shot.get("fit", "fill") != "fill":
        return None
    if shot.get("keyframes"):
        speed = float(shot.get("speed", 1) or 1)
        start = float(shot.get("in", 0))
        length = float(shot.get("dur", max(info.get("duration", 0) - start, 0.1))) / speed
        try:
            move = camera_move(info, out_w, out_h, shot, length)
        except ValueError:
            move = None  # invalid keyframes: the render reports them; show the static crop here
        if move:
            t = 0.0 if source_t is None else max(0.0, (source_t - start) / speed)
            w, h, x, y = move.rect_at(t)
            return _scaled(x, y, w, h, frame_size, src_w, src_h)
    if abs(src_w / src_h - out_w / out_h) < 0.01 and float(shot.get("zoom", 1)) <= 1:
        return None
    w, h, x, y = crop_box(src_w, src_h, out_w, out_h, float(shot.get("zoom", 1.0)),
                          float(shot.get("crop_x", 0.5)), float(shot.get("crop_y", 0.5)))
    return _scaled(x, y, w, h, frame_size, src_w, src_h)


def _scaled(x, y, w, h, frame_size, src_w, src_h):
    sx, sy = frame_size[0] / src_w, frame_size[1] / src_h
    return round(x * sx), round(y * sy), round((x + w) * sx), round((y + h) * sy)


def _dim_outside(frame_path, rect):
    from PIL import Image, ImageDraw
    image = Image.open(frame_path).convert("RGB")
    shade = Image.new("RGB", image.size, (0, 0, 0))
    mask = Image.new("L", image.size, 150)
    ImageDraw.Draw(mask).rectangle(rect, fill=0)
    image = Image.composite(shade, image, mask)
    ImageDraw.Draw(image).rectangle(rect, outline=(255, 214, 0), width=2)
    image.save(frame_path, quality=90)


def _project_dir(name):
    return PROJECTS / name if name and (PROJECTS / name / "storyboard.json").exists() else None


def _resolve_video(args, project):
    if project and args.test:
        test = project_working_dir(project) / "tests" / f"{project}.test.mp4"
        if not test.exists():
            raise SystemExit(f"no test render for {project} yet (ave render {project} --test)")
        return test
    if project and args.source == project:
        final = EXPORT / f"{project}.mp4"
        if not final.exists():
            raise SystemExit(f"no final render for {project} yet; pass --test for the test render, or a clip name")
        return final
    path = Path(args.source).expanduser()
    if path.exists():
        return path
    if (EXPORT / args.source).exists():
        return EXPORT / args.source
    job = load_render_job(project) if project else None
    return resolve_clip(args.source, job.project_dir if job else None, job.source_dir if job else None)


def run_command(args):
    project = args.project or (args.source if _project_dir(args.source) else None)
    items_plan = []  # (info, seconds, label, shot or None)
    output_format = None
    if args.shots:
        if not project:
            raise SystemExit("--shots needs a project")
        from ave.storyboard_edits import StoryboardEditError, shot_indices
        job = load_render_job(project)
        output_format = job.output_format
        shots = job.storyboard.get("shots", [])
        try:
            chosen = shot_indices(args.shots, len(shots))
        except StoryboardEditError as error:
            raise SystemExit(f"frames: {error}") from None
        for i in chosen:
            shot = shots[i]
            if not shot.get("clip"):
                continue  # route maps are drawn at render time
            path = resolve_clip(shot["clip"], job.project_dir, job.source_dir)
            info = probe(path)
            for t in shot_frame_times(shot, info["duration"]):
                items_plan.append((info, min(t, max(info["duration"] - 0.05, 0)), f"shot {i + 1} · {path.name} @{t:.1f}s", shot))
        items_plan = items_plan[:MAX_FRAMES]
    else:
        path = _resolve_video(args, project)
        info = probe(path)
        for t in plan_times(info["duration"], args.at, args.every, args.count):
            items_plan.append((info, t, f"{path.name} @{t:.1f}s", None))
    if not items_plan:
        raise SystemExit("frames: nothing to grab (route-map shots have no source frames)")

    out_dir = (project_working_dir(project) if project else SHARED_WORKING) / "frames"
    out_dir.mkdir(parents=True, exist_ok=True)
    key = hashlib.sha1(json.dumps([str(i["path"]) + f"@{t}" + json.dumps(shot, sort_keys=True)
                                   for i, t, _, shot in items_plan]).encode()).hexdigest()[:10]
    sheet = out_dir / f"frames_{key}.jpg"
    vertical = all(i.get("orientation") == "vertical" for i, _, _, _ in items_plan)
    tmp = Path(tempfile.mkdtemp(prefix="frames_", dir=out_dir))
    try:
        frames = []
        for k, (info, t, label, shot) in enumerate(items_plan):
            frame = tmp / f"{k:02d}.jpg"
            if save_thumbnail(info, t, 270 if vertical else 480, frame) and shot is not None:
                from PIL import Image
                rect = crop_rect(info, shot, output_format, Image.open(frame).size, t)
                if rect:
                    _dim_outside(frame, rect)
            frames.append((frame, label))
        contact_sheet(frames, sheet, columns=6 if vertical else 4, tile_width=270 if vertical else 480)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    print(json.dumps({"sheet": str(sheet), "frames": len(items_plan)}))
