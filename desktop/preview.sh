#!/bin/bash
# Run from the repository root after the desktop acceptance test.
set -euo pipefail
umask 077
[[ $# == 1 && ! -e $1 && ! -L $1 ]] || { echo "Choose a new output directory." >&2; exit 1; }
case "${VODLOOT_LICENSED:-0}" in
    0) licensed=false ;;
    1) licensed=true ;;
    *) echo "VODLOOT_LICENSED must be 0 or 1." >&2; exit 1 ;;
esac
python3 -I -B desktop/installer-layout.py check
test -s .tools/desktop-qa/radar.png
version=$(node -p 'require("./desktop/package.json").version')
node desktop/build.mjs
mkdir -m 700 "$1"
dest=$(cd "$1" && pwd -P)
mv .tools/mac-release/VODLoot-darwin-arm64/VODLoot.app "$dest/VODLoot.app"
bash desktop/dmg.sh "$dest/VODLoot.app" "$dest/VODLoot-$version-arm64.dmg"
mkdir "$dest/.download"
cp desktop/download.mjs .tools/desktop-qa/radar.png public/vodloot.svg "$dest/.download/"
printf '{"version":"%s","licensed":%s}\n' "$version" "$licensed" > "$dest/.download/package.json"
install -m 700 desktop/Download.command "$dest/Test Download.command"
node desktop/test-download.mjs "$dest"
if [[ "$licensed" == true ]]; then
  shasum -a 256 "$dest/VODLoot-$version-arm64.dmg" | awk '{print $1}' > "$dest/.download/sha256"
  install -m 700 desktop/Start-License.command "$dest/Start Accounts.command"
fi
