"""Word-level speech-to-text with whisper.cpp (runs locally). Results are cached per clip and language."""
import json
import os
import shutil
from pathlib import Path

from ave.process_runner import remove_file, run
from ave.workspace_paths import MODELS

BINARY_NAMES = ("whisper-cli", "whisper-cpp", "whisper.cpp", "main")
MODEL_PREFERENCE = ("ggml-large-v3-turbo.bin", "ggml-medium.bin", "ggml-small.bin", "ggml-small.en.bin",
                    "ggml-base.bin", "ggml-base.en.bin")


def whisper_binary():
    return next((shutil.which(b) for b in BINARY_NAMES if shutil.which(b)), None)


def whisper_model():
    preferred = os.environ.get("AVE_WHISPER_MODEL")
    if preferred and Path(preferred).exists():
        return Path(preferred)
    for name in MODEL_PREFERENCE:
        if (MODELS / name).exists():
            return MODELS / name
    found = sorted(MODELS.glob("ggml-*.bin"))
    return found[0] if found else None


def transcribe_words(clip, cache_dir, language="en"):
    """[{"w": word, "s": start_sec, "e": end_sec}, ...] for the whole clip."""
    clip, cache_dir = Path(clip), Path(cache_dir)
    cache_dir.mkdir(parents=True, exist_ok=True)
    cached = cache_dir / f"{clip.stem}.{language}.words.json"
    if cached.exists():
        return json.loads(cached.read_text())

    binary, model = whisper_binary(), whisper_model()
    if not (binary and model):
        raise SystemExit("whisper.cpp or a Whisper model is missing - run scripts/install_macos.sh")

    wav = cache_dir / f"{clip.stem}.16k.wav"
    run(["ffmpeg", "-y", "-v", "error", "-i", clip, "-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", wav])
    out_base = cache_dir / f"{clip.stem}.{language}.whisper"
    # -ml 1 + -sow: one segment per word; -oj: JSON output with millisecond offsets
    run([binary, "-m", model, "-f", wav, "-l", language, "-ml", "1", "-sow", "-oj", "-of", out_base, "-np"])
    data = json.loads(Path(f"{out_base}.json").read_text(errors="ignore"))
    words = []
    for segment in data.get("transcription", []):
        text = segment.get("text", "").strip()
        if not text or text[0] in "[(":            # skip [MUSIC], (laughs) and empty tokens
            continue
        words.append({"w": text, "s": segment["offsets"]["from"] / 1000, "e": segment["offsets"]["to"] / 1000})
    cached.write_text(json.dumps(words))
    remove_file(wav)
    return words
