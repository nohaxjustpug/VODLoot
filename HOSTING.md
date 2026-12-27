# Private host rehearsal

The executable in `scripts/host.ts` serves the built app and its API over HTTPS on **127.0.0.1:44175**. It needs no public listener, separate database, object store or queue broker. This is a single-machine staging exercise. Keep it private. The Mac private preview on 44174 still uses the Mac audio tools. The hosting service has a separate workspace and accepts only browser-prepared audio.

## Prepare a rehearsal machine

Use a dedicated, unprivileged service user. Install Node 24.12 or newer in the 24.x line, npm, a C++ compiler, CMake, make, curl, tar, shasum, OpenSSL and ps. The Linux benchmark also needs espeak-ng, procps and util-linux. For a Linux rehearsal, place persistent data, TLS key, backup scratch and the test temporary directory on an encrypted filesystem mounted directly on LUKS. The service checks the device behind each protected path with findmnt and the kernel's device-mapper UUID. Other layouts including opaque provider encryption, LVM layered over LUKS and ordinary container volumes fail closed. This identity check alone cannot verify the encryption configuration, swap, snapshots or key custody. Inspect those separately. The existing Mac path checks FileVault on APFS.

Fetch the reviewed private repository commit. Use a separate read-only deploy identity when approved. Keep the checkout separate from the service data and keys. In production planning, use an immutable build and a separate runtime account. No GitHub push triggers deployment.

From this checkout on the prepared Mac, use `export PATH="$PWD/.tools/node-v24.12.0-darwin-arm64/bin:$PATH"` if needed. Prepare a clean checkout with the following commands.

```sh
npm ci
npm run setup:transcription
npm run build
```

Set these paths to private, operator-owned directories on the verified volume. Create a dedicated empty account directory and a separate temporary directory with mode 0700. Example paths assume those directories already exist. On the prepared Mac the default rehearsal workspace lives beside the checkout. Set FIRSTCUT_ACCOUNT_DIR explicitly in every shell using the access or backup commands.

```sh
export FIRSTCUT_ACCOUNT_DIR=/srv/firstcut-private/rehearsal
export TMPDIR=/srv/firstcut-private/tmp
export FIRSTCUT_WORKERS=1
export FIRSTCUT_THREADS=2
export FIRSTCUT_BILLING=off
npm run host
```

The default local certificate is generated in `.firstcut-tls` beside the checkout. If that parent directory is outside verified storage, configure both FIRSTCUT_TLS_CERT and FIRSTCUT_TLS_KEY with a dedicated local pair. The unshared private key must belong to the operator and have mode 0600. The operator needs to verify and trust the local certificate separately. Keep a minimum of 2 GiB free at startup and monitor disk space. The host intentionally binds only to loopback. Check the root page and `/api/workspace-mode` for private accounts and portable audio. A signed-out queue request must return 401. Stop with Ctrl+C. Wait for graceful shutdown before restarting. Never point two releases with different worker limits or media formats at the same live workspace.

1. Set a limit of one or two workers with one to four CPU threads each. Start with one worker on two virtual cores. Compare two workers on four cores and 8 GB of RAM. [Candidate costs and assumptions](HOST-COSTS.md)
2. Keep the original video local. The browser decodes supported audio to a single 16 kHz mono PCM track. Per recording the current limit is 30 minutes and 57,600,044 bytes over the wire, including the header. Up to 16 admissions total and four per user bound concurrent input to about 879 MiB, excluding project storage, backup scratch, and abandoned files. The server rejects noncanonical uploads. Browser codec support varies. No video fallback is offered on this host.
3. Use an isolated workspace, no real media, and synthetic sessions for the drills. The benchmark runs its own server on an ephemeral port and removes its own fixtures. The speech tools and the compiled build must be available. The browser suite requires Chrome. The encrypted backup drill requires the same private storage layout.

```sh
FIRSTCUT_WORKERS=1 FIRSTCUT_THREADS=2 npm run test:host
FIRSTCUT_WORKERS=2 FIRSTCUT_THREADS=2 npm run test:host
FIRSTCUT_WORKERS=2 FIRSTCUT_THREADS=2 FIRSTCUT_TEST_LONG=1 npm run test:host
npm run test:host-browser
FIRSTCUT_TEST_HOST=1 FIRSTCUT_TEST_SPEECH=1 npm run test:restore
```

The short test submits 365 seconds across six accounts. The long test replaces the two longest clips with two 30-minute loops of the original synthetic interview. Report queue time, total time through project commit, response times, observed memory, failed requests, usage and cleanup separately. RSS includes the fixture generator and may count shared pages twice. Desktop loopback and generated speech cannot predict network upload time, noisy-source recognition quality or shared VM throttling.

## Before a remote release

The [host review](HOST-REVIEW.md) and [storage procedure](OWNER-STORAGE.md) remain mandatory rehearsal inputs. Stop on a missing media tool, failed storage verification, unexpected quota, incorrect account access or failed restore. Save an encrypted verified backup before any migration. Test restoring to a fresh directory with the matching application version before switching. Never downgrade an upgraded live database in place.

Still needed are a target Linux run, approved public identity and origin design, Linux owner verification, independent security review, monitored service supervision, trusted network rate limiting, backup retention and restore to another machine, rights and privacy terms, and explicit approval for invitations. A GitHub repo and this local service alone do not grant external tester access.
