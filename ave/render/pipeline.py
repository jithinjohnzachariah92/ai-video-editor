"""Run the render stages in order: storyboard -> route maps -> timeline -> text -> video -> audio -> export."""
from ave.ffmpeg_capabilities import chosen_encoder
from ave.process_runner import log
from ave.render.audio_track import build_audio_track
from ave.render.export import export_video
from ave.render.route_clips import prepare_route_clips
from ave.render.storyboard_job import load_render_job
from ave.render.text_events import collect_text_events
from ave.render.timeline import build_timeline
from ave.render.video_segments import render_video_segments


def render_storyboard(storyboard_arg, out_path=None):
    job = load_render_job(storyboard_arg)
    prepare_route_clips(job)
    shots, total = build_timeline(job)
    width, height = job.size
    log(f"{job.name}: {len(shots)} shots, {total:.1f}s, {job.output_format} {width}x{height} "
        f"@ {job.fps}fps, encoder {chosen_encoder()}")
    events = collect_text_events(job, shots, total)
    segments = render_video_segments(job, shots, events)
    audio = build_audio_track(job, shots, total)
    out = export_video(job, segments, audio, out_path)
    log(f"exported: {out}")
    return out
