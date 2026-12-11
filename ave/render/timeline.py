"""Lay the shots out on the output timeline.

Each shot's length is a whole number of frames, and audio uses exactly the same length,
so picture and sound can't drift apart over a long video.
"""
from dataclasses import dataclass

from ave.clip_files import resolve_clip
from ave.media_probe import probe


@dataclass
class TimelineShot:
    index: int
    spec: dict            # the shot as written in the storyboard
    info: dict            # probe() result for the source clip
    source_in: float      # seconds into the source clip
    source_duration: float
    speed: float
    frames: int
    start: float          # seconds on the output timeline
    length: float         # seconds on the output timeline (frames / fps)


def build_timeline(job, timing_only=False):
    """With timing_only, a map shot not rendered yet ("route" without "clip") is timed from its "dur", which is
    exactly what prepare_route_clips renders, so cuts can be planned without drawing any map."""
    shots, cursor = [], 0.0
    for index, spec in enumerate(job.storyboard["shots"]):
        if timing_only and spec.get("route") and "clip" not in spec:
            frames = max(1, round(float(spec["dur"]) * job.fps))
            info = {"duration": float("inf"), "has_audio": False, "route": True}
            shots.append(TimelineShot(index, spec, info, 0.0, float(spec["dur"]), 1.0, frames, cursor, frames / job.fps))
            cursor += frames / job.fps
            continue
        info = probe(resolve_clip(spec["clip"], job.project_dir, job.source_dir))
        source_in = float(spec.get("in", 0))
        available = info["duration"] - source_in
        source_duration = min(float(spec.get("dur", available)), available)
        speed = float(spec.get("speed", 1.0))
        frames = max(1, round(source_duration / speed * job.fps))
        shots.append(TimelineShot(index, spec, info, source_in, source_duration, speed, frames,
                                  cursor, frames / job.fps))
        cursor += frames / job.fps
    return shots, cursor
