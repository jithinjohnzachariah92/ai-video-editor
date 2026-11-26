"""Collect every piece of on-screen text on the output timeline.

Sources: per-shot "text" items, storyboard "overlays" (absolute times), and, when
"captions": "auto", Whisper captions for each shot's speech.
"""
from ave.text.caption_chunking import caption_events
from ave.text.on_screen_text import text_event
from ave.text.whisper_transcription import transcribe_words
from ave.workspace_paths import TRANSCRIPTS

EDGE_TOLERANCE = 0.05     # seconds; keep words that straddle a cut by a hair


def collect_text_events(job, shots, total_length):
    events = []
    for shot in shots:
        for item in shot.spec.get("text") or []:
            start = shot.start + float(item.get("start", 0))
            end = shot.start + float(item.get("end", shot.length))
            events.append(text_event(item, job.style, job.output_format, start, min(end, total_length)))
    for item in job.storyboard.get("overlays") or []:
        events.append(text_event(item, job.style, job.output_format, float(item["start"]), float(item["end"])))
    if job.storyboard.get("captions") == "auto":
        language = job.storyboard.get("captions_lang", "en")
        for shot in shots:
            if shot.spec.get("captions") is not False:
                events += caption_events(_words_in_shot(shot, language), job.style, job.output_format, shot.start)
    return events


def _words_in_shot(shot, language):
    """Words spoken inside the shot, re-timed to the shot (speed-adjusted, clipped to its length)."""
    words = transcribe_words(shot.info["path"], TRANSCRIPTS, language)
    lo, hi = shot.source_in - EDGE_TOLERANCE, shot.source_in + shot.source_duration + EDGE_TOLERANCE
    timed = []
    for w in words:
        if w["s"] >= lo and w["e"] <= hi:
            s = max(0.0, (w["s"] - shot.source_in) / shot.speed)
            e = min(shot.length, (w["e"] - shot.source_in) / shot.speed)
            if e > s:
                timed.append({"w": w["w"], "s": s, "e": e})
    return timed
