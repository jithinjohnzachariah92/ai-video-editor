"""Where things live.

Code (this repo) and the media workspace are separate on purpose: footage, renders, models,
fonts and caches never go into the repo or an iCloud-synced Documents folder.
Media workspace default: ~/Movies/AI Video Editor (override with the AVE_HOME env var).
"""
import os
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
BUILTIN_STYLES = REPO_ROOT / "styles"

MEDIA_HOME = Path(os.environ.get("AVE_HOME", Path.home() / "Movies" / "AI Video Editor")).expanduser()
RAW_FOOTAGE = MEDIA_HOME / "raw footage"
REFERENCE = MEDIA_HOME / "reference"
EXPORT = MEDIA_HOME / "export"
PROJECTS = MEDIA_HOME / "projects"
USER_STYLES = MEDIA_HOME / "styles"
MODELS = MEDIA_HOME / "models"
FONTS = MEDIA_HOME / "fonts"
MUSIC = MEDIA_HOME / "music"
MAP_DATA = MEDIA_HOME / "maps"               # cached OpenStreetMap downloads
CLIP_LIBRARY = PROJECTS / "_library"          # scan output: clips.json, contact sheets
TRANSCRIPTS = CLIP_LIBRARY / "_transcripts"   # cached Whisper word timings

# Every export is 4K in one of these frames.
OUTPUT_SIZES = {"landscape": (3840, 2160), "vertical": (2160, 3840), "square": (2160, 2160)}

AUDIO_SAMPLE_RATE = 48000
VIDEO_EXTENSIONS = {".mov", ".mp4", ".m4v", ".mkv", ".avi", ".mts", ".webm"}
