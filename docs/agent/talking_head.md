# Talking-head footage

Talking to camera (vlog intros, verdicts, explanations) has its own recipe on the same storyboard and render:

1. **Scan with speech** - `bin/ave scan "<folder>" --speech`: every clip gets precise speech intervals.
2. **Rough order** - build the storyboard as usual, one shot per take you want, the shots people talk in
   marked as talking (`"music": false`, or `"pauses"` for a bed only in the gaps).
3. **Tighten** - `bin/ave tighten <name> --shots <talking shots> --dry-run`, show the creator what it would cut
   (per shot: before -> after, number of pieces), then run it without `--dry-run`. It removes pauses of 0.6 s or
   more and, when the clip is transcribed, a phrase the speaker started again; it never cuts inside speech.
   Pieces alternate a slight punch-in (1.08) so the jump cuts read as deliberate (`--no-punch-in` for plain
   cuts, `--min-silence 1.0` for a calmer pace). Keyframed shots keep their own camera.
4. **Captions** - before turning on `"captions": "auto"`, transcribe the talking clips
   (`bin/ave transcribe <clip> --lang <code>`) and run `bin/ave storyboard <name> check`: it says when Whisper
   translated instead of transcribing (the transcript isn't in the language's script) or missed words. Never
   put captions on a video when the check reports a FIX; tell the creator what it found.

The playbook decides how tight is right: "Never cut someone mid-sentence" and "don't trim the story to hit a
length" still hold; tightening only takes out pauses and abandoned takes, never words someone finished.
