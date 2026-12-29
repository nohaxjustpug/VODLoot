#!/bin/bash
# Run from the repository root after desktop/windows-tools.sh has provisioned
# the pinned cross-compiler. This step is also safe to repeat offline.
set -euo pipefail
umask 077
cd .tools/windows
tool="$PWD/llvm-mingw-20261215-ucrt-macos-universal/bin"
export PATH="$tool:$PATH"
source_archive=../speech/whisper-v1.8.3.tar.gz
printf '%s  %s\n' 870ba21409cdf66697dc4db15ebdb13bc67037d76c7cc63756c81471d8f1731a "$source_archive" | shasum -a 256 -c -
mkdir -p avx2-source
tar -xf "$source_archive" -C avx2-source --exclude '*/samples/*'
src=avx2-source/whisper.cpp-1.8.3
sed -i '' '1i\
#include <algorithm>
' "$src/examples/common.cpp"

# Build in isolation. All original x64 machines retain the portable helper.
cmake --fresh -S "$src" -B build-avx2 -DCMAKE_SYSTEM_NAME=Windows -DCMAKE_SYSTEM_PROCESSOR=x86_64 \
 -DCMAKE_C_COMPILER="$tool/x86_64-w64-mingw32-clang" -DCMAKE_CXX_COMPILER="$tool/x86_64-w64-mingw32-clang++" \
 -DCMAKE_RC_COMPILER="$tool/x86_64-w64-mingw32-windres" -DCMAKE_BUILD_TYPE=Release \
 -DCMAKE_EXE_LINKER_FLAGS="-static -Wl,--no-insert-timestamp" -DBUILD_SHARED_LIBS=OFF -DGGML_NATIVE=OFF \
 -DGGML_METAL=OFF -DGGML_BLAS=OFF -DGGML_OPENMP=OFF -DGGML_BMI2=OFF \
 -DGGML_AVX=ON -DGGML_AVX2=ON -DGGML_F16C=ON -DGGML_FMA=ON \
 -DWHISPER_BUILD_TESTS=OFF -DWHISPER_BUILD_SERVER=OFF
cmake --build build-avx2 --target whisper-cli --parallel 4

# The detector itself must run on a baseline x64 CPU.
"$tool/x86_64-w64-mingw32-clang" -march=x86-64 -std=c11 -O2 -Wall -Wextra -Werror \
 -static -Wl,--no-insert-timestamp ../../desktop/windows-capabilities.c -o build-avx2/bin/whisper-capabilities.exe
for exe in build-avx2/bin/{whisper-cli,whisper-capabilities}.exe; do
  "$tool/llvm-objdump" -p "$exe" | grep 'DLL Name'
done

# Check the generated machine code from macOS. A real PC must still exercise
# the chosen helper with the sample before qualifying an installer.
"$tool/llvm-objdump" -d --no-show-raw-insn build-avx2/bin/whisper-cli.exe | awk '
  /vpmaddwd.*%ymm/ { avx2 = 1 }
  /vfmadd/ { fma = 1 }
  /vcvtph2ps/ { half = 1 }
  /%zmm/ { unsupported = 1 }
  END { exit !(avx2 && fma && half && !unsupported) }'
"$tool/llvm-objdump" -d --no-show-raw-insn build-avx2/bin/whisper-capabilities.exe | awk '
  /cpuid/ { cpuid = 1 }
  /xgetbv/ { xgetbv = 1 }
  /%[yz]mm/ { unsupported = 1 }
  END { exit !(cpuid && xgetbv && !unsupported) }'
echo "Verified x64 capability probe and AVX2, FMA and F16C speech instructions."
