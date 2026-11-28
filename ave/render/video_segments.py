"""Render each shot into its own 4K video segment (no audio), cached by a hash of its settings.

Re-running a render after a small storyboard change only re-renders the shots that changed.
A segment is written to a temp name and renamed when complete, so an interrupted render
never leaves a broken file in the cache. Shots with "stabilize" get a cached shake analysis first.
"""
import time
from dataclasses import dataclass
from pathlib import Path

from ave import run_events
from ave.disk_space import check_render_space
from ave.ffmpeg_capabilities import ffmpeg_has, video_encoder_args
from ave.process_runner import log, remove_file, run, short_hash
from ave.style_sheets import deep_merge
from ave.text.ass_subtitle_format import ass_header, write_ass_window
from ave.video.frame_fitting import frame_filtergraph, region_filtergraph
from ave.video.keyframe_motion import camera_move
from ave.video.stabilization import detect_filter, stabilize_settings, transform_filter
from ave.workspace_paths import FONTS, OUTPUT_SIZES


def shot_fades(shot, shot_count, storyboard, dip_seconds):
    """(fade_in, fade_out) seconds. First/last shots use the storyboard's fade_in/fade_out;
    shots in between use the style's dip-to-black length (0 for straight cuts).
    A shot's own fade_in/fade_out always wins."""
    is_first, is_last = shot.index == 0, shot.index == shot_count - 1
    default_in = float(storyboard.get("fade_in", 0)) if is_first else dip_seconds
    default_out = float(storyboard.get("fade_out", 0)) if is_last else dip_seconds
    return float(shot.spec.get("fade_in", default_in)), float(shot.spec.get("fade_out", default_out))


def shot_camera_move(job, shot):
    """The shot's keyframed camera move, or None. Invalid keyframes stop the render with the reason."""
    out_w, out_h = OUTPUT_SIZES[job.output_format]
    try:
        return camera_move(shot.info, out_w, out_h, shot.spec, shot.length)
    except ValueError as error:
        raise SystemExit(f"shot {shot.index + 1} ({shot.info['name']}): {error}") from None


def framed_filtergraph(job, shot):
    """Source -> framed, graded picture (the part stabilisation analyses).
    Static shots come out at 4K; keyframed shots as the cropped source region (moved later)."""
    grade = deep_merge(job.style.get("grade", {}), shot.spec.get("grade"))
    move = shot_camera_move(job, shot)
    if move:
        return region_filtergraph(shot.info, move.region, grade)
    return frame_filtergraph(shot.info, job.output_format, shot.spec, grade)


def segment_filtergraph(job, shot, shot_count, dip_seconds, transforms_name=None):
    graph = framed_filtergraph(job, shot)
    if transforms_name:
        graph += "," + transform_filter(transforms_name, stabilize_settings(shot.spec.get("stabilize")))
    if abs(shot.speed - 1) > 1e-3:
        graph += f",setpts=PTS/{shot.speed}"
    graph += f",fps={job.fps}"
    move = shot_camera_move(job, shot)
    if move:  # after fps: the move's clock is output frame index / fps
        graph += "," + move.filtergraph(job.fps, *OUTPUT_SIZES[job.output_format])
    fade_in, fade_out = shot_fades(shot, shot_count, job.storyboard, dip_seconds)
    if fade_in > 0:
        graph += f",fade=t=in:st=0:d={fade_in:.2f}"
    if fade_out > 0:
        graph += f",fade=t=out:st={max(0, shot.length - fade_out):.3f}:d={fade_out:.2f}"
    return graph


@dataclass
class SegmentPlan:
    """One shot's 4K segment: how to encode it and where it lands (cached when `out` exists).
    `overlay` = (path, offset_seconds) of a transparent animation composited over the shot, or None."""
    shot: object
    graph: str
    out: Path
    overlay: tuple = None

    @property
    def cached(self):
        return self.out.exists()

    def ffmpeg_args(self):
        """Inputs + filter arguments for this segment's ffmpeg command."""
        args = _source_input_args(self.shot)
        if not self.overlay:
            return args + ["-vf", self.graph]
        path, offset = self.overlay
        if offset < 0:                       # shot starts after the animation began: skip into it
            args += ["-ss", f"{-offset:.3f}", "-i", str(path)]
            shift = 0.0
        else:
            args += ["-i", str(path)]
            shift = offset
        graph = (f"[0:v]{self.graph}[base];[1:v]format=rgba,setpts=PTS-STARTPTS+{shift:.3f}/TB[art];"
                 f"[base][art]overlay=0:0:eof_action=pass:format=auto,format=yuv420p[v]")
        return args + ["-filter_complex", graph, "-map", "[v]"]


def signature_overlay(signature, shot):
    """(path, offset) when the signature animation overlaps this shot, else None."""
    if not signature:
        return None
    if shot.start + shot.length <= signature.start or shot.start >= signature.start + signature.duration:
        return None
    return signature.path, signature.start - shot.start


