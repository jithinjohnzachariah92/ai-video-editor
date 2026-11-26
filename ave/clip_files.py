"""Finding video clips on disk."""
from pathlib import Path

from ave.workspace_paths import MEDIA_HOME, RAW_FOOTAGE, VIDEO_EXTENSIONS


def videos_in(folder):
    """All video files under `folder` (recursive), sorted, skipping hidden files."""
    return sorted(p for p in Path(folder).rglob("*")
                  if p.suffix.lower() in VIDEO_EXTENSIONS and not p.name.startswith("."))


def resolve_clip(name, project_dir=None, source_dir=None):
    """Find a clip by absolute path, relative path, or bare name (case-insensitive stem match)."""
    path = Path(name).expanduser()
    if path.is_absolute() and path.exists():
        return path
    for base in (source_dir, project_dir, RAW_FOOTAGE, MEDIA_HOME):
        if base and (Path(base) / name).exists():
            return Path(base) / name
    stem = Path(name).stem.lower()
    for base in (source_dir, RAW_FOOTAGE):
        if base and Path(base).exists():
            for video in videos_in(base):
                if video.stem.lower() == stem:
                    return video
    raise SystemExit(f"clip not found: {name}")
