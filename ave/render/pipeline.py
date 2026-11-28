"""Run the render stages in order: storyboard -> route maps -> timeline -> text -> video (plan segments,
disk check, encode new ones; signature composited into the last shots) -> audio -> export.

Each stage reports stage_started / stage_finished events (see ave/run_events.py) so a UI can follow it.
"""
import time
from dataclasses import dataclass
from pathlib import Path

from ave import run_events
from ave.ffmpeg_capabilities import chosen_encoder
from ave.process_runner import log
from ave.render.audio_track import build_audio_track
from ave.render.export import export_video
from ave.render.route_clips import prepare_route_clips
from ave.render.storyboard_job import RenderJob, load_render_job
from ave.render.text_events import collect_text_events
from ave.render.timeline import TimelineShot, build_timeline
from ave.render.video_segments import render_video_segments
from ave.video.signature_animation import prepare_signature


@dataclass
class RenderResult:
    job: RenderJob
    shots: list[TimelineShot]
    total_seconds: float
    text_events: list
    output: Path
    render_seconds: float


def render_storyboard(storyboard_arg, out_path=None, prune_cache=True):
    started = time.time()
    job = load_render_job(storyboard_arg) if not isinstance(storyboard_arg, RenderJob) else storyboard_arg
    with run_events.stage("route_maps"):
        prepare_route_clips(job)
    with run_events.stage("timeline"):
        shots, total = build_timeline(job)
    width, height = job.size
    log(f"{job.name}: {len(shots)} shots, {total:.1f}s, {job.output_format} {width}x{height} "
        f"@ {job.fps}fps, encoder {chosen_encoder()}")
    run_events.emit("timeline", project=job.name, shots=len(shots), seconds=round(total, 2),
                    format=job.output_format, width=width, height=height, fps=job.fps, encoder=chosen_encoder())
    with run_events.stage("text"):
        events = collect_text_events(job, shots, total)
    with run_events.stage("signature"):
        signature = prepare_signature(job, total)
    with run_events.stage("video", shots=len(shots)):
        segments = render_video_segments(job, shots, events, signature)
    with run_events.stage("audio"):
        audio = build_audio_track(job, shots, total)
    with run_events.stage("export"):
        out = export_video(job, segments, audio, out_path, prune=prune_cache)
    log(f"exported: {out}")
    run_events.emit("output", kind="video", path=str(out))
    return RenderResult(job, shots, total, events, out, time.time() - started)
