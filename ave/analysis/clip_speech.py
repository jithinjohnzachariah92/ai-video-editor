"""What the footage scan and the transcription cache know about speech in a clip, by clip name."""
import json

from ave.workspace_paths import CLIP_LIBRARY, TRANSCRIPTS


def speech_by_clip(clip_names):
    """Speech intervals per clip ([[start, end], ...], seconds) from every footage scan (clips.json)."""
    wanted, found = set(clip_names), {}
    for clips_file in CLIP_LIBRARY.glob("*/clips.json"):
        try:
            for clip in json.loads(clips_file.read_text()):
                if clip.get("name") in wanted and "speech" in clip:
                    found[clip["name"]] = clip["speech"]
        except (ValueError, TypeError):
            continue
    return found


def cached_words(clip_name, language=None):
    """Whisper word timings already transcribed for a clip ([{"w", "s", "e"}]), or None. Never transcribes."""
    stem = clip_name.rsplit(".", 1)[0]
    pattern = f"{stem}.{language}.words.json" if language else f"{stem}.*.words.json"
    for path in sorted(TRANSCRIPTS.glob(pattern)):
        try:
            return json.loads(path.read_text())
        except ValueError:
            continue
    return None