def plan_segments(job, shots, text_events, signature=None):
    """Every shot's segment, with its cache key computed up front, so the caller knows what is new.
    Runs stabilisation analysis (cached, small) because its result is part of the picture."""
    job.segments_dir.mkdir(parents=True, exist_ok=True)
    transitions = job.style.get("transitions", {})
    dip = float(transitions.get("dip_sec", 0.12)) if transitions.get("type") == "dip" else 0.0
    header = ass_header(job.style, job.output_format)
    fonts_dir = str(FONTS).replace("'", "")
    encoder_args = video_encoder_args(job.codec)
    plans, transforms_used = [], set()
    for shot in shots:
        transforms_name = _shake_analysis(job, shot)
        if transforms_name:
            transforms_used.add(transforms_name)
        graph = segment_filtergraph(job, shot, len(shots), dip, transforms_name)
        ass_name = f"s{shot.index:03d}.ass"
        ass_path = job.segments_dir / ass_name
        has_text = write_ass_window(ass_path, header, text_events, shot.start, shot.start + shot.length)
        if has_text:
            graph += f",subtitles=filename={ass_name}:fontsdir='{fonts_dir}'"
        overlay = signature_overlay(signature, shot)
        cache_key = short_hash([graph, ass_path.read_text() if has_text else "", shot.source_in,
                                shot.frames, shot.info["path"], encoder_args,
                                [overlay[0].name, round(overlay[1], 3)] if overlay else None])
        plans.append(SegmentPlan(shot, graph, job.segments_dir / f"{shot.index:03d}_{cache_key}.mp4", overlay))
    for old in job.segments_dir.glob("stab_*.trf"):
        if old.name not in transforms_used:
            remove_file(old)
    return plans


def render_video_segments(job, shots, text_events, signature=None):
    plans = plan_segments(job, shots, text_events, signature)
    new_seconds = sum(p.shot.length for p in plans if not p.cached)
    needed, free = check_render_space(job.working_dir, new_seconds, sum(p.shot.length for p in plans), job.codec)
    run_events.emit("disk_check", needed_bytes=needed, free_bytes=free, new_seconds=round(new_seconds, 2),
                    cached_shots=sum(1 for p in plans if p.cached))
    encoder_args = video_encoder_args(job.codec)
    for plan in plans:
        shot = plan.shot
        label = f"[{shot.index + 1}/{len(shots)}] {shot.info['name']}"
        shot_event = {"index": shot.index, "total": len(shots), "clip": shot.info["name"],
                      "length": round(shot.length, 3)}
        if plan.cached:
            log(f"{label} cached")
            run_events.emit("shot_finished", **shot_event, cached=True, seconds=0)
            continue
        log(f"{label} in={shot.source_in} {shot.length:.2f}s")
        run_events.emit("shot_started", **shot_event, source_in=shot.source_in)
        shot_started = time.time()
        tmp = plan.out.with_suffix(".tmp.mp4")
        run(["ffmpeg", "-y", "-v", "error"] + plan.ffmpeg_args() + ["-frames:v", str(shot.frames),
             "-an", "-map_metadata", "-1"] + encoder_args + ["-r", str(job.fps), tmp.name], cwd=job.segments_dir)
        tmp.rename(plan.out)
        run_events.emit("shot_finished", **shot_event, cached=False, seconds=round(time.time() - shot_started, 2))
    return [p.out for p in plans]


def _source_input_args(shot):
    return ["-ss", f"{shot.source_in:.3f}", "-t", f"{shot.source_duration + 0.5:.3f}", "-i", shot.info["path"]]


def _shake_analysis(job, shot):
    """Name of the cached vidstab transforms file for a "stabilize" shot (None when not stabilised)."""
    if not stabilize_settings(shot.spec.get("stabilize")):
        return None
    if not ffmpeg_has("filters", "vidstabdetect"):
        log(f"[{shot.index + 1}] stabilize skipped: this ffmpeg has no vidstab (install ffmpeg-full)")
        run_events.emit("warning", index=shot.index, message="stabilize skipped: ffmpeg has no vidstab")
        return None
    framed = framed_filtergraph(job, shot)
    name = f"stab_{short_hash([shot.info['path'], shot.source_in, shot.frames, framed])}.trf"
    if (job.segments_dir / name).exists():
        return name
    log(f"[{shot.index + 1}] analysing camera shake in {shot.info['name']}")
    run_events.emit("stabilize_analysis", index=shot.index, clip=shot.info["name"])
    tmp = f"tmp_{name}"
    run(["ffmpeg", "-y", "-v", "error"] + _source_input_args(shot)
        + ["-vf", f"{framed},{detect_filter(tmp)}", "-frames:v", str(shot.frames), "-an", "-f", "null", "-"],
        cwd=job.segments_dir)
    (job.segments_dir / tmp).rename(job.segments_dir / name)
    return name
