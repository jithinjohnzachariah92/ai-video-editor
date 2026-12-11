"""Move cuts in music-led stretches onto the music's beats.

A cut is moved only when the music bed plays on both sides of it (the shot before and after are music-led,
not talking shots), by at most `max_shift` seconds, and only by changing the length of the shot that ends
there: the next shot keeps its own length, so later cuts move with it and are snapped in turn. A shot never
asks for more of its clip than exists and never gets shorter than MIN_SHOT. Lengths stay whole frames, so
a snapped cut lands within half a frame of its beat.

Pure: build_timeline() and beat_tracking.music_beats() supply the inputs (commands/beats.py).
"""
from dataclasses import dataclass

MAX_SHIFT = 0.25            # seconds a cut may move: enough to reach the nearest beat up to ~120 BPM
MIN_SHOT = 0.5              # seconds on screen


@dataclass
class SnapShot:
    length: float           # seconds on screen now
    available: float        # seconds on screen the rest of its clip allows
    speed: float
    music_led: bool


def is_music_led(spec, audio_mode):
    """The music bed plays under this whole shot: the bed is on and the shot isn't a talking shot."""
    return audio_mode in ("music", "mix") and spec.get("music", True) is True


def timeline_beats(beats, music_duration, total):
    """Beat times on the output timeline. The bed starts at 0 and loops every `music_duration` seconds."""
    if not beats or music_duration <= 0:
        return []
    out, start = [], 0.0
    while start < total + MAX_SHIFT:
        out += [start + b for b in beats if start + b <= total + MAX_SHIFT]
        start += music_duration
    return out


def cut_grid(beats, max_shift=MAX_SHIFT):
    """The times cuts may land on, and its name. A slow song's beats can be further apart than a cut may move;
    then its half-beats (eighth notes) join the grid, still on the music's rhythm."""
    if len(beats) < 2:
        return list(beats), "beat"
    gaps = sorted(b - a for a, b in zip(beats, beats[1:]))
    period = gaps[len(gaps) // 2]
    if period <= 2 * max_shift:
        return list(beats), "beat"
    halves = [a + (b - a) / 2 for a, b in zip(beats, beats[1:]) if b - a < 1.5 * period]
    return sorted(beats + halves), "half-beat"


def nearest_beat(t, beats):
    return min(beats, key=lambda b: abs(b - t)) if beats else None


def on_beat(t, beats, fps):
    """Within one frame of a beat."""
    b = nearest_beat(t, beats)
    return b is not None and abs(b - t) <= 1.0 / fps + 1e-6


def snap_cuts(shots, beats, fps, max_shift=MAX_SHIFT):
    """New on-screen lengths and a report: [(cut number, old time, new time or None, reason)]."""
    lengths, report, cursor = [], [], 0.0
    for i, shot in enumerate(shots):
        frames = max(1, round(shot.length * fps))
        end = cursor + frames / fps
        eligible = i < len(shots) - 1 and shot.music_led and shots[i + 1].music_led
        if eligible:
            candidates = sorted((b for b in beats if abs(b - end) <= max_shift), key=lambda b: abs(b - end))
            chosen = None
            for beat in candidates:
                snapped = round((beat - cursor) * fps)
                if snapped / fps >= MIN_SHOT and snapped / fps <= shot.available + 1e-6:
                    chosen = snapped
                    break
            if chosen is None:
                report.append((i + 1, round(end, 3), None, "no beat within reach the clip allows" if candidates
                               else f"no beat within {max_shift:g}s"))
            else:
                frames = chosen
                report.append((i + 1, round(end, 3), round(cursor + frames / fps, 3), "snapped"))
        lengths.append(frames / fps)
        cursor += frames / fps
    return lengths, report


def beat_share(cut_times, beats, fps):
    """Share of these cuts that sit on a beat (None when there are no cuts to judge)."""
    return sum(on_beat(t, beats, fps) for t in cut_times) / len(cut_times) if cut_times else None
