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

## Main synchronization — 28 December 2026 UTC

Latest main 0551fe27d098fd5b5d96c02540050d2844e75917 was merged **into this isolated QA branch**, not the other way around (merge commit 2e9c65cd565d12a14c3dce28e138efe6660b5e84). The newer Plans screen retains the $14.99, 90/600 limits and has a local-only **Simulate upgrade** button followed by **Confirm test payment**; the harness exercises that path and checks server-reported active Starter, local mode and both quota values. The existing Settings shortcut remains available in local mode. The host still defaults to portable and is explicitly instructed to use portable audio in the harness. Interview correction remains applicable because main still had the 30-minute research prompt.

The throttled retry now verifies the Chromium request's actual Content-Length equals the canonical 172,800,044 bytes and derives effective Mbps from separated server byte-progress observations (at least 30 percentage points apart). It also logs admission-inclusive Mbps, configured rate and observation boundaries. It fails the scenario if rate cannot be measured or differs from the requested rate by more than the documented tolerance (50–125% of target). These are application-observed payload rates, not physical-link measurements. A 202 alone is insufficient evidence that localhost CDP shaping worked. The code is syntax-checked with Node 24.24.0; the current cloud attachment is read-only and its /tmp still is tmpfs, not a verified LUKS volume. No new full browser run was attempted, and no measured throughput is claimed. All earlier measurements and failures above apply to the original baseline, not the newly synchronized main.

## VODLoot rename synchronization — 28 December 2026 UTC

Renamed repository main 21e5432568ee001fb5f12ee5cd50420721cd5fcf was merged **into the isolated QA branch** (merge 4d5e5ba872e797593d5829e9f3d3fcce1f6f2266); no main writes. The renamed interview wording and corrected 90/600 Starter, 30/120 Trial offer both survived. Confirmed by source inspection that Plans local simulation, Radar, Vault, registration, recording, error feedback and JSON export selectors remain compatible. Added a branded-navigation assertion for the authenticated `VODLoot Radar` link. Internal `FIRSTCUT_*` configuration and `X-Firstcut-*` request headers are intentionally retained because runtime still uses them. Original fixture and portable browser preparation module remain available; the host expects the renamed VODLoot SVG/PNG files from the current build.

Latest harness syntax-check passed via Node 24.24.0 (stdin) and all 28 targeted static selector, offer, portable-host and measured-rate source invariants passed. These are source-level checks only. The reattached computer is read-only and /tmp remains tmpfs; the approved LUKS host requirement and prior browser restrictions remain unresolved. No fresh install/build/full unit suite or browser entry-point test was run after this rebrand. No new actual measured upload rate or full workflow success is claimed.

Main advanced again during synchronization to 58ac8f8b7eb93b2de0d89130d4c3f0b05cf51354 (Pro/Intel); branch-only merge db84a2c8eb35e28df3031aa52a5e69c4cd1b31ad preserves draft #2. The new Plans page has distinct Starter and Pro cards; the test selects Starter by its section and verifies its current-plan status rather than any paid card. Ordinary invite registration remains supported and starts at Trial; added assertions for 30 minutes/recording and 7,200 seconds/month before upgrading. Checked current source retains the 90/600 Starter and branded Radar selectors. Revised harness syntax-check passed again; browser/host limitations unchanged.
