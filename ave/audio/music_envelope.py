"""Per-shot on/off envelope for the music bed.

A shot's "music" setting: true (default) = bed under the whole shot; false = no bed (talking);
"pauses" = bed only in pauses of at least MIN_PAUSE_SECONDS between speech. The bed fades out at the
end of a music run and back in at the start of the next, so the ramps sit inside the music parts and
speech starts and ends clean.
"""
MUSIC_SHOT_FADE_SECONDS = 0.8
MIN_PAUSE_SECONDS = 2.0


def pause_spans(shot_start, shot_samples, speech, sample_rate, min_pause=MIN_PAUSE_SECONDS):
    """Timeline spans [(start, end, music_on), ...] for a "pauses" shot.

    speech: [[start_s, end_s], ...] relative to the shot (already padded by the detector)."""
    spans, cursor = [], 0
    min_gap = int(min_pause * sample_rate)
    for a, b in sorted(speech):
        a = max(0, min(shot_samples, int(round(a * sample_rate))))
        b = max(0, min(shot_samples, int(round(b * sample_rate))))
        if a - cursor >= min_gap:
            spans.append((shot_start + cursor, shot_start + a, True))
            spans.append((shot_start + a, shot_start + max(a, b), False))
        else:
            spans.append((shot_start + cursor, shot_start + max(cursor, b), False))
        cursor = max(cursor, b)
    if shot_samples - cursor >= min_gap:
        spans.append((shot_start + cursor, shot_start + shot_samples, True))
    elif cursor < shot_samples:
        spans.append((shot_start + cursor, shot_start + shot_samples, False))
    return spans


def music_runs(spans):
    """Merge [(start_sample, end_sample, music_on), ...] (timeline order) into runs of music-on samples."""
    runs = []
    for start, end, on in spans:
        if not on or end <= start:
            continue
        if runs and runs[-1][1] >= start:
            runs[-1][1] = max(runs[-1][1], end)
        else:
            runs.append([start, end])
    return [tuple(r) for r in runs]


def music_envelope(spans, total_samples, fade_samples):
    """float32 gain per sample (0..1), or None when every shot has music (no envelope needed)."""
    import numpy as np
    runs = music_runs(spans)
    if len(runs) == 1 and runs[0][0] <= 0 and runs[0][1] >= total_samples:
        return None
    envelope = np.zeros(total_samples, np.float32)
    for start, end in runs:
        start, end = max(0, start), min(total_samples, end)
        envelope[start:end] = 1.0
        fade = min(fade_samples, (end - start) // 2)
        if fade <= 0:
            continue
        ramp = np.linspace(0, 1, fade, dtype=np.float32)
        if start > 0:
            envelope[start:start + fade] = ramp
        if end < total_samples:
            envelope[end - fade:end] = ramp[::-1]
    return envelope
