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

# 2. Tools: ffmpeg (the full build has zscale + libass), whisper.cpp, yt-dlp, Python
echo "== Installing ffmpeg, whisper.cpp, yt-dlp, python"
if brew info --formula ffmpeg-full >/dev/null 2>&1; then
  brew install ffmpeg-full
else
  echo "   ffmpeg-full is not available in this Homebrew; installing ffmpeg (check 'ave doctor' for zscale/libass)"
  brew install ffmpeg
fi
brew install whisper-cpp yt-dlp python@3.12

# 3. Python environment for the toolkit (pinned versions in requirements.txt)
PY="$(brew --prefix python@3.12)/bin/python3.12"
mkdir -p "$(dirname "$VENV")"
"$PY" -m venv "$VENV"
"$VENV/bin/pip" install -q --upgrade pip
"$VENV/bin/pip" install -q -r "$HERE/requirements.txt"

# 4. Downloads, pinned to fixed versions and verified by SHA-256.
#    A mismatch stops the install instead of using an unexpected file.
fetch_verified() {   # url, destination, sha256, [expected size in bytes]
  local url="$1" dest="$2" want="$3" size="${4:-}"
  if [[ -f "$dest" ]] && [[ "$(shasum -a 256 "$dest" | cut -d' ' -f1)" == "$want" ]]; then
    return 0                                              # already present and correct
  fi
  echo "   downloading $(basename "$dest")"
  curl -L --fail --silent --show-error -o "$dest.part" "$url"
  local got; got="$(shasum -a 256 "$dest.part" | cut -d' ' -f1)"
  if [[ "$got" != "$want" ]]; then
    rm -f "$dest.part"
    echo "ERROR: checksum mismatch for $(basename "$dest")"; echo "  expected $want"; echo "  got      $got"
    exit 1
  fi
  if [[ -n "$size" ]] && [[ "$(stat -f%z "$dest.part")" != "$size" ]]; then
    rm -f "$dest.part"; echo "ERROR: unexpected size for $(basename "$dest")"; exit 1
  fi
  mv "$dest.part" "$dest"
}

mkdir -p "$DATA"/{"raw footage",reference,export,projects,models,fonts,music,styles}

# Poppins font (SIL Open Font License), google/fonts at a fixed commit
FONTS_COMMIT="5026800714d07231937d92eb4cceabf06e05d74e"
FONTS_URL="https://raw.githubusercontent.com/google/fonts/$FONTS_COMMIT/ofl/poppins"
while read -r file sha; do
  fetch_verified "$FONTS_URL/$file" "$DATA/fonts/$file" "$sha"
done <<'FONTS'
Poppins-Regular.ttf 7e65201e9b79159e2300267cc885e16c8dcef2424cdfa09a29bfb0980a94a7ba
Poppins-Medium.ttf 90373e7d838d32468438fc3e152dca0bdb12edcab99ea639f158790b1ba1fd05
Poppins-SemiBold.ttf d3bf1bdaf0550e83da9ac0b1d1d9fe6db086835a83aa28578e609a394b9a0286
Poppins-Bold.ttf 983676516167748b74de6f4771fb384c664fd913acb8b471122ecacf5da5ea6c
Poppins-ExtraBold.ttf f2ab17c1a63a0ecc12c2461848fc8a469395e3cd2d641803e889c643d9f958e1
Poppins-Black.ttf d82aaaf98a9283f9a8edd24e51173337d8eaf09e25cd3d98831f8ec8461748a1
Poppins-Light.ttf 650ba57fa99d12ec40c31ccfb680be656be4497fbe14164617d67e32ffe9cd46
OFL.txt 6be04893d770899a015649c7aa3b582f871b272f8747a92b78b17c3e5c8b2573
FONTS

# Silero VAD speech model (MIT), snakers4/silero-vad at a fixed commit
SILERO_COMMIT="446da2ad95fc90d67a3b12e12ea3f5410b9b3ec4"
fetch_verified "https://raw.githubusercontent.com/snakers4/silero-vad/$SILERO_COMMIT/src/silero_vad/data/silero_vad.onnx" \
  "$DATA/models/silero_vad.onnx" "f6f4407b41e05e277e7f5cfd9b9ae957b1dfe763c6076a934734c0b448e09b31"

# YuNet face detector (MIT), OpenCV zoo: finds faces the frame cuts off in `ave check`
fetch_verified "https://media.githubusercontent.com/media/opencv/opencv_zoo/main/models/face_detection_yunet/face_detection_yunet_2023mar.onnx" \
  "$DATA/models/face_detection_yunet_2023mar.onnx" "8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4"

# 5. Whisper model (speech-to-text for captions), ggerganov/whisper.cpp on Hugging Face at a fixed revision.
#    Default: small. Another model: AVE_WHISPER=medium AVE_WHISPER_SHA256=<sha256> bash install_macos.sh
WHISPER_REVISION="5359861c739e955e79d9a303bcbc70fb988958b1"
MODEL="${AVE_WHISPER:-small}"
if [[ "$MODEL" == "small" ]]; then
  WHISPER_SHA="1be3a9b2063867b937e64e2ec7483364a79917e157fa98c5d94b5c1fffea987b"; WHISPER_SIZE="487601967"
else
  WHISPER_SHA="${AVE_WHISPER_SHA256:?Set AVE_WHISPER_SHA256 to the published sha256 of ggml-$MODEL.bin}"; WHISPER_SIZE=""
fi
echo "== Whisper model: $MODEL"
fetch_verified "https://huggingface.co/ggerganov/whisper.cpp/resolve/$WHISPER_REVISION/ggml-$MODEL.bin" \
  "$DATA/models/ggml-$MODEL.bin" "$WHISPER_SHA" "$WHISPER_SIZE"

chmod +x "$HERE/bin/ave"
echo "== Playbook (your rules for your videos; never overwritten)"
"$HERE/bin/ave" playbook init
echo "== Check"
"$HERE/bin/ave" doctor
echo
echo "Done. Next:  \"$HERE/bin/start-agent\""
