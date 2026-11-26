"""Disk use per project, and moving caches from the old layout into _working/.

Old layout (before _working/)              New layout
  projects/<name>/cache/maps/          ->   _working/<name>/maps/
  projects/<name>/cache/               ->   _working/<name>/render/
  projects/_library/_transcripts/      ->   _working/_shared/transcripts/
  projects/_library/<footage folder>/  ->   _working/_shared/scans/<footage folder>/
  reference/.frames/                   ->   _working/_shared/reference_frames/
  maps/                                ->   _working/_shared/map_data/

Every function takes the media workspace root, so it can be tested on a temporary folder.
"""
import shutil
from pathlib import Path

from ave.workspace_paths import MEDIA_HOME

SHARED = "_shared"


def working_root(home=MEDIA_HOME):
    return Path(home) / "_working"


def folder_size(path):
    path = Path(path)
    if not path.exists():
        return 0
    if path.is_file():
        return path.stat().st_size
    return sum(f.stat().st_size for f in path.rglob("*") if f.is_file() and not f.is_symlink())


def human_size(n):
    for unit in ("B", "KB", "MB", "GB"):
        if n < 1024 or unit == "GB":
            return f"{n:.0f} {unit}" if unit in ("B", "KB") else f"{n:.1f} {unit}"
        n /= 1024


def working_usage(home=MEDIA_HOME):
    """[(folder name, bytes)] for every project folder in _working/ plus _shared, largest first."""
    root = working_root(home)
    if not root.exists():
        return []
    rows = [(p.name, folder_size(p)) for p in root.iterdir() if p.is_dir()]
    return sorted(rows, key=lambda row: -row[1])


def legacy_moves(home=MEDIA_HOME):
    """(source, destination) pairs for caches still in the old layout. Order matters: nested first."""
    home = Path(home)
    working, shared = working_root(home), working_root(home) / SHARED
    projects, library = home / "projects", home / "projects" / "_library"
    moves = []
    if projects.exists():
        for project in sorted(p for p in projects.iterdir() if p.is_dir() and not p.name.startswith("_")):
            cache = project / "cache"
            if (cache / "maps").exists():
                moves.append((cache / "maps", working / project.name / "maps"))
            if cache.exists():
                moves.append((cache, working / project.name / "render"))
    if (library / "_transcripts").exists():
        moves.append((library / "_transcripts", shared / "transcripts"))
    if library.exists():
        for folder in sorted(p for p in library.iterdir() if p.is_dir() and not p.name.startswith("_")):
            moves.append((folder, shared / "scans" / folder.name))
    if (home / "reference" / ".frames").exists():
        moves.append((home / "reference" / ".frames", shared / "reference_frames"))
    if (home / "maps").exists():
        moves.append((home / "maps", shared / "map_data"))
    return moves


def _merge_move(src, dst, skipped):
    """Move src to dst. If dst exists, move children across; existing destination files win."""
    if not dst.exists():
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.move(str(src), str(dst))
        return
    if src.is_dir() and dst.is_dir():
        for child in list(src.iterdir()):
            _merge_move(child, dst / child.name, skipped)
        _remove_if_empty(src)
    else:
        skipped.append(src)


def _remove_if_empty(path):
    leftovers = [p for p in path.iterdir() if p.name != ".DS_Store"] if path.exists() else []
    if path.exists() and not leftovers:
        shutil.rmtree(path, ignore_errors=True)


def migrate(home=MEDIA_HOME, dry_run=False):
    """Move old-layout caches into _working/. Returns (moved pairs, skipped files). Idempotent."""
    moves, skipped = legacy_moves(home), []
    if dry_run:
        return moves, skipped
    for src, dst in moves:
        if src.exists():
            _merge_move(src, dst, skipped)
    library = Path(home) / "projects" / "_library"
    if library.exists():
        _remove_if_empty(library)
    return moves, skipped
