#!/bin/bash
# Usage: bash desktop/dmg.sh /absolute/path/VODLoot.app /absolute/path/VODLoot.dmg
set -euo pipefail
python=$(command -v python3)
node_path=$(command -v node)
here=$(cd "$(dirname "$0")" && pwd -P)
export PATH=/usr/bin:/bin:/usr/sbin:/sbin
umask 077
fail() { printf '%s\n' "$1" >&2; exit 1; }
[[ $(uname -s) == Darwin && $# == 2 ]] || fail "Run on macOS with an app path and a new disk image path."
app=$1
output=$2
[[ $app == /*.app && -d $app && ! -L $app && -f $app/Contents/Info.plist ]] || fail "Expected an absolute Mac application path."
[[ $output == /*.dmg && ! -e $output && ! -L $output ]] || fail "Choose a new absolute .dmg path. Existing items are never replaced."
parent=$(cd "$(dirname "$output")" && pwd -P)
bundle=$(cd "$app" && pwd -P)
[[ $parent != "$bundle" && $parent != "$bundle/"* ]] || fail "Keep the installer outside the app."
codesign --verify --strict --deep "$bundle"
work=$(mktemp -d "$parent/.vodloot-image.XXXXXXXX")
mount="$work/VODLoot"
cleanup() {
    if [[ -d "$mount" ]] && /sbin/mount | grep -Fq " on $mount ("; then
        hdiutil detach "$mount" || { echo "Could not eject temporary image. Preserved $work." >&2; return; }
    fi
    # Never try to clean up files inside a mount point.
    if [[ -d "$mount" ]]; then rmdir "$mount" || return; fi
    /bin/rm -rf -- "$work"
}
trap cleanup EXIT
trap 'exit 1' HUP INT TERM
"$python" -I -B "$here/installer-layout.py" check
"$node_path" "$here/installer-art.mjs" "$work"
mkdir -m 755 "$work/volume" "$mount"
# Preserve executable bits, extended attributes, resource forks and framework links.
(umask 022; ditto "$bundle" "$work/volume/VODLoot.app")
codesign --verify --strict --deep "$work/volume/VODLoot.app"
ln -s /Applications "$work/volume/Applications"
cp "$work/install.tiff" "$work/volume/.background.tiff"
cp "$bundle/Contents/Resources/electron.icns" "$work/volume/.VolumeIcon.icns"
hdiutil create -srcfolder "$work/volume" -fs HFS+ -volname VODLoot -format UDRW "$work/layout.dmg"
hdiutil attach -nobrowse -mountpoint "$mount" "$work/layout.dmg"
"$python" -I -B "$here/installer-layout.py" write "$mount"
SetFile -a C "$mount"
hdiutil detach "$mount"
hdiutil convert "$work/layout.dmg" -format UDZO -o "$work/VODLoot.dmg" \
  -imagekey zlib-level=7
hdiutil verify "$work/VODLoot.dmg"
# Publish only a complete, verified image. Staging on this volume allows an
# exclusive hard link even if another build finishes while this one runs.
[[ ! -e $output && ! -L $output ]] || fail "Destination appeared while building."
ln -h "$work/VODLoot.dmg" "$output"
shasum -a 256 "$output"
