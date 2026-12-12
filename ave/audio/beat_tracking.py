"""Find the beats in a music track: its tempo and the time of each beat, with numpy only.

1. Onset strength: how much louder each frequency gets from one short frame to the next
   (log-magnitude spectral flux), with the slow loudness trend removed.
2. Tempo: the beat period whose autocorrelation of that strength is highest, weighted towards
   ~120 BPM so a song isn't read at half or double its tempo without strong evidence.
3. Beats: dynamic programming (Ellis, "Beat Tracking by Dynamic Programming", 2007) picks the
   chain of strong onsets whose spacing stays closest to that period.

Times are seconds from where decoding started (the storyboard's music_in for a music bed).
"""
import hashlib
import json
import math
from pathlib import Path

from ave.audio.audio_io import decode_audio

ANALYSIS_RATE = 22050
FRAME = 2048
HOP = 512
MIN_BPM, MAX_BPM = 40.0, 220.0
PRIOR_BPM = 120.0
TIGHTNESS = 100.0          # how strongly beats keep to one period (Ellis' alpha)
CACHE_VERSION = 9
ATTACK_LEAD = 0.0175      # s: the flux registers a hit this much before it reaches the frame centre
                          # (measured on click tracks at 72-150 BPM; see tests/test_beat_tracking.py)


def onset_envelope(mono, rate=ANALYSIS_RATE):
    """Onset strength per hop (float64, >= 0), its frames per second, and the time of frame 0's centre."""
    import numpy as np
    mono = np.asarray(mono, dtype=np.float32)
    fps = rate / HOP
    if len(mono) < FRAME * 2:
        return np.zeros(0), fps, FRAME / 2 / rate
    window = np.hanning(FRAME).astype(np.float32)
    frames = np.lib.stride_tricks.sliding_window_view(mono, FRAME)[::HOP]
    flux, previous = [], None
    for start in range(0, len(frames), 1024):          # chunks keep memory small on long tracks
        spectrum = np.log1p(1000.0 * np.abs(np.fft.rfft(frames[start:start + 1024] * window, axis=1)))
        if previous is not None:
            spectrum = np.vstack([previous, spectrum])
        flux.append(np.maximum(0.0, np.diff(spectrum, axis=0)).sum(axis=1))
        previous = spectrum[-1:]
    envelope = np.concatenate([[0.0], *flux])
    box = np.ones(int(fps))                                     # ~1 s running mean, a true mean at the edges
    trend = np.convolve(envelope, box, mode="same") / np.convolve(np.ones(len(envelope)), box, mode="same")
    envelope = np.maximum(0.0, envelope - trend)
    spread = envelope.std()
    return (envelope / spread if spread > 0 else envelope), fps, FRAME / 2 / rate + ATTACK_LEAD


def estimate_tempo(envelope, fps, valid=None):
    """Beats per minute, or None when there is no steady pulse to find.

    valid: per-frame 1/0, where 0 means "unknown" (e.g. around a cut). The autocorrelation then uses only
    pairs of known frames, normalised by how many there are, so the pattern of unknown stretches can't
    itself look like a rhythm."""
    import numpy as np
    lags = np.arange(int(math.floor(60 * fps / MAX_BPM)), int(math.ceil(60 * fps / MIN_BPM)) + 1)
    if len(envelope) < lags[-1] * 2:
        return None
    w = np.ones(len(envelope)) if valid is None else np.asarray(valid, dtype=np.float64)
    # smooth over ~1 frame first: a period that falls between two whole frames would otherwise split its
    # peak across both lags and lose to half the tempo, whose period lands nearer a whole frame
    kernel = np.exp(-0.5 * np.arange(-3, 4) ** 2)
    smooth = np.convolve(envelope * w, kernel, mode="same") / np.maximum(np.convolve(w, kernel, mode="same"), 1e-9)
    if w.sum() < lags[-1] * 2:
        return None
    centred = (smooth - (smooth * w).sum() / w.sum()) * w
    pairs = np.correlate(w, w, mode="full")[len(w) - 1:]
    full = np.correlate(centred, centred, mode="full")[len(centred) - 1:] / np.maximum(pairs, 1.0)
    if full[0] <= 0:
        return None
    strength = full[lags] / full[0]
    prior = np.exp(-0.5 * np.log2((60 * fps / lags) / PRIOR_BPM) ** 2)
    weighted = strength * prior
    best = int(np.argmax(weighted))
    if strength[best] <= 0.05:
        return None
    lag = float(lags[best])
    if 0 < best < len(lags) - 1:                       # parabolic peak for a sub-frame period
        a, b, c = weighted[best - 1], weighted[best], weighted[best + 1]
        if a - 2 * b + c != 0:
            lag += 0.5 * (a - c) / (a - 2 * b + c)
    return 60 * fps / lag


