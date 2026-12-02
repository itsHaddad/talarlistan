#!/usr/bin/env bash
# Runner setup: ffmpeg, whisper.cpp built for this CPU, a KB-Whisper model and the Silero VAD model.
# Usage: scripts/runner/setup.sh <small|medium|large> ; expects $WHISPER_TAG, caches under ~/whisper and ~/models.
set -euo pipefail
MODEL=${1:-small}
TAG=${WHISPER_TAG:-v1.9.6}

if ! command -v ffmpeg >/dev/null; then
  sudo apt-get update -qq && sudo apt-get install -y -qq ffmpeg >/dev/null
fi

if [ ! -x "$HOME/whisper/bin/whisper-cli" ]; then
  git clone -q --depth 1 --branch "$TAG" https://github.com/ggml-org/whisper.cpp "$RUNNER_TEMP/whisper.cpp"
  cmake -S "$RUNNER_TEMP/whisper.cpp" -B "$RUNNER_TEMP/wbuild" -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=OFF -DGGML_NATIVE=ON -DWHISPER_BUILD_TESTS=OFF -DWHISPER_BUILD_EXAMPLES=ON >/dev/null
  cmake --build "$RUNNER_TEMP/wbuild" -j "$(nproc)" --target whisper-cli >/dev/null
  mkdir -p "$HOME/whisper/bin"
  cp "$RUNNER_TEMP/wbuild/bin/whisper-cli" "$HOME/whisper/bin/"
  find "$RUNNER_TEMP/wbuild" -name '*.so*' -exec cp -P {} "$HOME/whisper/bin/" \; || true
fi

mkdir -p "$HOME/models"
M="$HOME/models/kb-whisper-$MODEL-q5_0.bin"
[ -s "$M" ] || curl -sfL -o "$M" "https://huggingface.co/KBLab/kb-whisper-$MODEL/resolve/main/ggml-model-q5_0.bin"
V="$HOME/models/ggml-silero-v5.1.2.bin"
[ -s "$V" ] || curl -sfL -o "$V" "https://huggingface.co/ggml-org/whisper-vad/resolve/main/ggml-silero-v5.1.2.bin"
ls -la "$HOME/models" "$HOME/whisper/bin" | sed 's/^/  /'
nproc; lscpu | grep -E 'Model name|Flags' | cut -c1-200
