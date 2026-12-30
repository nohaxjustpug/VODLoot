# Decisions

## Public search visibility · 30 December 2026

Use https://vodloot.com as the primary host. Keep extensionless links, canonical URLs, social previews and sitemap entries consistent. Keep existing .html bookmarks working. Redirect the default Netlify hostname to the primary domain and exclude branch previews from indexing. Keep the public site free of tracking scripts. Use the actual sample transcript to explain how to choose clip boundaries. The search release preserves the beta and affiliate interest forms. Search Console verification, indexing and ranking are separate checks.

## Desktop updates and owner recovery · 29 December 2026

Use separate keys for update authenticity, license issuance and dashboard recovery. Only the public update verification key ships in the app. The release signer stays with the owner. Require a linked device with an owner or tester grant, verify the release before and after downloading, and require the user to choose when to open the platform installer. Keep operating system file provenance and security checks intact. The current installer formats and signing status rule out silent replacement through the [standard Electron updater](https://www.electronjs.org/docs/latest/api/auto-updater).

Keep review participation optional. Preserve the existing three-comment format for earlier apps. Keep the decision to pay separate from whether a tester would use the tool again. Keep sharing distinct from saving a local file.

Retain 28 automatic dashboard archives on encrypted server storage and verify a second copy on the owner's Mac. Retain existing account backup schedules and manual copies. Use an operator-assisted restart after encrypted storage is unlocked. This release has no automatic recovery from total host loss.

## Tester invitations by email · 29 December 2026

Use one owner action for one eligible, consenting request. The app supplies the email address from the stored form. An explicit approval creates a 24-hour link and sends the setup instructions. No mail on receipt, page load, editing notes, status changes alone or prior approvals. Only a successful provider response with a message identifier records the sent date. Never automatically resend or cancel a link following an uncertain response. Retain the manual invitation and revocation controls.

Use [Resend](https://resend.com/docs/dashboard/domains/introduction) for outgoing invitations. Set From and Reply-To to support@vodloot.com. Keep existing inbound mail with Zoho. Its [mail usage policy](https://www.zoho.com/mail/help/usage-policy.html) excludes automated messages. Use a sending-only key restricted to the verified domain. Leave link tracking off. The link is a credential. Do not copy it into the dashboard notes, server logs or project files.

## Owner access from a phone or computer · 29 December 2026

The admin site has its own origin, browser session and allowlist. It requires a user-verified passkey and the designated VODLoot account. An expiring code is issued privately for first enrollment. The existing five-minute owner verification window applies to both the inbox and tester actions. The private session cookie stays on the server. The tester portal has no owner access.

Two verified Netlify forms feed the inbox through a signed notification. The server retains each program’s first request for an email. Repeated deliveries preserve the original date and subsequent decisions. The explicit email action combines approval and delivery. Manual creation and redemption remain separate. Consent is specific to each program. The admin service has no Netlify account token. A separate encrypted-volume store keeps contact reviews out of the desktop app and the account database. Its on-server copies share a failure domain with the original. Independent backup and a restart rehearsal remain open.

## Private tester management · 29 December 2026

Keep the owner off the public portal. A separate private service handles the report and tester changes. The existing service continues to handle sign-in, password verification and device approval so pending device codes remain usable. Both share the current account database. The dashboard has no access to recovery archives or the license signing key. It requires the bound owner and a five-minute verification window. A change must still match the invitation or active tester the owner selected.

Display each invitation or recovery code once for private delivery. Retain only the code digest and record the action without the address or secret in the security log. Pause new issues when either installer, encrypted storage, monitoring or recovery checks fail. Keep cancellation and revocation available during a pause. Revocation preserves accounts and local projects. The dashboard runs for the current server boot and must be recovered with the paired service.

## Invite-only beta · 29 December 2026

After testing both desktop builds, the founder approved closing the temporary download early. Use one HTTPS account portal for device linking, consented feedback and both protected downloads. Use the same identity as the existing clients. The private owner session remains separate. The marketing forms collect interest only.

Only the operator can issue a single-use link bound to the chosen email. The link expires in 24 hours. Redemption grants free Pro for the duration of the test. There is no automatic renewal, subscription or checkout. Device authorization is a separate ten-minute confirmation. Only the designated owner may authorize an invitation. Manual links still need private delivery.

## Standard library revision · 29 December 2026

The founder confirmed that VODLoot may use the 20 supplied clips and requested that they replace Drop and Garden across both releases and the preview. This supersedes the earlier two-library plan. Use one approved set of 16 Mega Ramp and four Parkour choices. Keep custom videos local and preserve existing projects. Do not add the raw recordings or pack to GitHub. The source of the permission statement is the founder. Retain the underlying terms separately.

Keep 0.2.6 as requested. Replace the release digests and label the corrected download with “20 backgrounds” so that duplicate filenames can be distinguished. The earlier two-video and 22-video pairs are retired. The temporary code is still for founder testing only.

## Separate owner and tester deliveries · 29 December 2026

The founder approved syncing source, publishing the marketing changes and switching the private download to Mac and Windows 0.2.6 within the existing window. Keep the app tour focused on editing. Omit the dashboard image entirely from the offline review. The public repository may contain only redistributable assets, reusable code and non-sensitive documentation. Keep machine-specific operations, credentials, footage supplied for private testing and generated installers off GitHub. Use the standard library for both tester packages. A tester application records interest. Only an approved single-use invitation can grant complimentary Pro.

## Local desktop 0.2.6 and website review · 29 December 2026

Keep VODLoot’s bolt, Pro crown, graphite, ultraviolet and native window controls. Apply [the founder’s interface references](DESIGN.md) to every product surface. Use positions from the actual transcript for the time ruler and selection. Highlight the active cut with both a label and a marker. Preserve keyboard use, visible focus and reduced motion. The guides show only the original sample with a simulated tester account. Keep the web assets local and rebuild the separately versioned owner installers. Never promote the private download via a page-only update script that pins the previous asset set.

## Local desktop 0.2.5 · 29 December 2026

An original test recording reproduced an Apple playback failure using the prior AVC sample entry. A generic MP4 fallback could also select Opus. The founder’s failed movie was unavailable for diagnosis. Request AVC with avc1 and AAC for the default MP4 and for QuickTime MOV, validate the actual tracks and write the movie index with the existing media library. No silent codec fallback or additional encoding pass. Make supported HEVC and VP9 formats explicit. Apply one set of quality, sizing and rate choices to both clip and sequence exports for the current editor session.

Use the desktop’s existing first-launch check to introduce the workspace after license selection. Keep the tour skippable, keyboard accessible and available in Settings without writing a new identifier or tracking events.

## Private 0.2.4 owner pair · 29 December 2026

The owner approved replacing 0.2.3 on the existing code-protected download page for personal testing. Preserve the original expiry, credential and account restrictions. Keep the five source recordings and their 20 silent derivatives on the prepared Mac apart from the two authorized private packages. Standard builds exclude those clips. Only the named private Mac and Windows builds opt in. No file paths or source names travel with the library. Do not ship these files to anyone else until both packaging and use in customer exports are covered.

Select 16 different stunts across the hour instead of shipping the entire recording. Preserve the four shorter recordings in full. Reuse their original encoded video samples, omit the audio tracks and load the selected video on demand. Use thumbnails for the rest of the library. Store the chosen ID, position and formatting with the project. Custom video references stay on the device.

## Desktop video and footage · 29 December 2026

Keep recording jobs in memory, run one at a time on the device and warn before quitting with work pending. Preserve a protected local link, sampled identity and project style for future edits. Remove those associations on project deletion. Leave original media and exports alone. Earlier projects may require one relink.

Use two actual recordings with documented terms and an option for the editor’s own video. [Source records and publishing conditions](SHORT-FORM.md) travel with the builds. Default to Drop for attribution-only sharing. Garden requires explicit ShareAlike confirmation. Keep the secondary player muted and continuous across cuts. Do not pull footage from social posts. The subsequent owner-only download decision above supersedes the original local hold.

## App storage and owner download · 29 December 2026

The desktop editor must work without FileVault, Device Encryption or BitLocker on every plan. The old error grouped multiple causes and could not establish the Windows drive status. Keep the server, backups and operator recovery requirements unchanged. Use [Electron safeStorage](https://www.electronjs.org/docs/latest/api/safe-storage) in the main process to protect a new random workspace key with macOS Keychain or Windows DPAPI. Send it to the child engine by private IPC. Keep SQLite in memory. Write authenticated AES-256-GCM records for the profile, projects including usage, and activation separately using fresh nonces, authenticated slot names and atomic replacement. Fail closed if key protection is unavailable. Never send the key to the web renderer. Restore only validated local data and retain the pre-upgrade copies for recovery.

Keep the original files and intentional exports under the user's control. OS paging, diagnostic data and any old unencrypted records are outside the new format. Other processes running as the same Windows user are outside the DPAPI protection boundary. Ad hoc Mac updates may prompt again for Keychain access. Protecting the server alone cannot cover a compromised user login. Keep drive encryption recommended. Key recovery after losing the original OS login and large-project save performance still need separate testing.

Use one memory-backed recording at a time on desktop with the existing plan duration ceiling. A restart interrupts unfinished work without charging quota. An interrupted import requires the original file. This retains the normal import and clip workflow and avoids disk-based audio scratch in the profile.

The owner authorized a single time-limited installer page at download.vodloot.com, independent of app.vodloot.com. Keep the latter, payments and invitations private. Package a standard EXE and DMG. Reopening Windows Setup offers an uninstall action that retains projects. The Mac disk image explains Finder removal. Require separate clean-system checks before tester distribution.

## Storage and installer handoff · 29 December 2026

The owner approved a separate encrypted volume and Mac-managed storage credential. Generate a fresh random key locally and store it in the login Keychain under a unique volume ID. The operator approves access on the Mac. Keep SSH, Ubuntu administration, recovery material and VODLoot sign-in independent. Save no drive key in the repository, server filesystem, app, logs or process arguments. The Mac helper uses Apple's older login Keychain interfaces for local signing. Recheck support and access controls on macOS upgrades. No automatic unlock on the VPS.

Preserve the mounted source until the new 24 GiB volume passes a close and reopen check. Stop writes for the verified copy. Keep the prior encrypted image and restore the prior service if the switch fails before writes resume. After new writes are allowed, fix issues on the current volume to avoid overwriting newer state. Maintain independent account and identity recovery. Keep the reboot drill separate.

Use the individually verified Windows installer and Mac disk image for private Trial checks. Keep operator tools, release manifests and internal review sheets separate from the download. A copied installer and local browser tests cannot establish what a clean machine will allow after a real download. Continue holding invitations, publication and billing.

## Owner access and release checks · 28 December 2026

Separate the daily dashboard from rare server maintenance. The Mac shortcut reuses a verified connection and provides a reconnect-only path with opt-in Apple Keychain support for the single SSH identity. Preserve credential separation. Never cache an Ubuntu administrator password, storage passphrase or backup passphrase in VODLoot. Check the existing storage credential before any restart and require a recent independent restore. Keep earlier protected folders when making a new copy. The backup credential protects the recovery material and cannot unlock the server drive.

Use the existing restricted backup service for an on-demand recovery test. Keep an independent requirement for a clock-triggered run. Select monitoring mode explicitly and keep external DNS and HTTPS checks separate. The installed private monitor still treats public listeners as a fault.

Record a successful local Trial separately from a successful hosted installation. An offline transfer does not exercise internet download protections or activation. Maintain the same distribution gates for both platforms. Issue tester reset codes only through the authorized operator session after verifying the registered mailbox. End outstanding tester recovery when the grant ends. No automatic email delivery or public enrollment.

## Private Linux sign-in check and local mail · 28 December 2026

Use a temporary isolated network and synthetic accounts to test the Linux gateway. Starting the production beta unit would stop the active issuer. Keep its original service, operator access, protected data and backup timers running. Exercise the corrected sign-in behavior with a separate fresh Chrome session for each entry link. Require a deliberate device approval after cancellation.

Keep Ubuntu system mail separate from Zoho and from the product. Restore missing Postfix package files only from the installed version's verified Ubuntu archive. Preserve existing configuration, keep local delivery and block outside connections using a network namespace dedicated to the Postfix instance. No test messages or external mail provider changes. The owner monitoring channel remains the Mac job.

## Private account origin and recovery schedules · 28 December 2026

The founder chose private testing. Use a temporary loopback gateway and browser-specific address mapping for app.vodloot.com. Preserve existing marketing DNS, Zoho and SSH-only owner access. Separate the account-only service from the optional download configuration. Require both platform manifests for installer delivery. Keep new registrations denied before delivery. A local build or test does not authorize a switch of server modes.

Both 0.2.1 builds open the configured account site with a short-lived display code in a URL fragment. Remove it from browser history immediately. Hold it in memory over sign-in. Require comparison and deliberate approval. The private device token remains in the app. A ten-minute manual fallback and automatic refresh support browsers that cannot open the handoff.

Choose a 5-minute health poll and backups every 12 hours for this private cohort. Allow a 2-hour margin before reporting a late backup. Retain at least seven days and fourteen successful tagged snapshots on the encrypted server. Never rotate manual recovery copies. Use the existing backup keys, authenticated SSH connection and FileVault Mac for the latest encrypted copies. No recurring paid service or external notification provider. Local alerts depend on a logged-in, awake Mac and a live connection. Confirm an independent alert channel before relying on this unattended in production. The operator can opt into a Mac login job after the first successful read. See [operations](deploy/README.md).


## Paired Mac and Windows beta, no new spend · 28 December 2026

Prepare Apple silicon macOS 14+ and Windows 11 x64 together. Both get setup guides, interest forms, private manifests, protected installer delivery and the same activation process. Defer paid Apple enrollment. Keep the founder’s private Mac build separate from the distribution candidate. Check a genuine first launch on clean systems before sending links. Keep security warnings as stop conditions. The existing InterServer service handles licensing while media processing stays on the creator’s device. Use the current Netlify site for opt-in applications. An application never grants a license.

Require an email-bound invitation, one linked computer at a time and at most 24 hours between license renewals. Keep complimentary Pro for the designated owner and accepted testers. Stripe stays disabled in this distribution. Keep the owner on a separate SSH-only listener with independent sessions and sign-in limits. Require a release match and recent local recovery proof for invitations. Confirm a separate off-host restore before opening enrollment.

### Keep administrative recovery separate from customer setup

The guided backup and unlock tools remain on the operator Mac. Customers and testers never receive a command file, SSH key or recovery prompt. The browser consumes the invitation, and the app checks approval through a one-time code. Continue to require explicit approval by the person at the device. Never put a device secret in a link. Keep the private recovery copy outside Git and outside either installer. Preserve the pinned private package for rollback. The approval to publish extends only to public marketing pages.

## Desktop processing and hosted subscriptions · 28 December 2026

Move speech, highlight ranking, editing and rendering onto the creator’s computer. A private Apple Silicon preview reuses the tested engine and maintains an isolated local profile. Keep the hosted account service for sign-in, subscription state, tester entitlements and future licenses. Keep the public acquisition site independent. The desktop package excludes the Stripe provider and contains no live credentials. A local tester grant is for founder testing only.

The two long synthetic jobs each needed about 96 seconds of processing on this M5 and about 584 seconds on the VPS. Shared queue delay made the second hosted result arrive after 20 minutes. This motivates a local option while preserving the ability to measure other hardware. Keep the current one-worker VPS setting during rehearsal. No change to pricing or live entitlements.

Before selling licenses, validate [Stripe subscription events](https://docs.stripe.com/billing/subscriptions/webhooks) on the hosted service and deliver time-limited device access. Keep billing in the browser. Allow testers free Pro through a server grant. The local preview’s account and key cannot prove a purchase. See PLAN.md for service retirement and migration gates.

## Automatic marketing deployment · 28 December 2026
Keep Netlify connected to the private repository with contributor verification in place. Run the four standalone site checks before building the marketing folder. Exclude internal Markdown and CSV files from the build trigger while they remain outside the public site inputs. Build when Git history is unavailable. Confirm releases by matching the published production revision to GitHub because a previous manual upload can serve identical content.

## Local product
Use a local, single-user, browser-persisted TypeScript application with a deterministic provider. This avoids accounts, servers, credentials and per-analysis charges for Phase 1. Private beta requires a separate authorization and storage design.

## Phase 0 and Phase 1
- The supplied GitHub URL rejected anonymous cloning with a credentials prompt. Initialize a separate local Git repository from the mirrored specification. Remote history and branch protection are unknown. Reconcile history with authorized access before any push.
- TypeScript, Vite, native browser controls and CSS keep the static production build small and the local workflow reproducible. Next.js and a database add deployment and identity dependencies without improving the single-user trial. No runtime package calls external services.
- Use one checked rights attestation and source per project. Keep the text, normalized segments and saved annotations in a versioned per-project browser record. A single storage write commits a change. Full project deletion drops that record. A future hosted migration needs its own schema and authorization checks.
- Provider proposals contain evidence IDs. Derive excerpts, context and timestamps locally from those IDs. Show editorial rules and source limitations. Use a bounded 15–90 second interval by default. Decline untimed notes for Radar because they lack usable cut boundaries.
- Ship an original timestamped sample and clearly label simulated rankings in the workspace and exports. Treat customer-reported time saved as optional user input rather than a measured performance gain.
- Use independent worktrees for research, UI, engine and QA. The lead owns application storage, integration, review and test execution. Local commits remain private.
- Pin development dependencies. Use Node's built-in test runner, TypeScript strict checking, Biome lint, a Vite production build and Playwright against a local Chrome executable. The initial dependency audit identified advisories in the dev-server toolchain. Applied the compatible patches and installed again from the resulting lockfile.

## Reel-guided design implementation
Use an excerpt from the original WebVTT sample as the landing page visual. Tie each preview row to its candidate so visitors can inspect the evidence directly. Render each cue once and distinguish selection with a written label and a visual highlight. Keep animation out of the review workflow. Use static, sample-only share metadata with local asset paths. An approved public origin will be needed to validate live link unfurls.

## Starting with a recording
Accept a file the clipper already has permission to process. Native macOS decoding and local English Whisper produce estimated speech cues for the existing ranking, review and export workflow. This avoids transcription credentials and per-minute fees during founder testing. Preserve supplied transcript import for other platforms, languages, and human-edited captions. Store the transcript origin with the project and in exports. Use bounded, private, temporary local files for decoding; hosted ingestion and authorized source-link integrations require separate work.

## Recording size and subscription duration
The local trial accepts up to 32 GiB per file and 30 minutes of audio. A half-hour at an average total bitrate of 100 Mb/s occupies 22.5 GB (about 21 GiB). The same running time at a lower bitrate costs fewer upload bytes but still represents half an hour of speech processing. Use duration as the candidate subscription benefit. Test 30 minutes per recording on the entry tier and longer recordings on paid tiers, alongside a monthly processed-minute allowance. Tier names, exact paid limits and prices remain hypotheses until measured demand and processing costs support them. There is no billing or entitlement change in this release.

## Recording progress and machine timestamps
Report stage-local progress from uploaded bytes and native Whisper callbacks, with elapsed time visible between updates. A random per-import identifier limits polling to the active job and progress responses contain no transcript text. The recording path skips empty or zero-duration machine cues while preserving the order and bounds of usable speech. File-read, size, malformed timestamp and empty-output errors have distinct messages. Manual subtitle imports retain their strict validation.

## Local account and editing milestone
- Keep the existing demo on port 44173. The private workspace on port 44174 stores versioned project data in SQLite outside the app directory. The server verifies the active session, account and project revision for writes. Sensitive workspace data stays out of browser storage in account mode.
- Use a twelve-hour session and salted scrypt password hashes. The beta prototype runs on loopback. Invitation-only admission, account recovery, hosted TLS session settings, operational backups and an independent review are prerequisites for testers.
- Use a provisional 20-project, 32 MiB account allowance and 120 transcription minutes per UTC month. Reserve measured decoded audio seconds before speech recognition and refund handled failures. A process crash can leave a reservation charged. Validate longer per-recording tiers and hosting costs before setting a price.
- Store ordered in/out points against one source video. Keep media in browser memory for the current tab and request reattachment after a reload. Check size, sampled fingerprint and duration. Render MP4 locally in real time in the source framing. The next creative features are adjustable vertical crop and editable captions.
- GitHub's authorized connection confirmed a private, empty repository. Use the tested workspace as the initial project tree. Preserve the earlier local development commits for provenance.

## MP4 export feedback and account admission
- Use elapsed source playback within each selected range, weighted by its duration, to measure rendering. Show an indeterminate state for preparation and finalization. Browser download handoff is the last stage the page can observe.
- The local operator issues email-bound invitations and recovery codes from the terminal. Reissue replaces the previous code. Recovery revokes the account’s existing sessions. Codes use expiration and single-use redemption, following the [OWASP recovery guidance](https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html).
- Keep HTTP on loopback for existing founder trials. Support direct local TLS with an operator-provided certificate and key. Use the connection’s scheme for same-origin checks and secure-cookie behavior.

## Visitor and account home
Use the server-confirmed session to select the home page. Visitors can inspect source context from the built-in example without creating a project. Signed-in users land in Radar, and existing workspace links remain usable. Keep the guest call to action tied to invitation-based signup until the subscription launch gate.

## Recoverable private imports and account data

- Reserve decoded seconds before recognition. Commit a private recording project, usage and job success in one SQLite transaction. Use the same job ID to recognize duplicate attempts. After a crash, release dead-worker reservations and clear their temporary media. The transcript-only API remains available to callers that manage their own persistence.
- Keep recent import outcomes for up to 30 days of active use, pruning older completed attempts on subsequent access. The monthly usage ledger is separate. Settings shows the ten most recent attempts. Operator event logs contain fixed event labels, time and result codes. Logs omit account identifiers, source filenames and transcript text.
- Use validated online snapshots for the local operator. Restore only to a new directory, remove copied sessions and access codes, and interrupt copied active jobs. A restored snapshot requires reconciliation of later deletions and credential changes before reactivation.
- Allow each owner to download their workspace and delete their live account after reauthentication. Backup expiry, hosted incident handling and the independent review belong to the external-admission gate.

## Phase 3 study design

The moderator assigns a landing message with a URL parameter in the signed-out private preview. The underlying sample, invitation requirement and primary action are identical across messages. Performance learning demonstrates manual note-taking and export. Intel is still planned. There is no random assignment or automatic conversion tracking.

Keep observation separate from account storage. Optional written feedback downloads on the participant's device. The moderator records approved observations in a private, coded ledger and the report reads that file offline. A price answer captures stated interest. A measured time difference requires comparable completed tasks. Count seven-day returns only after the full observation window. Keep unknown, negative and zero outcomes distinct.

Use the existing working name and the spec’s prices for draft interviews. The founder has yet to approve hosted testing, retention terms and outreach. The gate for real payment and refund handling remains in Phase 4.

## Owner operations and encryption

Use a single locally designated account ID. The initial release used a native confirmation code. The December 28 account update below replaces that daily access step. Keep registration and role designation separate. Site password resets invalidate sessions. Owner recovery itself requires Mac confirmation. The separate authorization database keeps grants and the owner role out of restorable account snapshots. The read-only dashboard reports aggregates, exposes no customer content, and rechecks access on each request. The trusted local operator and the unlocked OS are part of this design. A hosted release will need an independent enrollment, MFA and recovery review. [OWASP authorization guidance](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html) · [OWASP multifactor guidance](https://cheatsheetseries.owasp.org/cheatsheets/Multifactor_Authentication_Cheat_Sheet.html)

Require verified FileVault-backed APFS for this Mac's live account data and recording scratch. Use an authenticated encrypted archive with a separate 0600 key for portable backups. Direct HTTPS protects the private preview; local trust is a decision for the owner in their login keychain. Keep the device-local demo separate. A hosted deployment requires equivalent controls for its actual storage, TLS termination and key custody. [Operator storage guide](OWNER-STORAGE.md)

## Background recording work · 27 December 2026

The private preview uses the existing SQLite database with a new queue table and one protected input per attempt. Browser-side AAC extraction preserves compressed packets and avoids transferring video for compatible sources. The fallback requires a separate confirmation. Keep the original available locally for editing. Queue position is first come, first served after upload and media inspection. Two CPU workers, at most four active imports per account and 16 total are initial local choices. A reservation precedes recognition. A single transaction commits project, minutes and success. Cancellation invalidates that attempt. Interruptions restart from the retained input up to twice.

Estimate time to start from active progress and the last 30 days of retained, successful imports without retries. Show an unknown wait when there is insufficient evidence. Owner metrics exclude source names and content. Deleting a project also drops its queue entry. Queue details expire with job history and are excluded from backups. An opt-in notification is generic and tab-scoped. No external notification service, separate queue vendor, paid priority or plan changes. Revisit worker count and disk headroom with a representative hosted benchmark before making throughput or subscription promises.

## Private host and early Phase 4 · 27 December 2026

- Keep one service, database and speech worker pool on one private machine for the first cost comparison. Use the same API middleware behind Node HTTPS and the Mac preview. The standalone service serves only build assets over loopback. No reverse proxy headers establish trust. No provisioning or public binding. The hosted rehearsal converts audio to canonical 16 kHz mono speech in the browser. Fixed-size samples give an enforceable duration and byte limit without a second platform decoder. This can use more bandwidth than AAC, and browser decoding depends on codec support.
- Keep the Mac preview's original AAC path. Linux is prepared for a direct LUKS filesystem and explicit local TLS. Off-device backup, key management, independent host review, operator verification on Linux and actual remote performance remain required. The reviewed storage and recovery fixes are summarized in HOST-REVIEW.md and STATUS.md.
- The founder requested checkout work before demand testing is complete. Bring forward the local test portion of Phase 4. Leave revenue, demand, eligibility, production payments and invitation approvals open. Test only one proposed USD offer. The proposed 600-minute Starter allowance is an unvalidated ceiling. Both plans retain the 30-minute per-file cap. Existing monthly usage survives a plan change. A local checkout is for rehearsal only. The standalone host leaves it off.
- Schema 5 separates each account's local simulation from its provider test subscription. Server-side Stripe checks, current paid state, signed event verification, event deduplication and revisions protect access decisions. A backup suspends Stripe access pending reconciliation. No live-mode adapter exists. Local refunds are simulated. Stripe refunds are observed through payment reconciliation and must be issued externally in the sandbox by an authorized operator.

## 27 December 2026 · Beta price, paid recording length and test boundaries

Keep a single $14.99 USD monthly Starter price plus applicable tax. A 90-minute cap supports longer recordings with bounded memory. At 600 minutes per UTC month it allows six full 90-minute recordings and an hour left. Trial remains 30 minutes per file and 120 minutes monthly. Both include editing and individual or sequence exports. No overages, unlimited processing or extra queue priority. Confirm actual margin and willingness to pay before sales.

The server checks the account when it accepts a file and again before reserving measured processing time. A running reservation can complete after a downgrade. Declared size, streamed bytes, format, measured duration and monthly usage stay independently bounded. The 32 GiB source cap remains. Portable hosting accepts only prepared audio.

Use Stripe Tax with exclusive tax per founder direction. Business-use SaaS is a provisional sandbox classification. Leave registration and live billing untouched. Disable Managed Payments only for these test sessions because the account default rejected the chosen payment method filter. Require a single matching paid invoice line and service period, completed tax calculation and the full invoice total captured. A billing date change by itself must never extend access. Verify provider actions and the app's signed delivery separately.

Keep Linux execution deferred until the founder names the host. The portable suite must identify its platform. The browser certificate trust warning is a launch blocker even when a pinned local test passes. [Actual evidence](STATUS.md)

Use a dedicated restricted sandbox key for the service. Keep operator access separate. A completed but unpaid Checkout session stays pending, even with an otherwise valid invoice. Reconcile delayed success from verified events and current Stripe records.

## 27 December 2026 · Local Stripe connection and experimental Radar

Use the authorized firstcut CLI profile only for local test rehearsals. The Stripe SDK still constructs requests and verifies signed bytes. The CLI transport limits endpoints by command, requires a test identity, checks for profile changes and carries no API keys from the app. The listener keeps its signing secret in memory. Keep the test workspace, session name and checkout attempts separate from the ordinary private preview. The operator's CLI must stay off future hosts. Use restricted server credentials there.

Checkout activation needs a matching paid invoice and current charge. Dispute events can identify a charge without a customer. Resolve that charge and reconcile the account against current provider records. Concurrent events and button responses can agree on the same new state. Accept that case only for the same attempt and checkout. Refuse a conflicting stale write. Limit automatic refunds and immediate cancellation to the dedicated checkout rehearsal and its verified disposable session.

Use a small local English ranker with fixed pairwise logistic training on 35 authored comparisons. Scan up to 64 consecutive cues per start within the requested duration. Keep cue validation, source timestamps, surrounding context and overlap filtering. Preserve old completed and in-progress analyses. A fresh copy uses the existing transcript, starts with empty edits and leaves the original unchanged. No audio, frames, private examples or feedback are used to train the model. Separate synthetic regression results from validation with independent editors and recordings.

## 27 December 2026 · Subscription discovery

Use the prepared Mac’s existing test profile on the main private preview. Retain the account database, native audio path and firstcut_session cookie. Test plans and simulated plans remain separate. Do not convert simulated entitlements. An explicit operator mode wins. Without the CLI or other configuration, billing stays off. A failed connection must never silently switch to simulation. An interrupted listener leaves the workspace available and blocks creation of new sessions until restart.

Use a single comparison page and one explicit Stripe action for signed-in trial users. Guests can compare before creating an account and complete sign-in without triggering checkout. Show the upgrade first on signed-in mobile, keep test details available and open a separate tab when a file is selected. A return address alone cannot activate access. Validate the Stripe host and test session path and reconcile against the server.

Recruit volunteers for usability and retention before making any affiliate offer. Separate opt-in, editorial independence and payment records protect the quality of feedback. The proposed 10% for up to three invoices is a bounded acquisition experiment requiring approval.

## VODLoot · 27 December 2026

The founder selected VODLoot, a split V-shaped thunderbolt and darker Ultraviolet. The approved concept supplies the tagline. Keep the existing default headline, study variations and visitor-to-Radar flow. The landing ruler uses real sample cue boundaries. The editable vector, touch icon and share card live in public. Keep the setup and asset recipe in [DESIGN.md](DESIGN.md).

VODLoot changes the product name and downloadable filenames. Keep existing Git addresses, folders, FIRSTCUT_* environment settings, browser storage, session cookies, request headers, cross-tab events, provider versions, feedback schema, ledger columns and backup signatures. These identify records, formats or integrations that existing users depend on. Never bulk-rewrite user media, projects, exports or prior test results. The product contract in this repository is [VODLOOT_SPEC.md](VODLOOT_SPEC.md). Synced source documents remain unchanged.

The approved Stripe test profile, price lookup key, prior purchases in test mode and existing local certificates retain their original identifiers. Review hosted checkout, receipts, customer-facing support information and domain-dependent metadata separately before launch. No public name registrations, account changes or outreach. See [the preliminary name check](RESEARCH.md) for limitations.

## Stripe and private GitHub handoff · 27 December 2026

Keep [nohaxjustpug/VODLoot](https://github.com/nohaxjustpug/VODLoot) private. Match the renamed repository by its permanent ID and its existing main branch. Carry forward the current files and executable permissions using a verified Git tree on top of the latest remote commit. Retain the local development history separately, including the original worktrees. No deployment is part of the sync.

Rename the existing test product in place. Keep the Price, tax code, lookup key, signing configuration and subscription references intact. The customer-facing Checkout heading uses the VODLoot name even if the Stripe administration label differs. Rely on Stripe branding settings for the icon and colors so account-specific upload IDs stay out of the code. Receipts use separate business information.

## Pro and Intel Lite · 27 December 2026

- Use the proposed $29.99 USD monthly Pro price plus applicable tax in test mode. The provisional 1,200-minute monthly allowance doubles Starter. Keep the 90-minute per-recording limit pending Linux measurements. The 32 GiB input, 20-project and 32 MiB project data limits still apply. No higher queue priority was promised.
- Resolve paid access on the server from the verified tier and paid period. Existing subscriptions migrate as Starter. Bind a pending checkout to one tier and require it to resolve before opening another. Switching paid tiers waits until the current subscription ends. Evaluate prorated changes later.
- Issue one-use tester signup links for new accounts only, with a 24-hour redemption window. The server checks the email and token digest and consumes the invitation in the registration transaction. Only the operator can issue or revoke. An accepted grant lasts until explicitly ended. It unlocks all customer features, including Pro allowances and Intel Lite. Billing changes are blocked for testers. Operator privileges stay independent.
- Store one current manual result per saved clip and platform. Revisions guard against stale edits. Engagement uses aggregate interactions divided by total views. Missing retention contributes to the coverage count only. A downgrade preserves data and the account download. Removing the saved clip, project or account deletes the corresponding live posts. The application makes no social API calls.
- Workspace version 6 retains redeemed tester grants and Intel records in encrypted snapshots. Pending links are removed along with ordinary access codes and sessions. Check later revocations, deletions and subscription changes before enabling a restored workspace.

## Owner access, checkout switching and private hosting · 27 December 2026

- Free Pro follows the designated account ID in the separate operator database. It never creates a Stripe subscription or reuses a tester grant. Refuse billing writes for that account. Block owner designation while a Stripe checkout or subscription remains unresolved to preserve access to its controls.
- Customers may abandon a pending checkout and select another offer once the server verifies its closure. Re-read the original session if expiry races payment. Keep a single active subscription. Immediate prorated changes remain future work.
- Use one exact HTTPS origin for private hosting, redirects and invitations. Require direct loopback TLS behind the private proxy and continue ignoring forwarded headers. Keep the Mac defaults unchanged.
- Prefer a $10 monthly US VPS-2 rehearsal if available and approved. The $8.50 advertised rate requires an annual term. A qualifying public business page can be prepared separately from the invite-only service. See [Stripe website requirements](https://support.stripe.com/questions/business-website-for-account-activation-faq).

## Public site and business verification · 27 December 2026

- Serve a standalone static marketing site on a separate origin. Its allowlist contains six pages, the sample, artwork, CSS and a local script. Generate suggestions from the same transcript and Radar logic as the app. Reuse plan definitions, brand assets and colors to reduce drift. This lets visitors understand the service without touching private accounts or media.
- The founder selected US individual or sole proprietor and deferred a public inbox. Keep personal information and owner verification materials out of the site. Leave the public contact unset and refuse release builds until a business inbox, HTTPS origin and beta policy date are supplied. Check output for unrelated files and links before overwriting. Require manual review and separate publication approval.
- Provide free Pro through private invitations. Show planned prices without checkout on the public pages. Keep paid refund proposals in internal notes until approved. Live Stripe approval, website publication and private tester access are separate decisions.

## Interest lists on vodloot.com · 27 December 2026

Use a Netlify Drop folder with external Spaceship DNS to preserve Zoho and avoid granting the host private repository access. Support is the only intended public alias. Its creation and delivery remain unverified. Display the copy revision date and handle owner approval as a separate publication decision.

Keep program consent separate. Each form collects an email, one relevant selection and permission to follow up. Netlify stores submissions and filters spam. The owner must monitor Zoho and remove withdrawn or expired requests in both systems. No affiliate tracking, payment promise, shared mailing list or automatic tester account. On small screens keep the form directly below the description and move the full program steps underneath. Keep app links off until the app is ready at the fixed approved host.

## Continuous delivery and membership visibility · 27 December 2026

The public website and application share plan names, allowances and prices. Show the summary beneath the sample or program links. Provide a single comparison link where available and keep it off signed-in screens. Reserve checkout actions and the Pro crown for the detailed comparison.

Use the existing Netlify project and the private repository’s main branch. Only marketing-dist is public. Netlify will need read access to this repository to build it. It needs no Stripe keys, account data or private server configuration. Use the project’s primary URL for canonical links. Skip unrelated pushes to conserve build credits. Build if the comparison is unavailable. The owner must connect Netlify and authorize automatic publication.

## 28 December 2026 · Motion on both sites

Use small CSS animations, native scroll timelines and one shared IntersectionObserver helper. No new dependencies, remote scripts or changes to media processing. The marketing build ships the helper and page selectors as two same-origin modules. Its trigger list includes both shared motion files. The app tracks the current view and project so rapid analysis waits for results before animating and edits do not repeat the entrance. Sequence movement uses row positions measured after a successful save. Reading progress and step marks are optional in older browsers. Reduced motion keeps the final styling and all feedback text.

## 28 December 2026 · Licensed desktop and owner operations

- Keep the old founder preview separate. Use a dedicated macOS profile for licensed builds. Desktop processes recordings locally. The account portal serves auth, tester registration, plans, license activation, the installer, feedback, owner reporting and account recovery. Its media routes and speech worker startup are disabled. Keep the earlier editor and server recovery tools until verified migration. Removing those files now could strand existing projects.
- Issue renewable Ed25519 test grants for one linked installation per account. Use one-time approval codes and a locally protected random device credential. Keep the signing key and Stripe on the account service. Bind the grant to the account and device digest. Short-lived offline access is a trade-off against immediate revocation. No device credential is an owner session.
- Use the same account policy for pricing, checkout and grants. Owner and tester Pro do not contribute to paid counts. Test billing does not imply real subscription revenue. No live payment switch in this build.
- Keep the dashboard in the authenticated browser across desktop and phone layouts. The app can open the same restricted page for an owner. Check authorization again on every report, require recent password verification in the exact session, return no-store responses and clear the view when hidden. The [OWASP authorization guidance](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html) informed this review. The installer does not need operator privileges or dashboard records.
- Count actual account events and user-chosen feedback without reading transcripts. Desktop activity is incomplete by design because it is reported voluntarily. Preserve per-user deletion and export. Use monthly aggregates and plain text comments. Never use feedback as a payment or quota authority.
- Keep the public marketing bundle separate. The Mac page is informational until the approved site origin is enabled. Signed-in downloads are checked against the prepared image digest. Use separate file handles so an interrupted transfer cannot disrupt another user. [Apple distribution](https://developer.apple.com/developer-id/) and an independent hosted review are release gates.

## 28 December 2026 · Private issuer and owner sign-in

- Bind exactly one owner to an internal account ID per service. Keep enrollment and recovery outside the dashboard. Use a server-checked five-minute grant for a fresh password sign-in, then require password re-entry and rotate the session. A changed password, revocation, logout or expired session invalidates access. Password re-entry is a single factor. The previous independent Mac confirmation no longer protects each visit. Keep access private and evaluate a passkey or MFA before public exposure. [OWASP authentication guidance](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html)
- Keep the InterServer issuer under a separate locked account with its own data and signing key on the existing encrypted volume. Keep the Mac portal in place for rehearsal. Validate both ends of the private connection. Use a separate cookie name for the server on this Mac. Disable the Linux audio capability flag on account-only services and retain strict mode and route checks.
- Build the private Mac, local QA and proposed hosted beta with separate configurations. Bind the hosted app to the reviewed server verification key and `https://app.vodloot.com`. The Mac signing process requires an explicit release action plus Developer ID, a notarization profile, hardened runtime, signature and permission checks, notarization and a stapled ticket. A passing local app seal alone cannot make an installer suitable for testers.
- Use native Mac controls with a hidden title strip, reserve space for the real buttons and exclude every clickable header item from the drag area. Keep the private Mac account links in Safari because the existing hostname-scoped certificate passed the macOS and WebKit checks and failed in fresh Chrome. The future publicly trusted site uses the default browser. No machine-wide trust or default-browser changes.
