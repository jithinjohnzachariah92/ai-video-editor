#!/bin/bash
# AI Video Editor - one-time setup for macOS (Apple Silicon or Intel).
# Run in Terminal:  bash ~/Documents/ai-video-editor/scripts/install_macos.sh
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"          # code (this repo)
DATA="${AVE_HOME:-$HOME/Movies/AI Video Editor}"                 # footage, renders, models
VENV="${AVE_VENV:-$HOME/.ai-video-editor/venv}"                  # Python env (outside iCloud folders)
echo "== AI Video Editor setup"
echo "   code:            $HERE"
echo "   media workspace: $DATA"
[[ "$(uname)" == "Darwin" ]] || { echo "Run this in Terminal on your Mac."; exit 1; }

# 1. Homebrew
if ! command -v brew >/dev/null 2>&1; then
  echo "== Installing Homebrew (it will ask for your Mac password)"
  /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
  for b in /opt/homebrew/bin/brew /usr/local/bin/brew; do [[ -x $b ]] && eval "$($b shellenv)"; done
  grep -q 'brew shellenv' ~/.zprofile 2>/dev/null || echo "eval \"\$($(command -v brew) shellenv)\"" >> ~/.zprofile
fi

# 2. Tools: ffmpeg (full build has zscale + libass), whisper.cpp, yt-dlp, Python
echo "== Installing ffmpeg, whisper.cpp, yt-dlp, python"
brew install ffmpeg-full 2>/dev/null || brew install ffmpeg
brew install whisper-cpp yt-dlp python@3.12

# 3. Python environment for the toolkit
PY="$(brew --prefix python@3.12)/bin/python3.12"
mkdir -p "$(dirname "$VENV")"
"$PY" -m venv "$VENV"
"$VENV/bin/pip" install -q --upgrade pip numpy pillow onnxruntime

# 4. Folders, fonts (Poppins, SIL Open Font License) and the Silero VAD speech model (MIT)
mkdir -p "$DATA"/{"raw footage",reference,export,projects,models,fonts,music,styles}
GF="https://github.com/google/fonts/raw/main/ofl/poppins"
for w in Regular Medium SemiBold Bold ExtraBold Black Light; do
  [[ -f "$DATA/fonts/Poppins-$w.ttf" ]] || curl -sL --fail -o "$DATA/fonts/Poppins-$w.ttf" "$GF/Poppins-$w.ttf"
done
[[ -f "$DATA/fonts/OFL.txt" ]] || curl -sL --fail -o "$DATA/fonts/OFL.txt" "$GF/OFL.txt"
[[ -f "$DATA/models/silero_vad.onnx" ]] || curl -sL --fail -o "$DATA/models/silero_vad.onnx" \
  "https://github.com/snakers4/silero-vad/raw/master/src/silero_vad/data/silero_vad.onnx"

# 5. Whisper model (speech-to-text for captions). Override: AVE_WHISPER=medium bash install_macos.sh
MODEL="${AVE_WHISPER:-small}"
if ! ls "$DATA/models"/ggml-*.bin >/dev/null 2>&1; then
  echo "== Downloading Whisper model: $MODEL"
  curl -L --fail -o "$DATA/models/ggml-$MODEL.bin" \
    "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-$MODEL.bin"
fi

chmod +x "$HERE/bin/ave"
echo "== Check"
"$HERE/bin/ave" doctor
echo
echo "Done. Next:  cd \"$HERE\" && claude --add-dir \"$DATA\""
