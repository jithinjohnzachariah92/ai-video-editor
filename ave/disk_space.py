"""Check there is room for a render before starting it.

A render writes every shot as a 4K segment into _working/<project>/render/, then joins them into the
export, so the peak need is about twice the output size, plus headroom. The output size is bounded by
the encoder's maximum bitrate. Cached segments from an earlier render of the same shots are reused,
so this is an upper bound; AVE_SKIP_SPACE_CHECK=1 skips it.
"""
import os
import shutil

from ave.process_runner import log
from ave.workspace_storage import human_size

MAX_BITS_PER_SECOND = {"h264": 65e6, "hevc": 46e6}
HEADROOM_BYTES = 2 * 1024 ** 3


def render_bytes_needed(seconds, codec="h264"):
    output = seconds * MAX_BITS_PER_SECOND.get(codec, MAX_BITS_PER_SECOND["h264"]) / 8
    return int(2 * output + HEADROOM_BYTES)


def free_bytes(path):
    """Free space on the volume holding `path` (or its nearest existing parent)."""
    path = os.path.abspath(path)
    while not os.path.exists(path):
        path = os.path.dirname(path)
    return shutil.disk_usage(path).free


def check_render_space(path, seconds, codec="h264"):
    """(needed, free); stops the render with a clear message when the disk is too full."""
    needed, free = render_bytes_needed(seconds, codec), free_bytes(path)
    if free < needed and os.environ.get("AVE_SKIP_SPACE_CHECK") != "1":
        raise SystemExit(
            f"not enough disk space for this render: needs up to {human_size(needed)}, {human_size(free)} free. "
            "Clear working files of finished projects (studio: Clear, or delete _working/<project>), "
            "or set AVE_SKIP_SPACE_CHECK=1 if most shots are already cached.")
    log(f"disk: {human_size(free)} free, render needs up to {human_size(needed)}")
    return needed, free
