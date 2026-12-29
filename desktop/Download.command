#!/bin/bash
set -eu
cd "$(dirname "$0")"
exec "./VODLoot.app/Contents/Resources/engine/node" "./.download/download.mjs" "$PWD"
