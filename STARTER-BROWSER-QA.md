# Starter browser recording rehearsal

Scope: original synthetic media only; no beta users, paid APIs, billing credentials, external deployment or actual payments. This is a separate browser acceptance test, not the existing direct WAV test.

## Prepared path

The test uses ffmpeg to repeat the repository's original workshop speech and generate a 90-minute MP4 with a 160 × 90 slate. Use a compatible Chrome binary; ffmpeg and ffprobe are required. The fixture stays in a temporary directory and is deleted at exit.

    npm ci
    npm run build
    CHROME_PATH=/path/to/chrome FIRSTCUT_PREP_ONLY=1 node tests/starter-browser.mjs

Preparation-only mode runs the real browser prepareSpeech module and checks 16 kHz mono PCM, 16-bit output, exact byte size and completed progress. It does not exercise server admission, queue, recognition, billing, upload or export.

On an approved encrypted Mac or Linux rehearsal host, follow HOSTING.md, prepare speech tools and isolated encrypted TMPDIR, and ensure local port 44175 is free:

    CHROME_PATH=/path/to/chrome FIRSTCUT_UPLOAD_MBPS=5 node tests/starter-browser.mjs

The harness starts the real loopback HTTPS standalone service, uses a disposable invited account and local simulated Starter checkout, selects the synthetic MP4 via the actual Radar recording dialog, verifies WAV submission, an interrupted throttled attempt, visible connection feedback, cleanup, zero transcription usage after interruption, then a successful retry through admission and Whisper. It checks JSON export and exactly one project / 5,400 seconds used. Durations are logged for preparation, upload and queue stages.

Repeat at 10 Mbps and, as a negative/limit investigation, 2 Mbps. A 172,800,044-byte (172.8 MB) WAV uses approximately 138 seconds at 10 Mbps, 276 seconds at 5 Mbps, and 691 seconds at 2 Mbps before protocol overhead. The host's 600-second nominal request timeout may reject the 2 Mbps case; do not change caps or timeout based on arithmetic alone. Capture actual response and retry behavior; do not call it successful if admission fails.

## Cloud rehearsal — 27 December 2026

Baseline fe42c3e9a641ed3674febe71947136b60b60d5f2. Interview guide now describes current Starter ($14.99 USD monthly, 90 minutes per recording, 600 minutes per month) rather than a 30-minute Starter. Trial remains 30/120. Proposed beta offer, not live billing.

- Independently generated full 5,400-second synthetic MP4 with ffmpeg (ffprobe confirmed 5400). Encrypted-volume check failed closed: Use a filesystem mounted directly on a verifiable Linux LUKS device. No storage/security checks were bypassed; full host run blocked until approved host.
- npm ci, lint, typecheck and production build completed; baseline npm test: 85 pass, 14 fail, 1 skipped. Existing account-capacity, import-limit and workspace-backup tests failed in cloud environment; backup failures explicitly reference LUKS, other failures not yet diagnosed. No production source or existing tests changed. Investigate separately before claiming clean suite.
- Preparation-only mode attempted: system Chromium wrapper pointed to missing binary. Playwright Chromium downloaded; both normal and escalated synthetic-only attempts failed at Chrome process singleton socket (Operation not permitted). Therefore browser conversion, actual throughput, retry, quota, cleanup, recognition, export are unverified; only fixture and harness syntax/lint/build were verified.
- Costs: no paid services or purchases; no deployment or invitations.

## Release gate

The new harness is unverified end-to-end until recorded on a supported encrypted host. Review progress, retry and timeout behavior with actual constrained upstream conditions before representing 90-minute Starter as a smooth remote workflow. Preserve server-entitlement checks; synthetic rehearsal is not customer validation.
