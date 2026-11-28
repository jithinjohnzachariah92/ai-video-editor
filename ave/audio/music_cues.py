"""Timed music cues: a track placed at a stretch of the timeline (e.g. a happy intro/outro tune),
on top of the per-shot music bed.

    "audio": {..., "cues": [
      {"music": "happy_tune.wav", "start": 0, "end": 28.1, "db": -10, "fade_out": 1.5},
      {"music": "happy_tune.wav", "start": 756.3, "end": "end", "in": 16.6, "db": -26,
       "gain": [[25.0, -26], [27.0, -11]]}
    ]}

start/end: seconds on the output timeline ("end" = the end of the video; negative = seconds before it).
in: where to start in the music file. db: level. fade_in/fade_out: seconds.
gain: optional [[seconds from cue start, db], ...] keyframes, linear in dB between them (a rise or dip).
"""
DEFAULT_FADE_IN = 0.4
DEFAULT_FADE_OUT = 1.5


def resolve_time(value, total):
    if value == "end":
        return total
    value = float(value)
    return total + value if value < 0 else value


def cue_gain(length_samples, sample_rate, db, fade_in, fade_out, keyframes=None):
    """Linear gain per sample for one cue: level (or dB keyframes) times the fade-in/out ramps."""
    import numpy as np
    t = np.arange(length_samples, dtype=np.float32) / sample_rate
    if keyframes:
        points = sorted((float(k), float(v)) for k, v in keyframes)
        db_curve = np.interp(t, [p[0] for p in points], [p[1] for p in points])
    else:
        db_curve = np.full(length_samples, float(db), np.float32)
    gain = (10 ** (db_curve / 20)).astype(np.float32)
    n_in = min(int(fade_in * sample_rate), length_samples)
    n_out = min(int(fade_out * sample_rate), length_samples)
    if n_in:
        gain[:n_in] *= np.linspace(0, 1, n_in, dtype=np.float32)
    if n_out:
        gain[-n_out:] *= np.linspace(1, 0, n_out, dtype=np.float32)
    return gain


def cue_spans(cues, total):
    """[(start_s, end_s, cue), ...] with times resolved and invalid (empty) cues dropped."""
    spans = []
    for cue in cues or []:
        start = max(0.0, resolve_time(cue.get("start", 0), total))
        end = min(total, resolve_time(cue.get("end", "end"), total))
        if end > start:
            spans.append((start, end, cue))
    return spans
