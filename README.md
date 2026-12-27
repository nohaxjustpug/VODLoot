# FIRSTCUT
Be first to the clip. FIRSTCUT is a local workspace for finding, trimming and assembling clips in authorized recordings or timestamped transcripts. Radar builds a reviewable cut list. Vault holds the moments you want to edit.

## Open this prepared Mac workspace

Open [the local product](http://127.0.0.1:44173). To restart it, double-click `start-local.command` or run `./start-local.command` from this directory. The launcher uses the project-local Node runtime if present. Stop the preview with Ctrl+C.

## Try the private account workspace

Double-click `start-private.command` or run `./start-private.command`, then open [the private workspace](http://127.0.0.1:44174). Visitors can inspect an original sample cut and its transcript before choosing **Create account** or **Sign in**. New accounts need an invitation code for their email address. Once signed in, the home address opens Radar, where you can import a source or pick up an existing project. Sign out in Settings to return to the visitor page.

As the local operator, open a terminal in this checkout using Node 24. On this prepared Mac you can first run `export PATH="$PWD/.tools/node-v24.12.0-darwin-arm64/bin:$PATH"`. To create a code for your own test, replace the example email with the address you will enter in the form.

```sh
npm run access -- invite founder@example.invalid
```

Select **Create account**, paste the printed code and choose a password of 12–128 characters. For an existing account, the operator can verify the account holder’s identity and run `npm run access -- recover founder@example.invalid`. Choose **Reset password** and paste that recovery code. Invitations expire after 24 hours and recovery codes after 30 minutes. Each works once. Reissuing a code for the same purpose replaces the previous one. A completed reset signs out all sessions for the account and preserves its projects. Codes are shown in the operator terminal and never emailed by the app. Existing demo projects remain on port 44173.

In **Settings**, each account can see its usage and delete projects. The local trial allows 20 projects, 32 MiB of project data across the account, 8 MiB per saved project and 120 transcription minutes per UTC calendar month. The 32 GiB recording limit applies to temporary video input. Media files are separate from saved project data. The account database lives in `.firstcut-private/accounts.sqlite` beside the checkout, outside the web root. Set `FIRSTCUT_ACCOUNT_DIR` in the launching shell to choose a dedicated private directory. Use this service on loopback for local evaluation.

### Recover a recording or export your workspace

Open **Settings → Recent recording imports** to see the last ten attempts and the seconds each counted. If a private import stops while transcribing, the next server start releases its reserved minutes and removes its abandoned working files. Select the original recording again to retry. If transcription finished before the browser lost its connection, reopen Radar and select the saved project to resume analysis. Saving that transcript and counting the audio seconds happen together.

**Settings → Export workspace** downloads a JSON file with your saved project records, transcripts, cuts, notes, feedback and usage. Keep downloads somewhere private. **Delete account** requires your current password and the word `DELETE`. It removes your live account and its projects, sessions and usage. Finish or cancel an active recording import first. Earlier operator backups and files you already downloaded have separate lifetimes.

### Operator backup and restore drill

From the checkout, select the source with `FIRSTCUT_ACCOUNT_DIR` if you use a custom location. The default is the private workspace beside the checkout. The status command reports aggregate counts and current UTC-month usage. A live backup takes a consistent copy of committed database contents, including changes in SQLite's write-ahead log. [SQLite online backup documentation](https://www.sqlite.org/backup.html)

```sh
npm run workspace -- status
mkdir -p -m 700 ../private-backups
npm run workspace -- backup ../private-backups/founder-checkpoint.sqlite
npm run workspace -- restore ../private-backups/founder-checkpoint.sqlite ../restored-private
FIRSTCUT_PRIVATE_ACCOUNTS=1 FIRSTCUT_ACCOUNT_DIR="$PWD/../restored-private" npm run preview -- --port 44175 --strictPort
```

Use a fresh backup filename and a fresh restore directory each time. Open the restored preview in a separate browser profile, sign in with credentials valid at the time of the snapshot, and check Radar, Vault, a saved sequence and usage. Keep the live workspace in place during the drill. Close the restored preview with Ctrl+C when finished.

Backups contain password hashes, account addresses, transcripts, edits and usage. They exclude original media, session tokens and invitation/recovery codes. In-progress jobs reopen as interrupted. A restore returns the workspace to its snapshot date, which can bring back deleted data or an earlier password. Reconcile subsequent deletions and password changes before putting any restored workspace into service.

These manual snapshots have owner-only file permissions and require private encrypted storage and an operator-managed retention period. The app supplies neither encryption nor scheduled expiry. After an abrupt stop of the backup utility, a private staging directory named `.firstcut-backup-*` or `.firstcut-restore-*` may remain beside the selected output. After confirming the utility has exited, inspect and remove its abandoned staging directory. Treat it as sensitive because a partial copy can contain credential digests.

The private server writes selected account, project and import events to its terminal with only a timestamp, event name and response status. Use the status command for totals. Hosted alerting, log retention and scheduled encrypted backups still need an approved operating environment.

### Local HTTPS

To test with your own locally trusted certificate, set `FIRSTCUT_TLS_CERT` and `FIRSTCUT_TLS_KEY` in the launching shell to the PEM certificate and private-key paths, then run `./start-private.command`. Keep the key outside the checkout. Use the HTTPS address matching the certificate on port 44174. The server sets a Secure session cookie on a direct TLS connection. The ordinary founder launcher continues to use loopback HTTP. Hosted admission and public network access require a separate review.

## Edit and export video

1. Import an authorized video and select **Edit clip** on a Radar candidate or a saved Vault moment. **Open cut editor** in Radar starts a manual cut, including on projects without candidates.
2. Play the source, set the start and end in seconds or mark the current playhead, then **Preview cut**. **Export this clip** downloads the current selection.
3. **Add to sequence** saves the cut. Add another range, move cuts up or down, edit their bounds, or remove one. **Play sequence** previews the assembly. **Export sequence** downloads one MP4 in the saved order.
4. On returning after a reload, reattach the original authorized video. The project keeps ranges, order and a sampled file fingerprint. A recording stays available for the current tab session. Transcript-only projects require a matching video supplied by the operator. Audio-only recordings can be transcribed. The video editor needs a playable picture.

Use current desktop Chrome for verified MP4 export. Keep the editor open and the tab visible during real-time rendering. The export panel shows the current cut and how much of the selected footage has rendered. It shows activity while preparing the MP4, then confirms when FIRSTCUT hands the file to your browser. **Cancel export** stops a render and keeps your saved cuts. The export retains the source framing. Adjustable vertical crop, editable captions, frame-accurate cutting and mixing multiple recordings are future work.

## Start from a clean checkout

Install Node.js 24 LTS (24.12 or newer in the 24.x line) with npm. Open a terminal in this directory and run:

```sh
npm ci
npm run dev -- --port 5173 --strictPort
```

Open [FIRSTCUT on this device](http://127.0.0.1:5173). Stop the server with Ctrl+C. The initial package install requires internet access. After installation the application runs offline. The sample and transcript-import paths require no model download. Recording import uses the one-time setup below.

## Automatic transcription on this Mac

For a first test, use the included [original 20-second workshop video](examples/clock-workshop.mp4), which contains synthesized English speech and a solid-color picture. Choose **Import recording**, select an authorized file, confirm permission and choose **Transcribe and analyze**. FIRSTCUT generates a timestamped English transcript on the Mac and opens Radar. The import window shows the current step and elapsed time. Upload and speech-recognition percentages come from bytes received and updates from Whisper. Audio preparation and timestamp checking show activity until the next step begins. Cancel stops the local job. Review the words and boundaries against the recording before editing. Recordings can contain up to 30 minutes of audio and occupy up to **32 GiB** (about 34 GB). For example, a 30-minute recording averaging 50 Mb/s is about 11.25 GB. Keep enough free disk space on the Mac for a temporary copy of the file plus 128 MiB of working space. The importer accepts WAV, MP3, M4A, MP4 and MOV when the installed macOS decoder can read the audio track. For an unsupported codec, export a WAV or M4A from your editor.

The prepared workspace already has the speech model. On a clean Mac checkout, install CMake and the Xcode command-line tools, then run:

```sh
npm run setup:transcription
```

The setup script downloads checksummed whisper.cpp 1.8.3 source and the English base model (about 141 MiB), then builds a CPU executable in `.tools/speech/`. After setup, recognition works offline. Start with the local launcher or the documented Vite commands. The service uses a temporary working directory for one job at a time. It removes the source copy, normalized audio and intermediate cues when the request completes, fails or is canceled. The demo saves project data in your browser. The account workspace saves it in the local account database. A static file host by itself cannot run the recognition endpoint. [Upstream speech recognizer](https://github.com/ggml-org/whisper.cpp)

## First run

1. Choose **Explore sample** for an original repair-club story. Radar runs the deterministic mock and displays real cue ranges. Selecting a timeline interval moves focus to the matching candidate. Open its context to check the surrounding lines.
2. Choose **Import transcript**, give the project a name and paste timestamped text or choose a UTF-8 SRT, VTT or TXT file. The optional candidate duration controls default to 15–90 seconds. Confirm your permission to process the material, then choose **Analyze transcript**.
3. Save a candidate to **Vault**. Edit its tags, notes and planned/used/skipped status. Search the saved queue or choose a project. Export CSV or JSON and open the downloaded file. Millisecond boundaries and source IDs support handoff to an editor.
4. Give candidate feedback from Radar. Report your own estimate of time saved. A sample review is a demonstration and supplies no customer evidence.
5. Delete a project in **Settings** to remove its transcript, jobs, saved moments and feedback from the current workspace. Exported downloads stay on disk.

Original pasted input for a quick import:

```text
[00:00–00:12] Why did the seed library keep a calendar beside the envelopes? Every packet carried a return date.
[00:12–00:26] Instead of borrowing seeds for a week, gardeners kept them through harvest and returned seeds from their strongest plants.
[00:26–00:41] By winter the drawer held three new varieties. Each envelope told the next gardener when the plants had flowered.
```

Start-only lines use the next supplied timestamp as the boundary. Include a final timestamp on its own or an explicit final end time. Untimed notes cannot produce candidates. The parser accepts up to 1 MiB, four hours, 5,000 cues and 8,000 characters per cue. In demo mode browser storage quotas can impose a lower practical limit. Use one tab and the same browser, profile, hostname and port for repeat visits. Clearing site data or ending an incognito session may erase work. Local browser storage provides no account isolation, backup or encryption by the application.

## Rehearse the Phase 3 demand test

Start with the [beta field guide](phase3/guide.md). In a signed-out window, open one of the [three visitor messages](phase3/demos.md) and try its sample passage. Signing in takes you to Radar. In Settings, choose **Write feedback** to download optional answers to your own device. Sharing that file is a separate choice. There is no automatic study enrollment or event collection.

The [interview sheet](phase3/interview.md) walks the moderator through observing a timed task and asking about one proposed price. For an approved cohort, keep the completed CSV outside the repository. Run the following from the checkout to verify the blank template. To review real consented observations later, substitute the path to the private CSV. [Recording rules and denominators](phase3/metrics.md)

```sh
npm run study:report -- phase3/metrics.csv
```

## Verification and production preview

The browser test requires installed Google Chrome. Set CHROME_PATH to a compatible Chromium executable if needed. From a clean checkout:

```sh
npm ci
npm run lint
npm run typecheck
npm test
npm run build
npm run test:e2e
npm run test:accounts
npm run test:restore
npm run test:editor
# On macOS after speech setup (requires Swift, Chrome and the Samantha system voice):
npm run test:recording
npm run test:restart
FIRSTCUT_TEST_SPEECH=1 npm run test:restore
FIRSTCUT_TEST_SPEECH=1 npm run test:accounts
# HTTPS browser regression with a temporary local certificate (requires OpenSSL):
FIRSTCUT_TEST_TLS=1 npm run test:accounts
npm run preview -- --port 44173 --strictPort
```

Open [the production preview](http://127.0.0.1:44173). Development and preview use separate browser storage because they use different ports. The build is in `dist/`. Vite serves only the loopback interface through these commands.

## Implementation

- `server/transcribe.ts` handles rights-confirmed, same-origin loopback recording requests, uses macOS to decode audio and runs the local model. Exports include `transcript_origin` to distinguish supplied text from recognized speech.
- `src/engine.ts` owns parsing, the original fixture, the provider interface and source-grounded candidate scoring. Providers nominate cue IDs. The engine validates contiguous evidence and constructs quotes, bounds and context from the normalized source. English lexical heuristics rank candidates on five ordinal dimensions. The score measures the rubric only. Review delivery and visual context in your authorized source.
- `src/store.ts` persists versioned project records in browser storage or the signed-in account database. One transcript belongs to one project. It records authorization, processing status, provider version, saved annotations and feedback. A repeat run of a successful job reuses its result. JSON preserves original strings. CSV prefixes formula-like cells with an apostrophe for spreadsheet safety.
- `src/ui.ts` renders the local workspace and its import, context, review and export controls. Sample and imported projects both use simulated editorial analysis. Imported transcript evidence, saved edits and downloaded files are real.
- `RESEARCH.md`, `PLAN.md`, `DECISIONS.md` and `STATUS.md` cover the evidence, acceptance criteria, architecture and readiness gate.

Public video URL ingestion, hosted transcription, model-based moment ranking, hosted accounts and storage, payments, Intel and alerts remain future work. Do not admit private beta users until the Phase 2 controls and rights review are complete.
