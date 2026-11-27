"""Join the video segments and the soundtrack into the final MP4 (no re-encode), then tidy the cache.

Metadata is stripped (-map_metadata -1) so exports never carry the iPhone's GPS location.
"""
from pathlib import Path

from ave.process_runner import remove_file, run
from ave.workspace_paths import EXPORT


def export_video(job, segment_paths, audio_path, out_path=None, prune=True):
    """Join segments + audio into the output. `prune` removes cached segments the render no longer uses
    (off for test renders, which use only part of the storyboard)."""
    EXPORT.mkdir(exist_ok=True)
    out = Path(out_path).expanduser() if out_path else EXPORT / f"{job.name}.mp4"
    concat_list = job.cache_dir / "concat.txt"
    concat_list.write_text("".join(f"file 'seg/{p.name}'\n" for p in segment_paths))
    run(["ffmpeg", "-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", concat_list, "-i", audio_path,
         "-map", "0:v", "-map", "1:a", "-map_metadata", "-1", "-c", "copy", "-shortest",
         "-movflags", "+faststart", out])
    if prune:
        _remove_stale_segments(job, segment_paths)
    return out


def _remove_stale_segments(job, current):
    keep = {p.name for p in current}
    for old in job.segments_dir.glob("*_*.mp4"):
        if old.name not in keep:
            remove_file(old)
