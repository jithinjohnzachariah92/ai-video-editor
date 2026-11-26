"""Grab one SDR still from a clip (for contact sheets and frame checks)."""
from pathlib import Path

from ave.process_runner import run
from ave.video.hdr_tonemap import tonemap_filters


def save_thumbnail(info, at_seconds, width, out_path):
    filters = f"scale={width}:-2," + ",".join(tonemap_filters(info) + ["format=yuvj420p"])
    run(["ffmpeg", "-y", "-v", "error", "-ss", f"{at_seconds:.2f}", "-i", info["path"], "-frames:v", "1",
         "-vf", filters, "-q:v", "3", out_path], check=False)
    return Path(out_path).exists()
