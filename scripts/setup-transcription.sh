#!/bin/sh
# Install FIRSTCUT's offline English speech recognizer under .tools/speech.
set -eu

project_dir=$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd)
speech_dir="$project_dir/.tools/speech"
version=1.8.3
archive="whisper-v$version.tar.gz"
source_url="https://codeload.github.com/ggml-org/whisper.cpp/tar.gz/refs/tags/v$version"
model_url='https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/ggml-base.en.bin?download=true'
source_digest=870ba21409cdf66697dc4db15ebdb13bc67037d76c7cc63756c81471d8f1731a
model_digest=a03779c86df3323075f5e796cb2ce5029f00ec8869eee3fdfb897afe36c6d002

for command in curl cmake tar shasum c++; do
    command -v "$command" >/dev/null || { echo "Missing required tool: $command" >&2; exit 1; }
done

mkdir -p "$speech_dir"
cd "$speech_dir"
stage=$(mktemp -d "$speech_dir/setup.XXXXXX")
trap 'rm -rf "$stage"' EXIT
trap 'exit 1' HUP INT TERM

fetch_verified() {
    file=$1
    url=$2
    digest=$3
    if [ -f "$file" ] && printf '%s  %s\n' "$digest" "$file" | shasum -a 256 -c --status; then
        return
    fi
    curl --fail --location --show-error --retry 2 --proto '=https' "$url" -o "$stage/$file"
    printf '%s  %s\n' "$digest" "$stage/$file" | shasum -a 256 -c -
    mv "$stage/$file" "$file"
}

fetch_verified "$archive" "$source_url" "$source_digest"
fetch_verified model.bin "$model_url" "$model_digest"

# Compile against the verified source on this machine. The finished executable
# has no dependency on temporary build directories or the network.
tar -xzf "$archive" -C "$stage" --exclude '*/samples/*'
cmake -S "$stage/whisper.cpp-$version" -B "$stage/build" \
    -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=OFF -DGGML_METAL=OFF \
    -DWHISPER_BUILD_TESTS=OFF -DWHISPER_BUILD_SERVER=OFF
cmake --build "$stage/build" --target whisper-cli --parallel 4
cp "$stage/whisper.cpp-$version/LICENSE" whisper.cpp-LICENSE
mv "$stage/build/bin/whisper-cli" whisper-cli
echo "FIRSTCUT English transcription is ready in $speech_dir"
