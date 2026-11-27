"""Per-shot on/off envelope for the music bed.

A shot with `"music": false` silences the bed under it (e.g. talking to camera); shots default to
music on. The bed fades out at the end of the last music shot and fades back in at the start of the
next one, so the ramps sit under the music shots and talking shots start and end clean.
"""
MUSIC_SHOT_FADE_SECONDS = 0.8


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
