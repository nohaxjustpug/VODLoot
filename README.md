# VODLoot

**Already using 0.2.6?** [Install 0.2.7 once](DESKTOP-UPDATES.md) for automatic downloads and guided feedback. Finish installation when you are ready.

**Mac and Windows · [0.2.7 desktop editor and QuickTime exports](SHORT-FORM.md).** [Tester setup and installer qualification](DESKTOP-BETA.md) · [Hosting and recovery](deploy/README.md) · [Tester links](TESTER-LINKS.md). The [account portal](https://app.vodloot.com/) accepts invited testers. Sign in for protected downloads. General registration and payments remain closed.

[Public source repository](https://github.com/nohaxjustpug/VODLoot) · [Setup and billing](BILLING.md) · [Readiness](STATUS.md)

**The stream ended. The hunt starts now.**

Find the moments worth clipping in an authorized stream, podcast or recording. Radar suggests passages with timestamps and the surrounding transcript. Save a shortlist in Vault, then trim and export one clip or a sequence from the original video.

## Desktop editing

Use Fast or Detailed transcription. Add more recordings while one is processing. Pending jobs run in order on this computer and can be canceled. Keep the app open until the queue is finished. The waiting list lives in memory.

Since 0.2.4 the desktop builds include [reusable source links, project deletion, vertical editing, real bottom videos and timed captions](SHORT-FORM.md). Each desktop installer includes 16 Mega Ramp cuts and four Parkour videos. Both support your own local background video. Open your personal invitation to create a free Pro tester account. In the app, choose **License → Connect account**, then approve the matching device code in your browser.

## Desktop storage and setup

VODLoot uses an encrypted workspace on both systems. Keep the same computer login and a copy of your original media. Full-drive encryption remains useful for the rest of the computer and is optional for the app. Only the server and operator recovery tools still require their protected volumes. Opening the Windows installer again offers **Uninstall** for an existing copy. On macOS quit VODLoot and move the app to Trash. Both paths keep saved projects.

## Account and licensing test

The [Mac](https://vodloot.com/download#mac) and [Windows](https://vodloot.com/download#windows) guides explain supported hardware, eligibility and installation. Requests go to Netlify Forms. After approval, a selected tester can register once through their email-bound invitation, download the appropriate build in **Desktop** and approve a one-time code from **License** in the app. Free tester Pro uses no payment details or Terminal commands. The designated owner signs in privately and also receives Pro.

Use the [paired build guide](DESKTOP-BETA.md#reproduce-on-the-release-mac) for the candidates. Recording analysis, editing and projects stay on the desktop. The separate [Mac account walkthrough](desktop/ACCOUNT-GUIDE.md) covers earlier internal builds and the founder connection. Their local service addresses and private helper files are unsuitable for tester distribution. Billing tests and the web editor below use separate development profiles.

## Original Mac desktop preview

Start with the [founder walkthrough and build guide](desktop/README.md). The preview edits and transcribes on Apple Silicon. It uses its own workspace and includes Pro tools locally. The hosted app, public site and Stripe testing instructions below remain available during the transition. See [the migration order](PLAN.md#desktop-transition-and-retirement-order) before removing old services.

## Automatic marketing updates

[vodloot.com](https://vodloot.com/) uses the existing [Netlify project](https://app.netlify.com/projects/vodloot/deploys) linked to this GitHub repository. Push approved site changes to `main`. No manual upload or DNS change is needed.

1. Keep the base at the repository root. [netlify.toml](netlify.toml) runs `node --test tests/marketing.test.ts && npm run build:site` and publishes only `marketing-dist`. Never publish the default private app build or add private app secrets to this project.
2. Check the **Production** deploy for the pushed Git SHA and confirm it is published. A **Deploy Preview** belongs to a pull request. For a missing `build:site` on an older preview, bring that branch up to date with main. For a contributor block, verify the GitHub account connected to the Netlify team member and review the blocked deploy under that account. Keep contributor checks enabled.
3. [Build filtering](scripts/skip-marketing-build.sh) skips app-only changes and internal marketing Markdown and CSV files when a previous Git revision is available. Missing history or an explicit rebuild runs the build. Update the input paths and [filter tests](tests/netlify.test.ts) together as site dependencies change.
4. Confirm the published domain, pricing, Mac and Windows guides, and both **testers** and **affiliates** forms. Verify the tester form includes `platform`, `mac` and `windows`. Keep form detection on. After a domain change, rebuild and check canonical links. Check the dashboard and monitored inbox separately to verify delivery.

## Review the marketing site and Stripe checklist

For the original manual setup and recovery, use the [two-page publication guide](WEBSITE-LAUNCH.pdf) or [editable HTML](WEBSITE-LAUNCH.html) for Zoho aliases, Netlify, form notifications, DNS and rollback. Review [tester requests](http://127.0.0.1:44177/testers.html) and [affiliate interest](http://127.0.0.1:44177/affiliates.html) as separate lists. The local preview validates entries without sending anything.

Open the [local site](http://127.0.0.1:44177/), [pricing](http://127.0.0.1:44177/pricing.html) or [support](http://127.0.0.1:44177/support.html). The sample needs no account, recording, keys or backend. For the owner, open [the printable Stripe checklist](STRIPE-VERIFICATION.pdf) or open [the HTML guide](STRIPE-VERIFICATION.html) in a browser to copy the suggested business description. Keep both guides private.

From the repository root use Node 24.12 or later in the 24 series. On the prepared Mac you can run `export PATH="$PWD/.tools/node-v24.12.0-darwin-arm64/bin:$PATH"`. On a fresh checkout run `npm ci` first. Start with `npm run site` and stop with Ctrl+C. Restart after edits. For automated checks use `npm run test:site` with Chrome installed or set `CHROME_PATH` to its executable. Run `npm run build && npm run test:motion` to check scrolling, keyboard focus, workspace navigation and cut movement across both motion preferences in local Chrome. Run `npm run print:verification` to regenerate the guide from HTML.

- `npm run build:site -- --preview` writes 20 local files to `marketing-preview/`. This draft has no inbox, is marked for review and uses root-relative links. Use the local server above to read it.
- `npm run build:site` prepares the free beta site in `marketing-dist/` using three public values for a local release build. Use the approved HTTPS origin with no trailing slash for `VODLOOT_SITE_ORIGIN`, the intended public inbox for `VODLOOT_SUPPORT_EMAIL` and the actual policy copy revision date in YYYY-MM-DD format for `VODLOOT_POLICY_DATE`. These checks validate format only. Neither build publishes anything.
- Before release review [the business and policy checklist](BILLING.md). With separate approval, serve only the contents of a fresh `marketing-dist/` at the public origin root. Configure HTTPS and the response headers from `scripts/marketing.ts`. Keep the private app, source repository and operator files separate. Verify every link and download on the actual host, email delivery, privacy disclosures and the absence of account or upload routes.

### Rebuild the Netlify folder

For the current copy, run the following from the repository root. Update the date when the text changes.

```sh
unset VODLOOT_PUBLIC_APP
VODLOOT_SITE_ORIGIN=https://vodloot.com VODLOOT_SUPPORT_EMAIL=support@vodloot.com VODLOOT_POLICY_DATE=2026-12-28 npm run build:site
```

The 23 files include nine HTML pages, security headers, a sitemap and robots.txt. To recreate the optional transfer ZIP use `(cd marketing-dist && zip -X ../VODLoot-website.zip *)` with a fresh archive. Unzip before using Netlify Drop. Never include the release archive, guides or other files in the upload folder. Confirm the alias works both ways before release. Policy dates denote content updates. Obtain approval separately. The upload makes the site public immediately.

Netlify must detect both static forms. With detection off, the buttons stay disabled and email remains available. Turn on detection and redeploy. Test the notifications to Zoho and check each entry in Netlify Forms. Respond only about the requested program, review each list monthly and remove withdrawn or finished requests from Netlify and the inbox. Never import contacts into source control. No invitations, offers, purchases or approval decisions are automated.

After the private host has been reviewed and public access is approved, set `VODLOOT_PUBLIC_APP=https://app.vodloot.com` instead of the unset step and rebuild. This enables the app link in the header, homepage and pricing page. Recheck the app, access terms and pricing copy separately before enabling self-service signup or sales.

## Returning to the earlier local web workspace

VODLoot uses the same accounts, projects and subscriptions as the previous local build. Restart the launcher you used before and reopen the same address in the same browser profile. Keep your existing project folder, `.firstcut-*` directories and `FIRSTCUT_*` settings in place. You don’t need to move data or create a new account. The [design guide](DESIGN.md) covers the V-shaped thunderbolt and darker Ultraviolet palette. New [Stripe test checkouts](BILLING.md) show VODLoot and the selected Starter or Pro plan. The local Stripe profile name stays the same.

## Try the new Radar model

Import an authorized recording or transcript. Open **Radar → View context** to check the proposed cut against the surrounding lines. Older completed projects keep their saved moments and edits. Choose **Analyze a copy with the new model** to reuse the existing transcript in a new project without using transcription minutes. The copy counts toward project storage. Reattach the source recording to edit or export video.

## Test subscriptions and hosting

On this prepared Mac open [Plans](https://127.0.0.1:44174/#plans) or choose **Upgrade** in the signed-in workspace. Compare Trial (30 minutes per recording, 120 per UTC month), Starter (90 and 600 minutes, $14.99 USD per month) and [Pro](https://127.0.0.1:44174/#plans/pro) (90 and 1,200 minutes, $29.99 USD per month with Intel Lite). Applicable tax is additional. Choose **Continue to Stripe** for Starter or **Get Pro with Stripe** for Pro and use [Stripe test details](https://docs.stripe.com/testing) only. Billing is in test mode. Settings manages the test subscription.

The regular launcher uses the approved Stripe test profile when the local Stripe executable is installed. If the executable is absent, billing defaults to off. The simulator is available explicitly with `npm run beta:local`. Stop any earlier preview before changing modes. Simulated plans do not transfer to Stripe. The same projects and used minutes stay available. [Setup and test instructions](BILLING.md)

The [standalone private host](HOSTING.md) serves the production build on a separate loopback port, with browser-prepared speech audio and bounded CPU workers. See [benchmark and test results](STATUS.md), [hosting cost comparisons](HOST-COSTS.md) and [security and recovery checks](HOST-REVIEW.md).

## Open this prepared Mac workspace

Open [the local product](http://127.0.0.1:44173). To restart it, double-click `start-local.command` or run `./start-local.command` from this directory. The launcher uses the project-local Node runtime if present. Stop the preview with Ctrl+C.

## Try the private account workspace

Double-click `start-private.command` or run `./start-private.command`, then open [the private workspace](https://127.0.0.1:44174). Visitors can inspect an original sample cut and its transcript before choosing **Create account** or **Sign in**. New accounts need a tester link or ordinary invitation code issued for their email address. Once signed in, the home address opens Radar, where you can import a source or pick up an existing project. Sign out in Settings to return to the visitor page.

As the local operator, open a terminal in this checkout using Node 24. On this prepared Mac you can first run `export PATH="$PWD/.tools/node-v24.12.0-darwin-arm64/bin:$PATH"`. Use a different, unused email for each rehearsal. The example addresses below are placeholders.

### Owner access and choosing Pro

The designated owner account has free Pro automatically in the private workspace. Reload and open **Settings → Owner access → Open Intel Lite**. The server checks the existing owner binding. Owner dashboard verification is still required for administrative data. Revoking the designation removes the owner benefit. During recovery, restore the operator binding separately after verifying identity.

To rehearse a paid plan use an ordinary invitation and a different account. In **Plans** choose **Get Pro with Stripe**. To switch away from a pending checkout choose **Change plan → Close checkout**. If a charge has completed, the app checks what Stripe recorded before offering a new checkout. A paid subscription must end before opening another tier.

### Free Pro tester links

For the hosted beta, use the [owner dashboard](https://admin.vodloot.com/) on a phone or computer. Sign in with the enrolled passkey and designated account. **Form requests** shows tester and affiliate interest from Netlify. **Tester access** manages single-use invitations and revocation. [Review requests and manage access](TESTER-LINKS.md#review-requests-from-a-phone-or-computer). For a consenting tester, choose **Approved** and **Approve & email invite**. The dashboard sets **Link sent** when Resend accepts the email. Send manually created links privately. The original Mac shortcut remains available for fallback access.

For a separate local development workspace, the first command prints a private, single-use link. The second withdraws a pending link or ends free access in that workspace.

```sh
npm run access -- tester tester@example.invalid
npm run access -- end-test tester@example.invalid
```

Open the link while signed out, enter the matching email and choose a password. The link expires in 24 hours. Reissuing an invitation invalidates the previous one for that email. If you refresh before signing up, reopen the original link. The app clears the secret from the address bar. The local command does not send email. Keep the link private. The default address works on this Mac only. For a future approved private host, set `VODLOOT_PRIVATE_ORIGIN` to its trusted HTTPS origin on both server and operator shells and point `FIRSTCUT_ACCOUNT_DIR` at the same private workspace as the server. External invitations remain on hold.

Testers get all customer features with Pro limits even when billing is off. No card, renewal or owner access. Ending access returns the account to Trial with its usage, projects and workspace download intact. The link expiry governs signup only. End each grant explicitly when testing ends.

### Track results in Intel Lite

With Pro or a tester account, save a clip and choose **Vault → Log post**. Select a platform and enter the published date, views, likes, comments and shares. Retention and an HTTPS post link are optional. Use **Intel → Compare posts** to compare two results. Each clip has one editable record per platform. VODLoot does not fetch, publish or sync social posts. Removing a saved clip deletes its linked records. **Settings → Export workspace** includes these records even after a downgrade. The Vault CSV and JSON remain clip exports.

### Trial signup and payment testing

Use an ordinary invitation for a separate account to rehearse checkout.

```sh
npm run access -- invite founder@example.invalid
```

Select **Create account**, paste the printed code and choose a password of 12–128 characters. For an existing account, the operator can verify the account holder’s identity and run `npm run access -- recover founder@example.invalid`. Choose **Reset password** and paste that recovery code. Invitations expire after 24 hours and recovery codes after 30 minutes. Each works once. Reissuing a code for the same purpose replaces the previous one. A completed reset signs out all sessions for the account and preserves its projects. Codes are shown in the operator terminal and never emailed by the app. Existing demo projects remain on port 44173.

In **Settings**, each account can see its usage and delete projects. The local trial allows 20 projects, 32 MiB of project data across the account, 8 MiB per saved project and 120 transcription minutes per UTC calendar month. The 32 GiB recording limit applies to temporary video input. Media files are separate from saved project data. The account database lives in `.firstcut-private/accounts.sqlite` beside the checkout, outside the web root. Set `FIRSTCUT_ACCOUNT_DIR` in the launching shell to choose a dedicated private directory. Use this service on loopback for local evaluation.

### Process a recording in the background

After pulling this update, run `npm ci` in the checkout for the new audio dependency, then start the private workspace. Its first start upgrades the account database to version 7 automatically. A fresh machine also needs the [speech setup](#automatic-transcription-on-this-mac).

1. In **Radar → Import recording**, select your authorized video, confirm permission and choose **Transcribe and analyze**. For supported MP4 and MOV recordings the browser copies the AAC track locally. If extraction fails or the compressed track exceeds 128 MiB, you can explicitly allow the full video transfer to this Mac or cancel and supply an audio export instead.
2. **Wait for the import to appear in Radar’s recording queue before closing the tab.** Keep the Mac awake and VODLoot running. You can switch projects, use Vault or close the browser. Radar shows your place and an approximate time to start once progress or past completions give enough evidence. You can cancel a waiting or running import. Optional **Notify me** alerts require browser permission and an open background tab.
3. Return to Radar for the analyzed project. For browser editing after a reload, reattach the original video. Video exports still run in the foreground.
4. Two speech workers share the private workspace. Up to four uploads, waiting jobs or running jobs per account and 16 overall can be outstanding. Wait for a slot or cancel an import if you reach that limit. The separate browser-storage demo handles one recording at a time and needs the tab to stay open.

### Recover a recording or export your workspace

Open **Settings → Recent recording imports** to see the last ten attempts and the seconds each counted. On restart, VODLoot requeues accepted work from the same private directory and retries an interrupted worker up to twice. A partial upload needs to be selected again. Check Radar before retrying if the connection broke. Saving the analyzed project and counting its seconds happen in one transaction. Failed and canceled jobs release reservations. Restoring a separate backup requires resubmitting any unfinished imports.

**Settings → Export workspace** downloads `vodloot-workspace.json` with your saved project records, transcripts, cuts, notes, feedback, Intel posts and usage. Keep downloads somewhere private. **Delete account** requires your current password and the word `DELETE`. It removes your live account and its projects, sessions and usage. Finish or cancel an active recording import first. Earlier operator backups and files you already downloaded have separate lifetimes.

### Owner dashboard and secure setup

For a separate local owner setup, start the private preview first. In Finder open **setup-owner.command** on the Mac running VODLoot. The launcher shows the generated local certificate's fingerprint and offers to trust that specific certificate for HTTPS on 127.0.0.1 in your login keychain. Use an existing VODLoot account you control. Enter its email in Terminal and confirm the designation with Touch ID or the Mac account password in the macOS prompt. The server binds the role to the matching internal account ID and signs out its existing sessions. A new workspace starts with no owner. If you need to create an account first, follow the invitation instructions above.

The [local development dashboard](https://127.0.0.1:44238/#owner) displays a read-only report. The [private hosted dashboard](https://127.0.0.1:44240/#owner) also manages testers through the owner Mac connection. Sign in with the designated account. A fresh sign-in unlocks the dashboard for five minutes. Re-enter the account password in that browser after it locks. Each request checks the current owner and session. Hiding the page clears the report and any one-time link. The visible report refreshes every 15 seconds. Choose **Refresh list** for the latest tester changes. An owner workspace export also requires recent authentication. Keep your password private.

The current dashboard shows subscriber tiers, complimentary Pro grants, linked devices and shared feedback, with a six-month usage chart. The earlier web editor also shows active workers, waiting jobs, oldest wait, average wait and processing times, speed relative to playback, recording outcomes, available space, backup and restore times, current accounts, invite redemptions and monthly usage. Counters start with this version. Capacity refusals while speech recognition is busy are counted separately from size, duration and account limits. Recent outcomes reflect the latest state of each job, including retries. A connected, consented study ledger adds aggregate first analysis, export and seven-day retention with missing observations shown. Set `FIRSTCUT_STUDY_CSV` to the private ledger path outside the checkout on FileVault storage and restrict it to your Mac user (0600). Prices and hosting bills are never inferred. After a billing month closes, enter its attributable total in USD with `npm run owner:bill -- YYYY-MM AMOUNT`. The report shows cost per completed import only when counters covered the full month and there was a completion. Invite counts and operational counters have a separate lifetime from the account backup.

For recovery, run `npm run owner -- recover EMAIL` on this Mac, approve the native prompt and use the issued code in **Reset password**. To end ownership run `npm run owner -- revoke` and approve. This revokes active sessions and verification grants. A replacement owner requires a new designation. Owner security history includes up to 200 events from the past 30 days, and the dashboard displays the latest 40. It contains fixed action names and times. Privileged OS users with control of the unlocked Mac are trusted operators.

### HTTPS and backup operations

The private service requires direct HTTPS on loopback. By default the launcher creates a one-year, self-signed local server certificate and a restricted private key in `.firstcut-tls` beside the checkout on verified FileVault storage. The account database and recording scratch must also be on verified encrypted APFS volumes. The HTTP demo on port 44173 is separate. To supply a locally trusted keypair, set both `FIRSTCUT_TLS_CERT` and `FIRSTCUT_TLS_KEY` before startup. Keep the key outside the checkout on encrypted storage with mode 0600. Use your trusted certificate's hostname. Replace the certificate and update trust before it expires. Sign in again after upgrading from the former HTTP workspace. The HTTPS service rejects those older session tokens. [Apple certificate trust settings](https://support.apple.com/guide/keychain-access/change-the-trust-settings-of-a-certificate-kyca11871/mac)

Run `npm run workspace -- status` for a local aggregate report. Follow the [encrypted backup, restore and key rotation guide](OWNER-STORAGE.md) to take and verify a portable backup. The key is held separately. Downloaded JSON, CSV and MP4 files remain under the user's control. Backups omit the operator binding, access tokens, security events, cost records and raw media. Reconcile account deletions and credential changes, then designate the owner again after restoring into a fresh workspace.

## Edit and export video

New desktop users see a short tour on their first visit to Radar. Open **Settings → Replay quick tour** anytime. The four steps cover the editing workflow. The time-limited owner download uses separate files from the [tester release](TESTER-LINKS.md).

1. Import an authorized video and select **Edit clip** on a Radar candidate or a saved Vault moment. **Open cut editor** in Radar starts a manual cut, including on projects without candidates.
2. Play the source, set the start and end in seconds or mark the current playhead, then **Preview cut**. **Export this clip** downloads the current selection.
3. **Add to sequence** saves the cut. Add another range, move cuts up or down, edit their bounds, or remove one. **Play sequence** previews the assembly. **Export sequence** writes one video in the saved order. Choose the file type, quality, resolution and frame rate before either export.
4. The desktop app automatically reopens linked local videos when available. In the browser, reattach the original authorized video on reload. The project keeps ranges, order and a sampled file fingerprint. A recording stays available for the current tab session. Transcript-only projects require a matching video supplied by the operator. Audio-only recordings can be transcribed. The video editor needs a playable picture.

See the [format guide](SHORT-FORM.md#export-a-video) for MP4, MOV, WebM and MKV. For QuickTime, re-export older projects as **MOV · QuickTime**. Keep the editor open and the tab visible during real-time rendering. The export panel shows the current cut and how much of the selected footage has rendered. It shows activity while preparing the video, then confirms when VODLoot hands the file to your browser. **Cancel export** stops a render and keeps your saved cuts. Original retains the source framing. [Format and Captions](SHORT-FORM.md) add portrait layout, split-screen loops and burned-in captions. Manual word timing, frame-accurate cuts and a sequence using multiple source recordings remain future work.

## Start from a clean checkout

Install Node.js 24 LTS (24.12 or newer in the 24.x line) with npm. Open a terminal in this directory and run:

```sh
npm ci
npm run dev -- --port 5173 --strictPort
```

Open [VODLoot on this device](http://127.0.0.1:5173). Stop the server with Ctrl+C. The initial package install requires internet access. After installation the application runs offline. The sample and transcript-import paths require no model download. Recording import uses the one-time setup below.

## Automatic transcription on this Mac

For a first test, use the included [original 20-second workshop video](examples/clock-workshop.mp4), which contains synthesized English speech and a solid-color picture. Choose **Import recording**, select an authorized file, confirm permission and choose **Transcribe and analyze**. VODLoot generates a timestamped English transcript on the Mac and opens Radar. The import window shows the current step and elapsed time. Upload and speech-recognition percentages come from bytes received and updates from Whisper. Audio preparation and timestamp checking show activity until the next step begins. Cancel stops the local job. Review the words and boundaries against the recording before editing. Recordings can contain up to 30 minutes of audio on Trial or in the demo, and 90 minutes on Starter, and occupy up to **32 GiB** (about 34 GB). For example, a 30-minute recording averaging 50 Mb/s is about 11.25 GB. Keep enough free disk space on the Mac for a temporary copy of the file plus 512 MiB of working space. The importer accepts WAV, MP3, M4A, MP4 and MOV when the installed macOS decoder can read the audio track. For an unsupported codec, export a WAV or M4A from your editor.

The prepared workspace already has the speech model. On a clean Mac checkout, install CMake and the Xcode command-line tools, then run:

```sh
npm run setup:transcription
```

The setup script downloads checksummed whisper.cpp 1.8.3 source and the English base model (about 141 MiB), then builds a CPU executable in `.tools/speech/`. After setup, recognition works offline. Start with the local launcher or the documented Vite commands. Each job uses a separate working directory. The private queue retains the submitted media on the verified encrypted volume until the job completes, fails or is canceled. The worker removes the temporary input, normalized audio and intermediate cues. Startup checks for abandoned work. The demo saves project data in your browser. The account workspace saves it in the local account database. A static file host by itself cannot run the recognition endpoint. [Upstream speech recognizer](https://github.com/ggml-org/whisper.cpp)

## First run

1. Choose **Explore sample** for an original repair-club story. Radar runs the experimental local model and displays real cue ranges. Selecting a timeline interval moves focus to the matching candidate. Open its context to check the surrounding lines.
2. Choose **Import transcript**, give the project a name and paste timestamped text or choose a UTF-8 SRT, VTT or TXT file. The optional candidate duration controls default to 15–90 seconds. Confirm your permission to process the material, then choose **Analyze transcript**.
3. Save a candidate to **Vault**. Edit its tags, notes and planned/used/skipped status. Search the saved queue or choose a project. Export CSV or JSON and open `vodloot-vault.csv` or `vodloot-vault.json`. Millisecond boundaries and source IDs support handoff to an editor.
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

See the [community recruitment and affiliate proposal](phase3/community-pilot.md) for the approval sequence. Start with the [beta field guide](phase3/guide.md). In a signed-out window, open one of the [three visitor messages](phase3/demos.md) and try its sample passage. Signing in takes you to Radar. In Settings, choose **Write feedback** to download optional answers as `vodloot-study-feedback.json`. Sharing that file is a separate choice. There is no automatic study enrollment or event collection.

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
npm run test:radar
npm run build
npm run test:e2e
npm run test:accounts
npm run test:owner
npm run test:owner-live
npm run test:restore
npm run test:editor
# On macOS after speech setup (requires Swift, Chrome and the Samantha system voice):
npm run test:recording
npm run test:billing
npm run test:plans
npm run test:intel
npm run test:stripe-lifecycle
npm run test:stripe-lifecycle -- pro
npm run test:starter
# Optional complete 90-minute recognition run
FIRSTCUT_TEST_LONG=1 npm run test:starter
npm run test:host-browser
FIRSTCUT_WORKERS=2 FIRSTCUT_THREADS=2 npm run test:host
FIRSTCUT_TEST_HOST=1 FIRSTCUT_TEST_SPEECH=1 npm run test:restore
npm run test:restart
npm run test:queue
# Optional 30-minute recording made from repeated original workshop speech
FIRSTCUT_TEST_LONG=1 npm run test:queue
FIRSTCUT_TEST_SPEECH=1 npm run test:restore
FIRSTCUT_TEST_SPEECH=1 npm run test:accounts
npm run preview -- --port 44173 --strictPort
```

Open [the production preview](http://127.0.0.1:44173). Development and preview use separate browser storage because they use different ports. The build is in `dist/`. Vite serves only the loopback interface through these commands.

## Implementation

- `src/extract-audio.ts` loads [Mediabunny 1.66.8](https://registry.npmjs.org/mediabunny/-/mediabunny-1.66.8.tgz) on demand for MP4 and MOV imports. [License and source](public/third-party.txt).
- `server/recording-queue.ts` and `server/queue-store.ts` coordinate the SQLite queue, account-scoped reads, recovery, cancellation and worker processes. `src/recording-queue.ts` refreshes status and loads completed projects without replacing edits.

- `server/transcribe.ts` handles rights-confirmed, same-origin loopback recording requests, uses macOS to decode audio and runs the local model. Exports include `transcript_origin` to distinguish supplied text from recognized speech.
- `src/engine.ts` owns parsing, the original fixture, the provider interface and source-grounded candidate scoring. Providers nominate cue IDs. The engine validates contiguous evidence and constructs quotes, bounds and context from the normalized source. `src/radar.ts` learns a deterministic ranking from 35 original English cut comparisons. It scores alternative boundaries using transcript features, pauses and repetition. The five editorial grades explain aspects of each suggestion. Scores do not predict audience response. Review delivery and visual context in your authorized source.
- `src/store.ts` persists versioned project records in browser storage or the signed-in account database. One transcript belongs to one project. It records authorization, processing status, provider version, saved annotations and feedback. A repeat run of a successful job reuses its result. JSON preserves original strings. CSV prefixes formula-like cells with an apostrophe for spreadsheet safety.
- `src/ui.ts` renders the local workspace and its import, context, review and export controls. The sample is original synthetic material. New projects use local transcript ranking. Imported transcript evidence, saved edits and downloaded files are real.
- `RESEARCH.md`, `PLAN.md`, `DECISIONS.md` and `STATUS.md` cover the evidence, acceptance criteria, architecture and readiness gate.

Public video URL ingestion, hosted transcription, visual and audio highlight scoring, hosted accounts and storage, live payments, automatic social analytics and external alerts remain future work. Do not admit private beta users until the Phase 2 controls and rights review are complete.
