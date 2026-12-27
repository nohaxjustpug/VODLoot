#!/bin/sh
set -eu
cd "$(dirname "$0")"
if [ -x .tools/node-v24.12.0-darwin-arm64/bin/node ]; then
  PATH="$PWD/.tools/node-v24.12.0-darwin-arm64/bin:$PATH"
  export PATH
fi
if [ ! -t 0 ] || [ ! -t 1 ]; then
  echo "Open this launcher in Terminal on the Mac that runs FIRSTCUT."
  exit 1
fi
printf '%s\n' "Owner setup for the private FIRSTCUT workspace on this Mac."
certificate=../.firstcut-tls/localhost.crt
if [ -z "${FIRSTCUT_TLS_CERT:-}" ] && [ -f "$certificate" ]; then
  printf '%s\n' "The local preview uses this certificate for 127.0.0.1:"
  /usr/bin/openssl x509 -noout -fingerprint -sha256 -in "$certificate"
  printf '%s' "Trust this certificate for local HTTPS in your login keychain? [y/N] "
  IFS= read -r trust
  case "$trust" in
    y|Y) /usr/bin/security add-trusted-cert -p ssl -s 127.0.0.1 -r trustRoot -k "$HOME/Library/Keychains/login.keychain-db" "$certificate" ;;
  esac
fi
printf '%s\n' "Use your existing FIRSTCUT account. Its current sessions will be signed out."
printf '%s' "Owner account email (press Return to exit): "
IFS= read -r account_email
[ -n "$account_email" ] || exit 0
npm run owner -- designate "$account_email"
printf '%s\n' "Sign in at https://127.0.0.1:44174, then open Settings → Owner dashboard."
