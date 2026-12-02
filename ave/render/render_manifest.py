"""A record of every render: what was decided, how it was made, and what came out.

Written to projects/<name>/renders/<run id>.manifest.json (decisions, kept; not a cache). The creator
studio stores these in its database and the learning loop compares "techniques" with performance.
"""
import json
import subprocess
from datetime import datetime, timezone

import ave
from ave.ffmpeg_capabilities import chosen_encoder
from ave.process_runner import short_hash
from ave.project_meta import load_meta, project_kind
from ave.render.chapters import build_chapters
from ave.workspace_paths import REPO_ROOT

HOOK_WINDOW_SECONDS = 1.5


def _git_commit():
    try:
        commit = subprocess.run(["git", "-C", str(REPO_ROOT), "rev-parse", "--short", "HEAD"],
                                capture_output=True, text=True, timeout=5).stdout.strip()
        dirty = subprocess.run(["git", "-C", str(REPO_ROOT), "status", "--porcelain", "--", "ave"],
                               capture_output=True, text=True, timeout=5).stdout.strip()
        return f"{commit}{'-dirty' if dirty else ''}" if commit else None
    except (OSError, subprocess.SubprocessError):
        return None


def techniques(job, shots, total, text_events):
    """Editing techniques the learning loop compares, derived from the render (not typed by hand)."""
    count = len(shots) or 1
    audio = job.storyboard.get("audio") or {}
    return {
        "format": job.output_format,
        "kind": project_kind(load_meta(job.project_dir, job.storyboard)),
        "duration_s": round(total, 2),
        "shot_count": len(shots),
        "avg_shot_s": round(total / count, 2),
        "hook_text_in_first_1_5s": any(start < HOOK_WINDOW_SECONDS and role == "title"
                                       for start, _, role, _ in text_events),
        "captions": job.storyboard.get("captions", "none"),
        "audio_mode": audio.get("mode", "original"),
        "music": bool(audio.get("music")),
        "transition": (job.style.get("transitions") or {}).get("type", "cut"),
        "style": job.style.get("name"),
        "map_shots": sum(1 for s in job.storyboard.get("shots", []) if s.get("route")),
        "stabilized_shots": sum(1 for s in shots if s.spec.get("stabilize")),
        "speed_changed_shots": sum(1 for s in shots if abs(s.speed - 1) > 1e-3),
        "keyframed_shots": sum(1 for s in shots if s.spec.get("keyframes")),
        "fit_shots": sum(1 for s in shots if s.spec.get("fit") == "fit"),
        "text_items": len([e for e in text_events if e[2] != "caption"]),
        "chapters": len(chapters(job, shots, total)),
    }


def chapters(job, shots, total):
    """YouTube chapters for this render (see ave/render/chapters.py)."""
    return build_chapters(job.storyboard, [s.start for s in shots], total)


def write_manifest(job, shots, total, text_events, out_path, run_id, render_seconds, check_summary=None,
                   purpose="final", folder=None):
    """purpose: "final" (a full render, kept in projects/<name>/renders/), "test" (a preview, kept with the
    test video in _working/<name>/tests/ so it never counts as a deliverable) or "app" (the version without
    music for the YouTube app, kept in _working/<name>/app/). Only "final" manifests describe the video."""
    storyboard_on_disk = json.loads(job.storyboard_path.read_text())
    manifest = {
        "name": job.name,
        "run_id": run_id,
        "purpose": purpose,
        "rendered_at": datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z"),
        "toolkit": {"version": ave.__version__, "git_commit": _git_commit()},
        "output": {"path": str(out_path), **(check_summary or {})},
        "render": {"format": job.output_format, "size": list(job.size), "fps": job.fps, "codec": job.codec,
                   "encoder": chosen_encoder(), "seconds": round(render_seconds, 1)},
        "storyboard_hash": short_hash(storyboard_on_disk),
        "style": {"name": job.style.get("name"), "hash": short_hash(job.style)},
        "parent": load_meta(job.project_dir, job.storyboard).get("parent"),
        "techniques": techniques(job, shots, total, text_events),
        "chapters": chapters(job, shots, total),
        "shots": [{"index": s.index, "clip": s.info["name"], "in": s.source_in, "length": round(s.length, 3),
                   "speed": s.speed, "route": s.spec.get("route"), "stabilize": s.spec.get("stabilize"),
                   "text": [t.get("text") for t in s.spec.get("text") or []]} for s in shots],
        "storyboard": storyboard_on_disk,
    }
    folder = folder or job.project_dir / "renders"
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / f"{run_id or 'render'}.manifest.json"
    path.write_text(json.dumps(manifest, indent=1, default=str))
    return path
