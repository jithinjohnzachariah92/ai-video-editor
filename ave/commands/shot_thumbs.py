"""`ave shot-thumbs <project>` - one small picture per shot, showing what the render keeps, for the studio's
storyboard. Prints JSON: {"shots": [{"shot": 1, "kind": "clip"|"map", "path": ..., "at": seconds}]}.

Each picture is the frame at the middle of the part of the clip the shot uses, cropped exactly as the render
crops it there (the project's frame from crop_x / crop_y / zoom, or a keyframed camera's position at that
moment; same code as `ave frames`). Pictures are cached by everything that changes them (clip, times, crop,
keyframes, fit, format), so after an edit only the changed shots are made again. Route-map shots have none.
"""
import hashlib
import json
from concurrent.futures import ThreadPoolExecutor

from ave.clip_files import resolve_clip
from ave.commands.frames import crop_rect
from ave.media_probe import probe
from ave.render.storyboard_job import load_render_job
from ave.video.thumbnails import save_thumbnail
from ave.workspace_paths import project_working_dir

HELP = "a small picture per shot, cropped as the render keeps it (for the studio's storyboard)"
QUIET = True
GRAB_WIDTH = 960
THUMB_WIDTH = {"vertical": 180, "square": 240, "landscape": 320}
CACHE_VERSION = 1
WORKERS = 4


def add_parser(subparsers):
    p = subparsers.add_parser("shot-thumbs", help=HELP, description=__doc__,
                              formatter_class=__import__("argparse").RawDescriptionHelpFormatter)
    p.add_argument("project")
    p.set_defaults(run=run_command)


def shot_key(shot, output_format, clip_path, clip_mtime):
    relevant = {k: shot.get(k) for k in ("clip", "in", "dur", "speed", "crop_x", "crop_y", "zoom", "fit", "keyframes")}
    payload = json.dumps([CACHE_VERSION, output_format, str(clip_path), clip_mtime, relevant], sort_keys=True)
    return hashlib.sha1(payload.encode()).hexdigest()[:16]


def middle_time(shot, duration):
    start = float(shot.get("in", 0))
    length = float(shot.get("dur", max(duration - start, 0.1)))
    return min(start + length / 2, max(duration - 0.05, 0.0))


def _make(info, shot, output_format, at, out_path, tmp_path):
    from PIL import Image
    if not save_thumbnail(info, at, GRAB_WIDTH, tmp_path):
        return False
    image = Image.open(tmp_path).convert("RGB")
    rect = crop_rect(info, shot, output_format, image.size, at)
    if rect:
        image = image.crop(rect)
    width = THUMB_WIDTH.get(output_format, 240)
    image = image.resize((width, max(1, round(image.height * width / image.width))), Image.LANCZOS)
    image.save(out_path, quality=85)
    tmp_path.unlink(missing_ok=True)
    return True


def shot_thumbnails(project):
    job = load_render_job(project)
    folder = project_working_dir(job.project_dir.name) / "shot_thumbs"
    folder.mkdir(parents=True, exist_ok=True)
    results, work = [], []
    for number, shot in enumerate(job.storyboard.get("shots", []), start=1):
        if not shot.get("clip"):
            results.append({"shot": number, "kind": "map", "path": None, "at": None})
            continue
        try:
            path = resolve_clip(shot["clip"], job.project_dir, job.source_dir)
            info = probe(path)
        except SystemExit as error:
            results.append({"shot": number, "kind": "clip", "path": None, "at": None, "problem": str(error)})
            continue
        at = middle_time(shot, info["duration"])
        out = folder / f"{shot_key(shot, job.output_format, path, path.stat().st_mtime)}.jpg"
        entry = {"shot": number, "kind": "clip", "path": str(out), "at": round(at, 2)}
        results.append(entry)
        if not out.exists():
            work.append((entry, info, shot, at, out))

    def build(item):
        entry, info, shot, at, out = item
        if not _make(info, shot, job.output_format, at, out, out.with_suffix(".grab.jpg")):
            entry["path"], entry["problem"] = None, "couldn't read a frame there"

    with ThreadPoolExecutor(max_workers=WORKERS) as pool:
        list(pool.map(build, work))
    return {"format": job.output_format, "made": len(work), "shots": results}


def run_command(args):
    print(json.dumps(shot_thumbnails(args.project)))