def track_beats(envelope, fps, bpm, tightness=TIGHTNESS, valid=None):
    """Frame indices of the beats (Ellis' dynamic programming). Unknown frames (valid 0) carry the track's
    average onset strength - neither pulling a beat towards them nor pushing it away - so a beat there is
    placed by the rhythm alone, and isn't moved onto a "hit" that may be a cut."""
    import numpy as np
    period = 60 * fps / bpm
    if valid is not None:
        valid = np.asarray(valid, dtype=bool)
        envelope = np.where(valid, envelope, envelope[valid].mean() if valid.any() else 0.0)
    width = max(1, int(round(period / 16)))
    kernel = np.exp(-0.5 * (np.arange(-2 * width, 2 * width + 1) / width) ** 2)
    local = np.convolve(envelope, kernel, mode="same")
    n = len(local)
    score, back = local.copy(), np.full(n, -1)
    near, far = int(round(period / 2)), int(round(2 * period))
    offsets = np.arange(far, near - 1, -1)                # candidate previous-beat distances
    penalty = -tightness * np.log(offsets / period) ** 2
    for i in range(far, n):
        candidates = score[i - offsets] + penalty
        j = int(np.argmax(candidates))
        if candidates[j] > 0:
            score[i] += candidates[j]
            back[i] = i - offsets[j]
    tail = score[max(0, n - int(round(period))):]
    beat = n - len(tail) + int(np.argmax(tail))
    beats = []
    while beat >= 0:
        beats.append(beat)
        beat = back[beat]
    beats.reverse()
    if not beats:
        return beats
    strong = local[beats] > 0.5 * np.median(local[beats])
    first = int(np.argmax(strong))                              # drop a weak count-in...
    last = len(beats) - int(np.argmax(strong[::-1]))            # ...and beats chained past the music's end
    if not strong.any():
        return []
    reach = max(1, int(round(period / 16)))                     # the chain keeps the rhythm; each beat
    return [b if valid is not None and not valid[b] else
            max(range(max(0, b - reach), min(n, b + reach + 1)), key=lambda f: envelope[f])  # sits on its hit
            for b in beats[first:last]]


CUT_MASK_SECONDS = 0.06


def _settle_phase(masked, full, period):
    """With the cut moments hidden, an edit that cuts on every other beat hides half of them, and the chain
    can lock onto the off-beats between (a tune with strong off-beats fits either way). The chain that heard
    everything knows which is the beat - its weakness is single beats pulled towards cuts, not the phase -
    so when the hidden-cut chain sits about half a beat from it, it moves by half a beat. The gaps are
    averaged as angles around the period: half a beat out reads as +11 or -11 frames depending on the
    nearer neighbour, and a plain median of those lands on neither."""
    import numpy as np
    full = np.asarray(full)
    if not len(full) or not masked:
        return masked
    gaps = np.array([b - full[np.argmin(np.abs(full - b))] for b in masked], dtype=float)
    shift = np.angle(np.exp(2j * np.pi * gaps / period).mean()) / (2 * np.pi) * period
    if abs(shift) < 0.3 * period:
        return masked
    return [int(round(b - shift)) for b in masked]


def analyse(mono, rate=ANALYSIS_RATE, ignore_times=()):
    """{"bpm": float | None, "beats": [seconds...], "duration": seconds} for a mono signal.

    ignore_times: moments whose onsets aren't music - the cuts of a finished video, where the background
    sound changes abruptly. Left in, the tracker partly locks onto the cuts and then finds them "on the beat"
    (a 34 s short read 50% against the 15% its storyboard has). Those moments are unknown to the beat chain
    (placed by rhythm, not pulled onto the cut); the tempo still comes from the whole track."""
    envelope, fps, offset = onset_envelope(mono, rate)
    valid = None
    if len(ignore_times) and len(envelope):
        import numpy as np
        valid = np.ones(len(envelope))
        for t in ignore_times:
            a, b = int((t - CUT_MASK_SECONDS - offset) * fps), int((t + CUT_MASK_SECONDS - offset) * fps) + 1
            valid[max(0, a):max(0, b)] = 0.0
    duration = round(len(mono) / rate, 3)
    # tempo from everything: cuts on the beat reinforce the true tempo, while leaving the cut moments out
    # removes exactly the beats an on-beat edit cuts on (116 BPM read as 77). Known limit: cuts at a strictly
    # regular rhythm just off the beat can pull it (a synthetic edit read 116 as 91); real edits rarely do.
    bpm = estimate_tempo(envelope, fps) if len(envelope) else None
    if bpm is None:
        return {"bpm": None, "beats": [], "duration": duration}
    frames = track_beats(envelope, fps, bpm, valid=valid)
    if valid is not None and frames:
        frames = _settle_phase(frames, track_beats(envelope, fps, bpm), 60 * fps / bpm)
    beats = [round(f / fps + offset, 4) for f in frames]
    return {"bpm": round(bpm, 2), "beats": beats, "duration": duration}


def music_beats(path, start=0.0, cache_dir=None, ignore_times=()):
    """Beats of a music file from `start` seconds (cached per file, size, mtime, start and ignored times)."""
    path = Path(path)
    stat = path.stat()
    ignore = ",".join(f"{t:.2f}" for t in ignore_times)
    key = hashlib.sha1(f"{CACHE_VERSION}|{path.resolve()}|{stat.st_size}|{stat.st_mtime_ns}|{start:.3f}|{ignore}".encode()).hexdigest()[:16]
    cached = Path(cache_dir) / f"beats-{key}.json" if cache_dir else None
    if cached and cached.exists():
        return json.loads(cached.read_text())
    mono = decode_audio(str(path), float(start), sample_rate=ANALYSIS_RATE, channels=1)[:, 0]
    result = analyse(mono, ignore_times=ignore_times)
    if cached:
        cached.parent.mkdir(parents=True, exist_ok=True)
        cached.write_text(json.dumps(result))
    return result
