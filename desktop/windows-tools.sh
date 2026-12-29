#!/bin/bash
# Run from the repo root on the release Mac. No global installs.
set -euo pipefail
umask 077
mkdir -p .tools/windows
cd .tools/windows
fetch() {
  local output=$1 digest=$2 url=$3
  if [[ ! -f $output ]]; then
    [[ ${1} != *.tar.gz || $url != https://ghcr.io/* ]] || set -- "$@" -H 'Authorization: Bearer QQ=='
    curl --fail --proto '=https' --proto-redir '=https' --location --show-error --retry 2 --max-time 480 "${@:4}" "$url" -o "$output.part"
    printf '%s  %s\n' "$digest" "$output.part" | shasum -a 256 -c -
    mv "$output.part" "$output"
  fi
  printf '%s  %s\n' "$digest" "$output" | shasum -a 256 -c -
}
fetch electron.zip 995589212d0daceb6e37e828dcc565765c343aba9bf2b7acbc4f912c8b1be3b3 https://github.com/electron/electron/releases/download/v45.8.2/electron-v45.8.2-win32-x64.zip
fetch node.zip 9c125f61ae947b52e779095830f9cac267846a043ef7192183c84016aaad2812 https://nodejs.org/dist/v24.12.0/node-v24.12.0-win-x64.zip
fetch llvm.tar.xz b4351e7d29b9b0a706802a29e9006b0c617e06608d8d781d521d463c783bf46c https://github.com/mstorsjo/llvm-mingw/releases/download/20261215/llvm-mingw-20261215-ucrt-macos-universal.tar.xz
fetch makensis.tar.gz e7c507dc02c50a630db44948fc68ff4dea7c2bae64592d96d134952c2624ddc1 https://ghcr.io/v2/homebrew/core/makensis/blobs/sha256:e7c507dc02c50a630db44948fc68ff4dea7c2bae64592d96d134952c2624ddc1
fetch sevenzip.tar.gz 634f2c2ddeb348c0ed2780aa584ac3ee8d95b587f8abcc47ec5adec4860b733a https://ghcr.io/v2/homebrew/core/sevenzip/blobs/sha256:634f2c2ddeb348c0ed2780aa584ac3ee8d95b587f8abcc47ec5adec4860b733a
# Local HTTPS rehearsal and the matching Linux package for release staging.
fetch caddy_mac_arm64.tar.gz d075afc620376679a77b453399bf7ada264cab3280b2833e4ed1372abc0c1c13 https://github.com/caddyserver/caddy/releases/download/v2.11.9/caddy_2.11.9_mac_arm64.tar.gz
fetch caddy_linux_amd64.tar.gz 5b8cb7faf8726a2028ad96a66e54e6e81e8f361bc6175e5d22bbd997cc5177fb https://github.com/caddyserver/caddy/releases/download/v2.11.9/caddy_2.11.9_linux_amd64.tar.gz
tar -xzf caddy_mac_arm64.tar.gz caddy
printf '%s  %s\n' 870ba21409cdf66697dc4db15ebdb13bc67037d76c7cc63756c81471d8f1731a ../speech/whisper-v1.8.3.tar.gz | shasum -a 256 -c -
tar -xf makensis.tar.gz
tar -xf sevenzip.tar.gz
tar -xf llvm.tar.xz
tar -xf ../speech/whisper-v1.8.3.tar.gz --exclude '*/samples/*'
# Explicitly include the header for std::partial_sort in the isolated source.
sed -i '' '1i\
#include <algorithm>
' whisper.cpp-1.8.3/examples/common.cpp
unzip -qo node.zip 'node-v24.12.0-win-x64/node.exe' 'node-v24.12.0-win-x64/LICENSE'
ln -sf electron.zip electron-v45.8.2-win32-x64.zip
tool="$PWD/llvm-mingw-20261215-ucrt-macos-universal/bin"
export PATH="$tool:$PATH"
# Static CPU build. Avoid the VC++/OpenMP dependencies of the upstream Windows zip.
cmake --fresh -S whisper.cpp-1.8.3 -B build -DCMAKE_SYSTEM_NAME=Windows -DCMAKE_SYSTEM_PROCESSOR=x86_64 \
 -DCMAKE_C_COMPILER="$tool/x86_64-w64-mingw32-clang" -DCMAKE_CXX_COMPILER="$tool/x86_64-w64-mingw32-clang++" \
 -DCMAKE_RC_COMPILER="$tool/x86_64-w64-mingw32-windres" -DCMAKE_BUILD_TYPE=Release \
 -DCMAKE_EXE_LINKER_FLAGS="-static -Wl,--no-insert-timestamp" -DBUILD_SHARED_LIBS=OFF -DGGML_NATIVE=OFF \
 -DGGML_METAL=OFF -DGGML_BLAS=OFF -DGGML_OPENMP=OFF -DGGML_AVX=OFF -DGGML_AVX2=OFF -DGGML_F16C=OFF -DGGML_FMA=OFF \
 -DWHISPER_BUILD_TESTS=OFF -DWHISPER_BUILD_SERVER=OFF
cmake --build build --target whisper-cli --parallel 4
"$tool/llvm-objdump" -p build/bin/whisper-cli.exe | grep 'DLL Name'
sevenzip/26.06_1/libexec/7zz i >/dev/null
cd ../..
bash desktop/windows-fast-speech.sh
