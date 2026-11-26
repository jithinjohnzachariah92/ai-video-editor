"""Replace speech with the shot's own speech-free ambience (looped, crossfaded, level-matched).

If a shot has less than ~0.8 s of clean sound, speech is ducked to about -30 dB instead.
Known limitation: the 60 ms edge crossfades keep 15% of the original, so a trace of speech can
remain at the edges of a replaced section.
"""
from ave.workspace_paths import AUDIO_SAMPLE_RATE

MIN_CLEAN_SECONDS = 0.8
DUCK_GAIN = 0.03
EDGE_FADE_SECONDS = 0.06
EDGE_ORIGINAL_SHARE = 0.15


def replace_speech_with_ambience(samples, speech, sample_rate=AUDIO_SAMPLE_RATE):
    import numpy as np
    if not speech:
        return samples
    mask = np.zeros(len(samples), bool)
    for a, b in speech:
        mask[int(a * sample_rate):int(b * sample_rate)] = True
    clean = samples[~mask]

    if len(clean) < int(MIN_CLEAN_SECONDS * sample_rate):
        gain = np.where(mask, DUCK_GAIN, 1.0).astype(np.float32)
        k = int(0.05 * sample_rate)
        gain = np.convolve(gain, np.ones(k) / k, mode="same").astype(np.float32)
        return samples * gain[:, None]

    out = samples.copy()
    clean_rms = float(np.sqrt(np.mean(clean ** 2)) + 1e-9)
    cursor = 0
    edges = np.flatnonzero(np.diff(np.r_[0, mask.astype(np.int8), 0]))
    for a, b in zip(edges[::2], edges[1::2]):
        n = b - a
        fill = clean[np.arange(cursor, cursor + n) % len(clean)].copy()
        cursor += n
        fade = min(int(EDGE_FADE_SECONDS * sample_rate), n // 2)
        if fade > 0:
            ramp = np.linspace(0, 1, fade, dtype=np.float32)[:, None]
            fill[:fade] = fill[:fade] * ramp + out[a:a + fade] * EDGE_ORIGINAL_SHARE * (1 - ramp)
            fill[-fade:] = fill[-fade:] * ramp[::-1] + out[b - fade:b] * EDGE_ORIGINAL_SHARE * ramp
        out[a:b] = fill * (clean_rms / (float(np.sqrt(np.mean(fill ** 2))) + 1e-9))
    return out
