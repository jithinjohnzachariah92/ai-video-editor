"""Check there is room for a render before encoding starts.

The render plans every shot's segment first (see ave/render/video_segments.py), so the check knows
which segments are already cached and only counts what will really be written: the new segments in
_working/<project>/render/seg/ plus the exported file. Sizes are bounded by the encoder's maximum
bitrate, so the estimate is an upper bound, with fixed headroom for audio, maps and temporary files.
"""
import os
import shutil

from ave.process_runner import log
from ave.workspace_storage import human_size

MAX_BITS_PER_SECOND = {"h264": 65e6, "hevc": 46e6}
HEADROOM_BYTES = 2 * 1024 ** 3


def render_bytes_needed(new_segment_seconds, output_seconds, codec="h264"):
    """Upper bound on the bytes a render writes: segments not yet cached + the export + headroom."""
    rate = MAX_BITS_PER_SECOND.get(codec, MAX_BITS_PER_SECOND["h264"]) / 8
    return int((new_segment_seconds + output_seconds) * rate + HEADROOM_BYTES)


def free_bytes(path):
    """Free space on the volume holding `path` (or its nearest existing parent)."""
    path = os.path.abspath(path)
    while not os.path.exists(path):
        path = os.path.dirname(path)
    return shutil.disk_usage(path).free


def check_render_space(path, new_segment_seconds, output_seconds, codec="h264"):
    """(needed, free); stops the render with a clear message when the disk can't hold it."""
    needed, free = render_bytes_needed(new_segment_seconds, output_seconds, codec), free_bytes(path)
    if free < needed:
        raise SystemExit(
            f"not enough disk space for this render: it writes up to {human_size(needed)} "
            f"({new_segment_seconds:.0f} s of new shots + the {output_seconds:.0f} s export), {human_size(free)} free. "
            "Clear working files of finished projects (studio: Clear, or ave doctor shows sizes per project).")
    log(f"disk: {human_size(free)} free, render writes up to {human_size(needed)}")
    return needed, free
