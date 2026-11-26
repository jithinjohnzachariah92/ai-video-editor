"""Style sheets: fonts, caption look, grade, pacing, audio targets.

Lookup order for a style name: media workspace styles/ (your own) -> repo styles/ (built-in).
Missing keys fall back to DEFAULT_STYLE. Sizes are % of the frame's short side, y is % from the top.
"""
import json
from pathlib import Path

from ave.process_runner import log
from ave.workspace_paths import BUILTIN_STYLES, USER_STYLES

DEFAULT_STYLE = {
    "name": "default",
    "grade": {"saturation": 1.12, "contrast": 1.04, "warmth": 0.0},
    "pacing": {"avg_shot_sec": 2.0},
    "title": {"font": "Poppins", "bold": True, "size": 11.0, "color": "#FFFFFF", "outline": 0.35,
              "outline_color": "#000000", "shadow": 0.2, "y": 18, "uppercase": True, "fade_ms": 200},
    "subtitle": {"font": "Poppins", "bold": False, "size": 6.5, "color": "#FFFFFF", "outline": 0.3,
                 "y": 25, "fade_ms": 200},
    "label": {"font": "Poppins", "bold": True, "size": 6.0, "color": "#FFFFFF", "box": True,
              "box_color": "#000000A0", "box_pad": 1.0, "y": 85, "fade_ms": 150},
    "caption": {"font": "Poppins", "bold": True, "size": 9.5, "color": "#FFFFFF", "highlight": "#FFD54A",
                "outline": 0.45, "outline_color": "#000000", "shadow": 0.2, "y": 68, "uppercase": True,
                "words_per_chunk": 3, "mode": "highlight"},
    "audio": {"target_lufs": -14.0, "music_db": -18.0, "original_db": 0.0},
    "transitions": {"type": "cut", "dip_sec": 0.12},
}


def deep_merge(base, override):
    """Copy of `base` with `override` applied recursively (dicts merge, other values replace)."""
    merged = json.loads(json.dumps(base))
    for key, value in (override or {}).items():
        if isinstance(value, dict) and isinstance(merged.get(key), dict):
            merged[key] = deep_merge(merged[key], value)
        else:
            merged[key] = value
    return merged


def find_style_file(name):
    path = Path(name)
    if path.exists():
        return path
    filename = name if name.endswith(".json") else f"{name}.json"
    for folder in (USER_STYLES, BUILTIN_STYLES):
        if (folder / filename).exists():
            return folder / filename
    return None


def load_style(name):
    if not name:
        return DEFAULT_STYLE
    path = find_style_file(name)
    if not path:
        log(f"style '{name}' not found, using default")
        return DEFAULT_STYLE
    return deep_merge(DEFAULT_STYLE, json.loads(path.read_text()))
