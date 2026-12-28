#!/bin/sh
set -eu
export FIRSTCUT_PRIVATE_ACCOUNTS=1
# An explicit operator configuration takes precedence over local CLI discovery.
if [ -z "${FIRSTCUT_BILLING:-}" ] && [ -x .tools/stripe ]; then
  exec node scripts/stripe-sandbox.ts private
fi
export FIRSTCUT_BILLING="${FIRSTCUT_BILLING:-off}"
echo "VODLoot private workspace billing mode is $FIRSTCUT_BILLING"
exec vite preview --host 127.0.0.1 --port 44174 --strictPort
