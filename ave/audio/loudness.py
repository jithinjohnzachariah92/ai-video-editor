"""Two-pass EBU R128 loudness normalisation (YouTube plays at about -14 LUFS) and AAC encoding."""
import json

from ave.process_runner import run
from ave.workspace_paths import AUDIO_SAMPLE_RATE

TRUE_PEAK_DB = -1.5   # limiter ceiling below YouTube's -1 dBTP: AAC encoding adds ~0.1-0.3 dB of overshoot
LOUDNESS_RANGE = 11


def normalise_to_aac(raw_f32_path, out_path, target_lufs=-14.0):
    """raw_f32_path: interleaved stereo float32 at AUDIO_SAMPLE_RATE. Writes AAC 320 kbps."""
    source = ["-f", "f32le", "-ar", str(AUDIO_SAMPLE_RATE), "-ac", "2", "-i", raw_f32_path]
    loudnorm = f"loudnorm=I={target_lufs}:TP={TRUE_PEAK_DB}:LRA={LOUDNESS_RANGE}"

    measure = run(["ffmpeg", "-v", "info"] + source + ["-af", f"{loudnorm}:print_format=json", "-f", "null", "-"],
                  capture=True)
    text = measure.stderr.decode(errors="ignore")
    m = json.loads(text[text.rfind("{"):text.rfind("}") + 1])

    if float(m["input_i"]) < -70:          # silent track: nothing to normalise
        audio_filter = "anull"
    else:
        audio_filter = (f"{loudnorm}:measured_I={m['input_i']}:measured_TP={m['input_tp']}:"
                        f"measured_LRA={m['input_lra']}:measured_thresh={m['input_thresh']}:"
                        f"offset={m['target_offset']}:linear=true")
    run(["ffmpeg", "-v", "error"] + source + ["-af", audio_filter, "-ar", str(AUDIO_SAMPLE_RATE),
                                              "-c:a", "aac", "-b:a", "320k", "-y", out_path])
