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
PLAYBOOK = MEDIA_HOME / "playbook"          # the creator's rules for their videos (ave/playbook.py)
EVALS = MEDIA_HOME / "evals"                # frozen approved videos to check changes against (ave/evals.py)

# Everything regenerable lives in _working/: delete it and you lose time, never work.
#   _working/<project>/render/   4K shot segments, audio, concat list
#   _working/<project>/maps/     route-map clips and routed legs
#   _working/_shared/...         caches keyed by footage, reused across projects
WORKING = MEDIA_HOME / "_working"
SHARED_WORKING = WORKING / "_shared"
CLIP_LIBRARY = SHARED_WORKING / "scans"              # scan output: clips.json, contact sheets, thumbs
TRANSCRIPTS = SHARED_WORKING / "transcripts"         # cached Whisper word timings
REFERENCE_FRAMES = SHARED_WORKING / "reference_frames"
MAP_DATA = SHARED_WORKING / "map_data"               # cached OpenStreetMap downloads


def project_working_dir(project_name):
    """_working/<project>/ for one project (same name as its folder in projects/)."""
    return WORKING / project_name

# Every export is 4K in one of these frames.
OUTPUT_SIZES = {"landscape": (3840, 2160), "vertical": (2160, 3840), "square": (2160, 2160)}

AUDIO_SAMPLE_RATE = 48000
VIDEO_EXTENSIONS = {".mov", ".mp4", ".m4v", ".mkv", ".avi", ".mts", ".webm"}
