"""What the installed ffmpeg can do, and the encoder settings used for 4K exports.

On macOS the Apple hardware encoder (VideoToolbox) is used when available; elsewhere libx264.
Override with AVE_ENCODER (e.g. libx264) and AVE_PRESET (libx264 preset).
"""
import os
import platform
import re

from ave.process_runner import run

_capability_cache = {}


def ffmpeg_has(kind, name):
    """kind: 'filters' or 'encoders'. True if ffmpeg lists `name`."""
    key = (kind, name)
    if key not in _capability_cache:
        out = run(["ffmpeg", "-hide_banner", f"-{kind}"], capture=True, check=False).stdout.decode()
        _capability_cache[key] = re.search(rf"\s{re.escape(name)}\s", out) is not None
    return _capability_cache[key]


def _is_mac():
    return platform.system() == "Darwin"


def chosen_encoder():
    forced = os.environ.get("AVE_ENCODER")
    if forced:
        return forced
    if _is_mac() and ffmpeg_has("encoders", "h264_videotoolbox"):
        return "h264_videotoolbox"
    return "libx264"


def video_encoder_args(codec="h264"):
    """ffmpeg output arguments for one 4K segment (bitrate sized for YouTube 4K)."""
    if codec == "hevc" and _is_mac() and ffmpeg_has("encoders", "hevc_videotoolbox"):
        args = ["-c:v", "hevc_videotoolbox", "-b:v", "35M", "-tag:v", "hvc1", "-allow_sw", "1"]
    elif chosen_encoder() == "h264_videotoolbox":
        args = ["-c:v", "h264_videotoolbox", "-b:v", "50M", "-maxrate", "65M", "-bufsize", "100M",
                "-profile:v", "high", "-allow_sw", "1"]
    else:
        args = ["-c:v", "libx264", "-preset", os.environ.get("AVE_PRESET", "medium"), "-crf", "18",
                "-maxrate", "60M", "-bufsize", "120M", "-profile:v", "high", "-level", "5.1"]
    return args + ["-pix_fmt", "yuv420p", "-colorspace", "bt709", "-color_primaries", "bt709",
                   "-color_trc", "bt709", "-color_range", "tv"]
