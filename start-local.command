#!/bin/sh
set -eu
cd "$(dirname "$0")"
if [ -x ".tools/node-v24.12.0-darwin-arm64/bin/node" ]; then
  PATH="$PWD/.tools/node-v24.12.0-darwin-arm64/bin:$PATH"
  export PATH
fi
if ! command -v npm >/dev/null || [ ! -d node_modules ]; then
  echo "Install Node 24 LTS and run npm ci in this directory first. Full instructions are in README.md."
  exit 1
fi
npm run build
exec npm run preview -- --port 44173 --strictPort
