"""Reading a clip's properties with ffprobe: size (after rotation), fps, HDR, audio, GPS, date."""
import json
import re
from pathlib import Path

from ave.process_runner import run

HDR_TRANSFERS = ("arib-std-b67", "smpte2084")   # HLG (iPhone) and PQ


def probe(path):
    result = run(["ffprobe", "-v", "error", "-print_format", "json", "-show_streams", "-show_format", path],
                 capture=True)
    data = json.loads(result.stdout)
    video = next((s for s in data["streams"] if s["codec_type"] == "video"), None)
    audio = next((s for s in data["streams"] if s["codec_type"] == "audio"), None)
    fmt = data.get("format", {})
    tags = {k.lower(): v for k, v in (fmt.get("tags") or {}).items()}

    info = {"path": str(path), "name": Path(path).name, "duration": float(fmt.get("duration") or 0),
            "has_audio": audio is not None}
    if video:
        info.update(_video_properties(video))
    gps = _gps_from_tags(tags)
    if gps:
        info["gps"] = gps
    info["created"] = tags.get("com.apple.quicktime.creationdate") or tags.get("creation_time")
    return info


def _video_properties(video):
    width, height = video["width"], video["height"]
    rotation = 0
    for side_data in video.get("side_data_list") or []:
        if "rotation" in side_data:
            rotation = int(float(side_data["rotation"]))
    if "rotate" in (video.get("tags") or {}):
        rotation = int(video["tags"]["rotate"])
    if abs(rotation) % 180 == 90:
        width, height = height, width
    num, den = (video.get("avg_frame_rate") or "30/1").split("/")
    fps = float(num) / float(den) if float(den) else 30.0
    transfer = video.get("color_transfer")
    return {"width": width, "height": height, "fps": round(fps, 3), "codec": video.get("codec_name"),
            "transfer": transfer, "primaries": video.get("color_primaries"),
            "orientation": "vertical" if height > width else "landscape",
            "hdr": transfer in HDR_TRANSFERS}


def _gps_from_tags(tags):
    location = tags.get("com.apple.quicktime.location.iso6709") or tags.get("location")
    if not location:
        return None
    match = re.match(r"([+-]\d+\.\d+)([+-]\d+\.\d+)", location)
    return [float(match.group(1)), float(match.group(2))] if match else None
