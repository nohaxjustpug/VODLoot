#!/bin/sh
# Netlify skips on exit 0. Build the first deployment, explicit rebuilds,
# and anything we cannot confidently identify as an unrelated change.
[ -n "$CACHED_COMMIT_REF" ] && [ -n "$COMMIT_REF" ] && [ "$CACHED_COMMIT_REF" != "$COMMIT_REF" ] || exit 1
git diff --quiet "$CACHED_COMMIT_REF" "$COMMIT_REF" -- \
  marketing scripts/marketing.ts scripts/skip-marketing-build.sh public \
  src/controls.css src/motion.css src/reveal.js src/plan-summary.css src/plans.ts src/recording-limits.ts src/engine.ts src/radar.ts \
  style.css netlify.toml package.json package-lock.json tests/marketing.test.ts \
  ':(exclude)marketing/*.md' ':(exclude)marketing/*.csv' || exit 1
exit 0
