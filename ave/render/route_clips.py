"""Render the storyboard's animated map shots ("route": {...}) into silent clips, cached.

Runs before the timeline: each route shot gets a "clip" pointing at its rendered map video, so
every later stage (timing, text, fades, export) treats it exactly like footage.
Cache key = everything that changes the picture: the shot, the routed journey, size, fps, encoder.
"""
import time

from ave import run_events

from ave.ffmpeg_capabilities import video_encoder_args
from ave.maps.journey import build_journey
from ave.maps.map_features import build_layers
from ave.maps.osm_download import osm_area
from ave.maps.route_animation import RENDER_VERSION, render_route_clip
from ave.process_runner import log, short_hash
from ave.workspace_paths import FONTS


def prepare_route_clips(job):
    route_shots = [shot for shot in job.storyboard.get("shots", []) if shot.get("route")]
    if not route_shots:
        return
    maps_dir = job.maps_dir
    maps_dir.mkdir(parents=True, exist_ok=True)
    journey = build_journey(job.storyboard, maps_dir, osm_area)
    journey_key = [(l.mode, l.points, l.spec) for l in journey.legs]
    encoder_args = video_encoder_args(job.codec)
    layers = None
    for number, shot in enumerate(route_shots, 1):
        if "dur" not in shot:
            raise SystemExit("route shots need a \"dur\" (seconds)")
        frames = max(1, round(float(shot["dur"]) * job.fps))
        key = short_hash([RENDER_VERSION, shot["route"], journey_key, job.size, job.fps, frames, encoder_args])
        out = maps_dir / f"route_{key}.mp4"
        shot["clip"], shot["in"] = str(out), 0
        if out.exists():
            continue
        if layers is None:
            layers = build_layers(osm_area(journey.area))
        name = "overview" if shot["route"].get("overview") else f"to {shot['route'].get('to')}"
        started = time.time()
        run_events.emit("map_clip_started", number=number, total=len(route_shots), name=name, frames=frames)
        render_route_clip(journey, layers, shot["route"], frames, job.fps, job.size, encoder_args, FONTS, out)
        log(f"map {number}/{len(route_shots)} {name}: {frames} frames in {time.time() - started:.0f}s")
        run_events.emit("map_clip_finished", number=number, total=len(route_shots), name=name,
                        seconds=round(time.time() - started, 2))
    _remove_stale_clips(maps_dir, {shot["clip"] for shot in route_shots})


def _remove_stale_clips(maps_dir, keep):
    for old in maps_dir.glob("route_*.mp4"):
        if str(old) not in keep:
            old.unlink(missing_ok=True)
