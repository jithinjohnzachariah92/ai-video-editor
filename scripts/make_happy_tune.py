"""Synthesize an original, upbeat "happy vlog" tune (no samples, no third-party audio).

Plucked chords (Karplus-Strong, ukulele-like), a glockenspiel melody, a round bass, claps and shaker,
I-V-vi-IV in C major at 116 BPM, with a short build at the start and a ringing final chord.
Deterministic: the same arguments always produce the same file.

    python scripts/make_happy_tune.py "~/Movies/AI Video Editor/music/happy_tune.wav" [--bars 24]
"""
import argparse
import wave
from pathlib import Path

import numpy as np

SR = 48000
BPM = 116
BEAT = 60 / BPM
BAR = 4 * BEAT
rng = np.random.default_rng(92)

# I - V - vi - IV in C major (MIDI notes), voiced for a bright ukulele-ish strum
CHORDS = [[60, 64, 67, 72], [59, 62, 67, 71], [57, 60, 64, 69], [57, 60, 65, 69]]
BASS = [36, 43, 45, 41]
# 8 eighth-notes per bar of melody (None = rest), two 4-bar phrases
MELODY = [
    [76, None, 79, 76, 74, None, 72, None], [74, None, 71, 74, 79, None, None, None],
    [72, None, 76, 72, 69, None, 72, 74], [72, None, None, None, 69, 72, 74, 76],
    [79, None, 81, 79, 76, None, 74, 76], [74, None, 71, 72, 74, None, 79, None],
    [76, None, 72, 76, 81, None, 79, 76], [77, None, 76, 74, 72, None, None, None],
]


def midi_hz(n):
    return 440.0 * 2 ** ((n - 69) / 12)


def pluck(freq, dur, bright=0.5):
    """Karplus-Strong plucked string."""
    n = int(dur * SR)
    period = max(2, int(SR / freq))
    buf = rng.uniform(-1, 1, period) * 0.5
    out = np.empty(n, np.float32)
    blend = 0.5 + 0.49 * bright
    for i in range(n):
        j = i % period
        out[i] = buf[j]
        buf[j] = blend * buf[j] + (1 - blend) * buf[(j + 1) % period]
        buf[j] *= 0.996
    return out


def bell(freq, dur):
    t = np.arange(int(dur * SR)) / SR
    env = np.exp(-t * 5.5)
    tone = np.sin(2 * np.pi * freq * t) + 0.35 * np.sin(2 * np.pi * freq * 2.76 * t) * np.exp(-t * 9)
    return (tone * env * 0.5).astype(np.float32)


def bass_note(freq, dur):
    t = np.arange(int(dur * SR)) / SR
    env = np.minimum(1, t * 80) * np.exp(-t * 2.2)
    tone = np.sin(2 * np.pi * freq * t) + 0.25 * np.sin(4 * np.pi * freq * t)
    return (tone * env * 0.55).astype(np.float32)


def clap(dur=0.18):
    t = np.arange(int(dur * SR)) / SR
    noise = rng.uniform(-1, 1, len(t))
    # three quick bursts, band-limited by a simple difference filter
    env = sum(np.exp(-np.maximum(0, t - d) * 60) * (t >= d) for d in (0, 0.011, 0.022))
    out = np.diff(np.concatenate([[0], noise])) * env
    return (out * 0.35).astype(np.float32)


def shaker(dur=0.06):
    t = np.arange(int(dur * SR)) / SR
    noise = np.diff(np.concatenate([[0], rng.uniform(-1, 1, len(t))]))
    return (noise * np.exp(-t * 70) * 0.12).astype(np.float32)


def add(track, sig, at, gain=1.0, pan=0.0):
    i = int(at * SR)
    if i >= len(track):
        return
    sig = sig[: len(track) - i]
    left, right = np.cos((pan + 1) * np.pi / 4), np.sin((pan + 1) * np.pi / 4)
    track[i:i + len(sig), 0] += sig * gain * left
    track[i:i + len(sig), 1] += sig * gain * right


def make_tune(bars):
    total = bars * BAR + 3.0
    track = np.zeros((int(total * SR), 2), np.float32)
    strum = [1, 0, 1, 1, 0, 1, 1, 1]           # eighth-note strum pattern (1 = hit)
    for b in range(bars):
        t0 = b * BAR
        chord, root = CHORDS[b % 4], BASS[b % 4]
        build = b < 2                            # first two bars: chords only, a gentle start
        for k, hit in enumerate(strum):
            if not hit:
                continue
            down = k % 2 == 0
            for v, note in enumerate(chord if down else chord[::-1]):
                add(track, pluck(midi_hz(note), BEAT * 1.6, 0.55), t0 + k * BEAT / 2 + v * 0.008,
                    0.5 if down else 0.38, pan=-0.25 + 0.15 * v)
        if build:
            continue
        add(track, bass_note(midi_hz(root), BEAT * 1.8), t0, 0.35)
        add(track, bass_note(midi_hz(root + 7), BEAT * 0.9), t0 + 2.5 * BEAT, 0.28)
        for beat in (1, 3):
            add(track, clap(), t0 + beat * BEAT, 0.35, pan=0.1)
        for k in range(8):
            add(track, shaker(), t0 + k * BEAT / 2, 0.6 if k % 2 else 0.35, pan=0.4)
        if b >= 4:                               # melody enters after the groove settles
            for k, note in enumerate(MELODY[(b - 4) % len(MELODY)]):
                if note is not None:
                    add(track, bell(midi_hz(note), BEAT * 2), t0 + k * BEAT / 2, 0.6, pan=-0.2)
    # ending: one ringing tonic chord + bell
    end = bars * BAR
    for v, note in enumerate([48, 60, 64, 67, 72]):
        add(track, pluck(midi_hz(note), 3.0, 0.45), end + v * 0.02, 0.5)
    add(track, bell(midi_hz(84), 3.0), end + 0.05, 0.35)
    add(track, bass_note(midi_hz(36), 3.0), end, 0.35)
    # gentle limiter + fades
    peak = np.max(np.abs(track)) or 1.0
    track = np.tanh(track / peak * 1.4) / np.tanh(1.4) * 0.89
    fade = int(0.02 * SR)
    track[:fade] *= np.linspace(0, 1, fade)[:, None]
    tail = int(1.5 * SR)
    track[-tail:] *= np.linspace(1, 0, tail)[:, None]
    return track


def write_wav(path, track):
    path = Path(path).expanduser()
    path.parent.mkdir(parents=True, exist_ok=True)
    data = (np.clip(track, -1, 1) * 32767).astype("<i2")
    with wave.open(str(path), "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(data.tobytes())
    return path


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("out")
    parser.add_argument("--bars", type=int, default=24)
    args = parser.parse_args()
    out = write_wav(args.out, make_tune(args.bars))
    print(f"{out}  {args.bars} bars, {args.bars * BAR + 3:.1f}s at {BPM} BPM")
