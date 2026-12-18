# Bug log

Toolkit and agent bugs found while editing real projects, kept for audit. One entry per bug: what
happened, the root cause, the workaround used, and the proper fix (open until it lands).
Newest first. Never put private details here beyond the project name.

## 2026-12-12 · True peak above the -1.5 dB ceiling after loudness normalisation
- **Project:** baby_28_days_grandparents_vlog: `ave check` reported -0.6 dBTP, then -0.7 dBTP after
  lowering the loudest element (the intro tune at 0:06) by 1.5 dB, so the per-shot fix the check
  suggests barely moved it.
- **Cause:** `ave/audio/loudness.py` relies on `loudnorm` alone for the -1.5 dBTP ceiling. In the second
  pass, when linear gain would break the ceiling, loudnorm falls back to its dynamic mode, which is not a
  strict true-peak limiter; AAC encoding then adds overshoot. Lowering one shot is partly undone by the
  normalisation gain.
- **Workaround:** a lower `audio.target_lufs` for that project.
- **Fix (open):** add an oversampled true-peak limiter after loudnorm (e.g. upsample to 192 kHz,
  `alimiter` at -1.5 dB, back to 48 kHz) and re-measure; make the check's advice name the target, not a
  shot, when the peak comes from normalisation.

## 2026-12-12 · `storyboard show` prints 1:60.0 instead of 2:00.0
- **Project:** baby_28_days_grandparents_vlog (shot 30 starts at 119.95 s)
- **Seen:** the start column read `1:60.0`.
- **Cause:** the time formatter rounds the seconds part to one decimal after splitting minutes, so
  59.95 s becomes "60.0" without carrying into the minutes.
- **Workaround:** none needed (display only).
- **Fix (open):** round the total to 0.1 s first, then split into minutes and seconds; add a unit test
  for 119.95 s.

## 2026-12-12 · Render fails: keyframe after the shot ends (clip shorter than `dur`)
- **Project:** baby_28_days_grandparents_vlog, run 20261212T190650Z-056b failed at the video stage:
  `shot 49 (IMG_8651.MOV): keyframe 2: t=4.5 is after the shot ends (4.47 s)`.
- **Cause (agent):** shot lengths were taken from `ave scan`'s console summary, which rounds to 0.1 s
  (4.5 s), not from `clips.json` (4.467 s). 21 shots asked for up to 0.05 s more than their clip held.
- **Cause (toolkit):**
  1. The renderer silently trims a shot to its clip (and to whole frames: 2.482 s → 2.47 s at 30 fps)
     but validates keyframes against the trimmed length, so a move ending at `t = dur` fails mid-render.
  2. `bin/ave storyboard check` passed: it doesn't compare `in + dur` with the clip's real length, or
     keyframe times with the frame-rounded shot length.
- **Workaround:** set each overshooting shot's `dur` to the clip's remaining length rounded down to a
  whole frame, and the last keyframe's `t` to match (shots 14-53 in that project).
- **Recurred 2026-12-13** (run 20261213T171711Z-3f2e, shot 30 `IMG_8612.MOV`): a new `in=2.8` with
  `dur=6.98` used the clip's exact length (9.798 s) but not its frame-rounded length (293 frames =
  9.767 s → 6.97 s left). Shows the workaround is error-prone by hand: the check needs to catch it.
- **Fix (open):**
  - `storyboard check`: flag (FIX) any shot whose `in + dur` exceeds the clip, and any keyframe after
    the frame-rounded shot end, with the `set` command that fixes it.
  - Renderer: clamp the last keyframe to the trimmed shot end (with a warning) instead of failing.
  - `ave scan`: print durations to 0.01 s, or note that `clips.json` holds the exact values.

## 2026-12-12 · Whisper translates Malayalam instead of transcribing
- **Project:** baby_28_days_grandparents_vlog: all 13 talking clips came back in English (and often
  wrong, e.g. "police school") with `--lang ml`; `transcribe` correctly reported FIX.
- **Cause:** the installed whisper model is too small for Malayalam / mixed Malayalam-English speech.
- **Workaround:** captions off for that video.
- **Fix (open):** offer `ggml-large-v3-turbo` in the install script and retry with it when the script
  check fails, before telling the creator captions aren't possible.
