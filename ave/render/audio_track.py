"""Build the soundtrack and normalise it to the target loudness.

audio.mode:
  original  each shot's own sound
  ambient   each shot's own sound with speech replaced by ambience (ASMR, no conversation)
  music     only the music file
  mix       shot sound + music underneath (music_db); per shot "music": false = no bed, "pauses" = bed only in speech
            pauses, "duck" = bed lowered under speech
  none      silence

Shots' sounds join with short crossfades (audio.crossfade_sec, default in the style) and optional J/L cuts
("j_cut" / "l_cut" seconds on a shot): see ave/audio/cut_blending.py.
"""
from pathlib import Path

from ave.audio.audio_io import decode_audio, write_raw_float32
from ave.audio.cut_blending import (CROSSFADE_SECONDS, ShotSound, drop_side, duck_envelope, join_gain,
                                    plan_joins, shot_extent)
from ave.audio.loudness import normalise_to_aac
from ave.audio.music_cues import DEFAULT_FADE_IN, DEFAULT_FADE_OUT, cue_gain, cue_spans
from ave.audio.music_envelope import MUSIC_SHOT_FADE_SECONDS, music_envelope, pause_spans
from ave.audio.speech_detection import speech_intervals
from ave.audio.speech_replacement import replace_speech_with_ambience
from ave.process_runner import remove_file
from ave.workspace_paths import AUDIO_SAMPLE_RATE as SR, MEDIA_HOME, MUSIC

CLICK_FADE_SECONDS = 0.008      # tiny fade at every cut so joins don't click
MUSIC_FADE_OUT_SECONDS = 2.0


def db_to_gain(db):
    return 10 ** (db / 20)


def _uses_shot_sound(mode, shot):
    return mode in ("original", "ambient", "mix") and shot.info.get("has_audio") and not shot.spec.get("mute")


def _decode_extended(shot, lead, tail):
    """The shot's sound from `lead` seconds before its picture to `tail` after (timeline seconds), padded to length."""
    import numpy as np
    n = int(round((lead + shot.length + tail) * SR))
    samples = decode_audio(shot.info["path"], shot.source_in - lead * shot.speed,
                           shot.source_duration + (lead + tail) * shot.speed, speed=shot.speed)
    return np.pad(samples, ((0, max(0, n - len(samples))), (0, 0)))[:n]


def _shot_audio(shot, settings, style_audio, lead, tail, fade_in, fade_out):
    samples = _decode_extended(shot, lead, tail)
    if settings.get("mode") == "ambient" or settings.get("mute_speech") or shot.spec.get("mute_speech"):
        samples = replace_speech_with_ambience(samples, speech_intervals(samples))
    gain_db = (float(style_audio.get("original_db", 0)) + float(shot.spec.get("audio_db", 0))
               + float(settings.get("original_db", 0)))
    gain = join_gain(len(samples), SR, lead, fade_in, tail, fade_out, CLICK_FADE_SECONDS)
    return samples * gain[:, None] * db_to_gain(gain_db)


def _plan_sound_joins(shots, mode, crossfade):
    """Joins for every cut, with automatic extensions taken back wherever they would bring in speech.
    Returns (joins, speech): speech per shot index, seconds relative to its picture start (when detected)."""
    sounds = []
    for shot in shots:
        used = _uses_shot_sound(mode, shot)
        before = shot.source_in if used else 0.0
        after = max(0.0, shot.info["duration"] - shot.source_in - shot.source_duration) if used else 0.0
        sounds.append(ShotSound(shot.start, shot.length, shot.speed, before, after,
                                float(shot.spec.get("j_cut", 0) or 0), float(shot.spec.get("l_cut", 0) or 0)))
    joins = plan_joins(sounds, crossfade)
    speech = {}
    for i, shot in enumerate(shots):
        if not _uses_shot_sound(mode, shot):
            continue
        lead, tail = shot_extent(i, joins)
        wants_check = (i > 0 and lead > 0 and not joins[i - 1].asked_pre) or \
                      (i < len(joins) and tail > 0 and not joins[i].asked_post)
        if not wants_check and shot.spec.get("music") not in ("pauses", "duck"):
            continue
        try:
            heard = speech_intervals(_decode_extended(shot, lead, tail))
        except Exception:
            if shot.spec.get("music") in ("pauses", "duck"):
                raise                   # the music under this talking shot depends on hearing the speech
            heard = None                # no voice model: keep plain cuts rather than risk bringing words back
        if heard is None:
            if i > 0:
                drop_side(joins[i - 1], "pre")
            if i < len(joins):
                drop_side(joins[i], "post")
            continue
        speech[i] = [(a - lead, b - lead) for a, b in heard]
        if i > 0 and any(a < 0 for a, b in speech[i]):              # speech in the sound before the picture
            drop_side(joins[i - 1], "pre")
        if i < len(joins) and any(b > shot.length for a, b in speech[i]):   # ...or after it
            drop_side(joins[i], "post")
    return joins, speech


