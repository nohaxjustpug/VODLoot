#!/bin/bash
set -euo pipefail
umask 077
[[ $(uname -sm) == "Darwin arm64" ]]
out=$PWD/.tools/mac-speech
mkdir -p "$out"
archive=.tools/speech/whisper-v1.8.3.tar.gz
printf '%s  %s\n' 870ba21409cdf66697dc4db15ebdb13bc67037d76c7cc63756c81471d8f1731a "$archive" | shasum -a 256 -c -
tar -xzf "$archive" -C "$out" --exclude '*/samples/*'
cmake --fresh -S "$out/whisper.cpp-1.8.3" -B "$out/metal" \
  -DCMAKE_BUILD_TYPE=Release -DCMAKE_OSX_ARCHITECTURES=arm64 -DCMAKE_OSX_DEPLOYMENT_TARGET=14.0 \
  -DBUILD_SHARED_LIBS=OFF -DGGML_METAL=ON -DGGML_METAL_EMBED_LIBRARY=ON -DGGML_OPENMP=OFF -DGGML_NATIVE=OFF \
  -DWHISPER_BUILD_SERVER=OFF -DWHISPER_BUILD_TESTS=OFF
cmake --build "$out/metal" --target whisper-cli --parallel 4
exe="$out/metal/bin/whisper-cli"
otool -l "$exe" | grep minos
[[ $(otool -l "$exe" | awk '/ minos /{print $2}') == 14.0 && $(lipo -archs "$exe") == arm64 ]]
otool -L "$exe" | awk 'NR>1 && $1 !~ /^\/(System|usr\/lib)\// { exit 1 }'
"$exe" --help >/dev/null 2>&1
echo "Validated arm64 speech binary with macOS 14.0 deployment target."
