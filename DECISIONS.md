# Decisions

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

Use a single locally designated account ID. After the account signs in on direct HTTPS, an operator on the workspace Mac confirms the specific action through macOS LocalAuthentication and issues a one-use code bound to that browser session. Keep registration and role designation separate. Site password resets invalidate sessions. Owner recovery itself requires Mac confirmation. The separate authorization database keeps grants and the owner role out of restorable account snapshots. The read-only dashboard reports aggregates, exposes no customer content, and rechecks access on each request. The trusted local operator and the unlocked OS are part of this design. A hosted release will need an independent enrollment, MFA and recovery review. [OWASP authorization guidance](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html) · [OWASP multifactor guidance](https://cheatsheetseries.owasp.org/cheatsheets/Multifactor_Authentication_Cheat_Sheet.html)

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