def find_music(job, name):
    path = Path(name).expanduser()
    if path.is_absolute():
        return path
    return next((base / name for base in (job.project_dir, MUSIC, MEDIA_HOME) if (base / name).exists()), path)


def _music_bed(job, settings, style_audio, total_samples):
    import numpy as np
    music = decode_audio(str(find_music(job, settings["music"])), float(settings.get("music_in", 0)))
    if not len(music):
        return None
    music = np.tile(music, (int(np.ceil(total_samples / len(music))), 1))[:total_samples]
    fade = min(int(MUSIC_FADE_OUT_SECONDS * SR), total_samples)
    music[-fade:] *= np.linspace(1, 0, fade, dtype=np.float32)[:, None]
    default_db = -18 if settings.get("mode") == "mix" else 0
    return music * db_to_gain(float(settings.get("music_db", style_audio.get("music_db", default_db))))


def _cue_audio(job, cue, start_s, end_s, total_samples):
    """One music cue placed on a silent full-length track (see ave/audio/music_cues.py)."""
    import numpy as np
    track = np.zeros((total_samples, 2), np.float32)
    start, end = int(round(start_s * SR)), min(total_samples, int(round(end_s * SR)))
    music = decode_audio(str(find_music(job, cue["music"])), float(cue.get("in", 0)), (end - start) / SR)
    n = min(len(music), end - start)
    if n <= 0:
        return track
    gain = cue_gain(n, SR, float(cue.get("db", -12)), float(cue.get("fade_in", DEFAULT_FADE_IN)),
                    float(cue.get("fade_out", DEFAULT_FADE_OUT)), cue.get("gain"))
    track[start:start + n] = music[:n] * gain[:, None]
    return track


def build_audio_track(job, shots, total_length):
    """Returns the path of the normalised AAC soundtrack in the project cache."""
    import numpy as np
    settings = job.storyboard.get("audio") or {}
    mode = settings.get("mode", "original")
    style_audio = job.style.get("audio", {})
    total_samples = int(round(total_length * SR))
    mix = np.zeros((total_samples, 2), np.float32)
    crossfade = float(settings.get("crossfade_sec", style_audio.get("crossfade_sec", CROSSFADE_SECONDS)))
    joins, speech = _plan_sound_joins(shots, mode, crossfade)

    spans = []                      # (start, end, music_on) on the timeline, in samples
    ducked = []                     # speech under "duck" shots, timeline seconds
    for i, shot in enumerate(shots):
        start, end = int(round(shot.start * SR)), int(round((shot.start + shot.length) * SR))
        music = shot.spec.get("music", True)
        if _uses_shot_sound(mode, shot):
            lead, tail = shot_extent(i, joins)
            fade_in = joins[i - 1].pre + joins[i - 1].post if i > 0 else 0.0
            fade_out = joins[i].pre + joins[i].post if i < len(joins) else 0.0
            samples = _shot_audio(shot, settings, style_audio, lead, tail, fade_in, fade_out)
            at = start - int(round(lead * SR))
            lo, hi = max(0, at), min(total_samples, at + len(samples))
            if hi > lo:
                mix[lo:hi] += samples[lo - at:hi - at]
        heard = speech.get(i, [])
        if music == "pauses":
            spans += pause_spans(start, end - start, [(max(0.0, a), min(shot.length, b)) for a, b in heard], SR)
        else:
            spans.append((start, end, bool(music)))
            if music == "duck":
                ducked += [(shot.start + max(0.0, a), shot.start + min(shot.length, b)) for a, b in heard if b > 0 and a < shot.length]
    if mode in ("music", "mix") and settings.get("music"):
        bed = _music_bed(job, settings, style_audio, total_samples)
        if bed is not None:
            envelope = music_envelope(spans, total_samples, int(MUSIC_SHOT_FADE_SECONDS * SR))
            if ducked:
                duck = duck_envelope(total_samples, ducked, SR)
                envelope = duck if envelope is None else envelope * duck
            mix += bed if envelope is None else bed * envelope[:, None]
    for start_s, end_s, cue in cue_spans(settings.get("cues"), total_length):
        mix += _cue_audio(job, cue, start_s, end_s, total_samples)

    job.cache_dir.mkdir(parents=True, exist_ok=True)
    raw = write_raw_float32(mix, job.cache_dir / "mix.f32")
    aac = job.cache_dir / "audio.m4a"
    normalise_to_aac(raw, aac, float(settings.get("target_lufs", style_audio.get("target_lufs", -14))))
    remove_file(raw)
    return aac
