"""Synthesize an original, warm "family moments" music bed (no samples, no third-party audio).

Soft felt piano chords and arpeggios, a slow warm pad, a round bass and an occasional music-box melody,
in F major at 96 BPM (--bpm to change). Made to sit under talking: no drums, gentle dynamics, the melody kept sparse
and above the voice range. Deterministic: the same arguments always produce the same file.

    python scripts/make_family_bed.py "~/Movies/AI Video Editor/music/family_warm_bed.wav" [--seconds 330] [--bpm 96]
"""
import argparse
import math
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from make_happy_tune import SR, add, midi_hz, write_wav  # noqa: E402  (shared mixing + WAV writer)

BPM = 96
BEAT = 60 / BPM
BAR = 4 * BEAT


def set_tempo(bpm):
    global BPM, BEAT, BAR
    BPM, BEAT, BAR = bpm, 60 / bpm, 240 / bpm
rng = np.random.default_rng(28)

# Two 4-bar progressions in F major: F - C/E - Dm - Bb | F - Am - Bb - C
CHORDS = [
    [53, 57, 60, 65], [52, 55, 60, 64], [50, 57, 62, 65], [46, 53, 58, 62],
    [53, 57, 60, 65], [45, 52, 57, 60], [46, 53, 58, 62], [48, 52, 55, 60],
]
BASS = [29, 28, 26, 34, 29, 33, 34, 36]
# Music-box motif: (beat offset, MIDI note) per bar, two bars per phrase; None bars are rests
MOTIF = [
    [(0, 81), (1.5, 79), (2, 77), (3, 76)], [(0, 77), (2, 72)],
    [(0, 74), (1.5, 76), (2, 77), (3, 81)], [(0, 79), (2, 77)],
    [(0, 81), (1.5, 84), (2, 81), (3, 79)], [(0, 76), (2, 77)],
    [(0, 77), (1, 76), (2, 74), (3, 72)], [(0, 72)],
]


def felt_piano(freq, dur, vel=1.0):
    """Soft piano: a few inharmonic-free partials, quick felt attack, two-stage decay."""
    t = np.arange(int(dur * SR)) / SR
    env = np.minimum(1, t * 120) * (0.65 * np.exp(-t * 1.6) + 0.35 * np.exp(-t * 0.45))
    tone = sum(a * np.sin(2 * np.pi * freq * k * t + k) for k, a in ((1, 1.0), (2, 0.38), (3, 0.14), (4, 0.06)))
    hammer = rng.uniform(-1, 1, len(t)) * np.exp(-t * 90) * 0.02
    return ((tone * env + hammer) * 0.32 * vel).astype(np.float32)


def pad(freqs, dur):
    """Warm pad: slightly detuned sine pairs with a slow swell and release."""
    t = np.arange(int(dur * SR)) / SR
    env = np.minimum(1, t / 1.2) * np.minimum(1, np.maximum(0, (dur - t)) / 1.0)
    tone = sum(np.sin(2 * np.pi * f * t) + np.sin(2 * np.pi * f * 1.003 * t + 1.1) for f in freqs)
    vibrato = 1 + 0.02 * np.sin(2 * np.pi * 0.25 * t)
    return (tone * env * vibrato * 0.05).astype(np.float32)


def soft_bass(freq, dur):
    t = np.arange(int(dur * SR)) / SR
    env = np.minimum(1, t * 30) * np.exp(-t * 0.9)
    return ((np.sin(2 * np.pi * freq * t) + 0.15 * np.sin(4 * np.pi * freq * t)) * env * 0.5).astype(np.float32)


def music_box(freq, dur):
    t = np.arange(int(dur * SR)) / SR
    env = np.exp(-t * 3.2)
    tone = np.sin(2 * np.pi * freq * t) + 0.25 * np.sin(2 * np.pi * freq * 3.01 * t) * np.exp(-t * 6)
    return (tone * env * 0.22).astype(np.float32)


def make_bed(seconds):
    bars = math.ceil(seconds / BAR)
    track = np.zeros((int((bars * BAR + 4.0) * SR), 2), np.float32)
    for b in range(bars):
        t0 = b * BAR
        chord, root = CHORDS[b % 8], BASS[b % 8]
        section = (b // 8) % 4                    # 0 calm, 1 fuller, 2 melody, 3 fuller + melody
        intro = b < 2
        add(track, pad([midi_hz(n) for n in chord[1:]], BAR + 1.0), t0, 0.9 if section else 0.7)
        # piano: chord on beat 1, then a gentle arpeggio on the off-beats
        for v, note in enumerate(chord):
            add(track, felt_piano(midi_hz(note + 12), BAR * 1.2, 0.8), t0 + v * 0.012, 0.55, pan=-0.2 + 0.12 * v)
        if not intro:
            arp = [chord[1] + 12, chord[2] + 12, chord[3] + 12, chord[2] + 12]
            for k, note in enumerate(arp * 2):
                if k % 2 == 1 or section in (1, 3):
                    vel = 0.55 + 0.1 * rng.random()
                    add(track, felt_piano(midi_hz(note), BEAT * 1.5, vel), t0 + k * BEAT / 2, 0.45, pan=0.25)
            add(track, soft_bass(midi_hz(root + 12), BAR), t0, 0.45)
        if section >= 2 and not intro:
            for beat, note in MOTIF[b % 8]:
                add(track, music_box(midi_hz(note), BEAT * 2.5), t0 + beat * BEAT, 0.55, pan=-0.3)
    # ending: a held tonic chord
    end = bars * BAR
    for v, note in enumerate([53, 57, 60, 65, 69]):
        add(track, felt_piano(midi_hz(note + 12), 4.0, 0.7), end + v * 0.03, 0.55)
    add(track, music_box(midi_hz(89), 3.5), end + 0.1, 0.4)
    add(track, soft_bass(midi_hz(41), 4.0), end, 0.4)
    peak = np.max(np.abs(track)) or 1.0
    track = np.tanh(track / peak * 1.2) / np.tanh(1.2) * 0.85
    fade = int(1.5 * SR)
    track[:fade] *= np.linspace(0, 1, fade)[:, None]
    tail = int(3.0 * SR)
    track[-tail:] *= np.linspace(1, 0, tail)[:, None]
    return track


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("out")
    parser.add_argument("--seconds", type=float, default=330)
    parser.add_argument("--bpm", type=float, default=96)
    args = parser.parse_args()
    set_tempo(args.bpm)
    out = write_wav(args.out, make_bed(args.seconds))
    print(f"{out}  {math.ceil(args.seconds / BAR)} bars at {BPM} BPM")
