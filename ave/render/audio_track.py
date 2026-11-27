"""Build the soundtrack and normalise it to the target loudness.

audio.mode:
  original  each shot's own sound
  ambient   each shot's own sound with speech replaced by ambience (ASMR, no conversation)
  music     only the music file
  mix       shot sound + music underneath (music_db); a shot with "music": false has no bed under it
  none      silence
"""
from pathlib import Path

from ave.audio.audio_io import decode_audio, write_raw_float32
from ave.audio.loudness import normalise_to_aac
from ave.audio.music_envelope import MUSIC_SHOT_FADE_SECONDS, music_envelope
from ave.audio.speech_detection import speech_intervals
from ave.audio.speech_replacement import replace_speech_with_ambience
from ave.process_runner import remove_file
from ave.workspace_paths import AUDIO_SAMPLE_RATE as SR, MEDIA_HOME, MUSIC

CLICK_FADE_SECONDS = 0.008      # tiny fade at every cut so joins don't click
MUSIC_FADE_OUT_SECONDS = 2.0


def db_to_gain(db):
    return 10 ** (db / 20)


def _shot_audio(job, shot, settings, style_audio):
    import numpy as np
    n = int(round(shot.length * SR))
    samples = decode_audio(shot.info["path"], shot.source_in, shot.source_duration, speed=shot.speed)
    samples = np.pad(samples, ((0, max(0, n - len(samples))), (0, 0)))[:n]
    if settings.get("mode") == "ambient" or settings.get("mute_speech") or shot.spec.get("mute_speech"):
        samples = replace_speech_with_ambience(samples, speech_intervals(samples))
    gain_db = (float(style_audio.get("original_db", 0)) + float(shot.spec.get("audio_db", 0))
               + float(settings.get("original_db", 0)))
    fade = min(int(CLICK_FADE_SECONDS * SR), n // 2)
    if fade:
        ramp = np.linspace(0, 1, fade, dtype=np.float32)[:, None]
        samples[:fade] *= ramp
        samples[-fade:] *= ramp[::-1]
    return samples * db_to_gain(gain_db)


def _find_music(job, name):
    path = Path(name).expanduser()
    if path.is_absolute():
        return path
    return next((base / name for base in (job.project_dir, MUSIC, MEDIA_HOME) if (base / name).exists()), path)


def _music_bed(job, settings, style_audio, total_samples):
    import numpy as np
    music = decode_audio(str(_find_music(job, settings["music"])), float(settings.get("music_in", 0)))
    if not len(music):
        return None
    music = np.tile(music, (int(np.ceil(total_samples / len(music))), 1))[:total_samples]
    fade = min(int(MUSIC_FADE_OUT_SECONDS * SR), total_samples)
    music[-fade:] *= np.linspace(1, 0, fade, dtype=np.float32)[:, None]
    default_db = -18 if settings.get("mode") == "mix" else 0
    return music * db_to_gain(float(settings.get("music_db", style_audio.get("music_db", default_db))))


def build_audio_track(job, shots, total_length):
    """Returns the path of the normalised AAC soundtrack in the project cache."""
    import numpy as np
    settings = job.storyboard.get("audio") or {}
    mode = settings.get("mode", "original")
    style_audio = job.style.get("audio", {})
    total_samples = int(round(total_length * SR))
    mix = np.zeros((total_samples, 2), np.float32)

    if mode in ("original", "ambient", "mix"):
        for shot in shots:
            if shot.info.get("has_audio") and not shot.spec.get("mute"):
                start = int(round(shot.start * SR))
                samples = _shot_audio(job, shot, settings, style_audio)
                mix[start:start + len(samples)] += samples[:total_samples - start]
    if mode in ("music", "mix") and settings.get("music"):
        bed = _music_bed(job, settings, style_audio, total_samples)
        if bed is not None:
            spans = [(int(round(s.start * SR)), int(round((s.start + s.length) * SR)), s.spec.get("music", True))
                     for s in shots]
            envelope = music_envelope(spans, total_samples, int(MUSIC_SHOT_FADE_SECONDS * SR))
            mix += bed if envelope is None else bed * envelope[:, None]

    job.cache_dir.mkdir(parents=True, exist_ok=True)
    raw = write_raw_float32(mix, job.cache_dir / "mix.f32")
    aac = job.cache_dir / "audio.m4a"
    normalise_to_aac(raw, aac, float(settings.get("target_lufs", style_audio.get("target_lufs", -14))))
    remove_file(raw)
    return aac
