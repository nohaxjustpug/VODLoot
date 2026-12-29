#!/bin/bash
set -euo pipefail
umask 077
here=$(cd "$(dirname "$0")" && pwd -P)
cd "$here/../firstcut"
export PATH="$PWD/.tools/node-v24.12.0-darwin-arm64/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
export FIRSTCUT_ACCOUNT_DIR="$(cd ../.firstcut-private && pwd -P)"
export VODLOOT_LICENSE_KEY="$PWD/../.vodloot-licensing/issuer.pem"
export VODLOOT_MAC_INSTALLER="$here/VODLoot-0.2.0-arm64.dmg"
VODLOOT_MAC_SHA256=$(cat "$here/.download/sha256")
export VODLOOT_MAC_SHA256
printf '%s\n' 'VODLoot | Private accounts and Stripe test mode' 'Leave this window open while linking your Mac. Control-C stops the service.' 'Sign in with your existing owner account when the address appears.'
exec node scripts/stripe-sandbox.ts private
