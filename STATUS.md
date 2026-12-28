# VODLoot readiness decision · 28 December 2026

**Ready for founder testing on this Mac. Hold external private beta.** Phase 0 research, the Phase 1 local workflow, single-source clip editing, and the local Phase 2 account controls are implemented.

## Automatic marketing releases verified · 28 December 2026

- GitHub main [3831c2e](https://github.com/nohaxjustpug/VODLoot/commit/3831c2e21e225db47b852eada125571c5fc3c9da) triggered [the published production build](https://app.netlify.com/projects/vodloot/deploys/6b31fa24bdd6d49bc4342a89). Netlify recognized the contributor, reported a non-manual deployment for that commit and passed all four marketing checks before building 20 files. No access settings changed. The precise cause of the earlier identity rejection is unconfirmed.
- Updated the branch for [PR 6](https://github.com/nohaxjustpug/VODLoot/pull/6) with main because its old package lacked `build:site`. The six draft file changes remain on that branch. [Netlify canceled its preview](https://app.netlify.com/projects/vodloot/deploys/6b31fa5897a90710585e4619) for no site changes. The Netlify API reports this cancellation as an error, while GitHub reports the preview check as successful. No new preview was published.
- Local Node 24.12 passed `npm run lint`, `npm run typecheck`, `npm test` (137 passed, zero skipped), `npm run build`, `npm run build:site` and `npm run test:site`. Nine tests initially failed when encrypted storage could not be verified. The full rerun passed with local disk verification available.
- Live Chrome checks passed on the primary, www and Netlify addresses. All eight pages returned 200, five assets matched local bytes, and interactive, reduced-motion, security header and form detection checks passed. No form sent. No purchase or plan change. InterServer and tester admission remain on hold.

## Earlier manual marketing update · 28 December 2026

- Synced the tested tree to GitHub main at `29056c7`. The existing Netlify project is linked to that repository. Contributor verification blocked the Git-triggered build and a second remote build. No access controls were changed. See the later successful automatic release above.
- With the owner's Netlify CLI authorization, linked the existing vodloot project and published only the 20 reviewed marketing files via [production deploy 6b31f74c7ada9ff3feebaf15](https://app.netlify.com/projects/vodloot/deploys/6b31f74c7ada9ff3feebaf15). A fresh build from the tracked tree matched the output. Local connection state stays in ignored `.netlify/`.
- Live Chrome checks passed for vodloot.com, www and the Netlify address. All eight pages returned 200. Four scripts and the stylesheet matched local bytes. Verified interactive cut selection, dialog, scroll entrances, reduced motion on a narrow viewport, security policy and both recognized forms. No submissions were made. Email delivery remains untested here.
- The first local hosting rehearsal rejected an in-project temporary TLS directory. Repeated `npm run verify:host -- --mac-rehearsal` with private temporary storage outside the checkout. All 43 initial tests and the subsequent offline billing, account, queue, transcription and restore checks passed. Two sets of six synthetic jobs finished with zero failed jobs or requests. No new purchase, live charge, invitation or private-app publication. Next, review the InterServer checkout before purchasing. Linux load, security and off-device recovery checks remain open.

## Motion across both sites · 28 December 2026

Local main based on `a271493`. The eight marketing pages and app now share optional entrances. The sample uses its original timed intervals. Workspace navigation, dialog opening, sequence changes, saving, plans, Intel and owner reports give visual feedback. Long articles can show reading position in supported browsers. See [motion guidance](DESIGN.md) and [test instructions](README.md).

- Earlier lint findings, contrast during entrance fades, and an intermittent loss of the Radar entrance on rapid analysis were corrected. Text now stays at full opacity. The entrance starts on completed analysis. Screenshot capture settles animations after accessibility checks.
- Node 24.12 passed `npm run lint`, `npm run typecheck`, `npm test` (136 passed, zero skipped), `npm run build`, `npm run build:site -- --preview` (17 files) and `npm run build:site` (20 files, vodloot.com origin).
- Chrome passed `test:motion`, `test:site`, `test:e2e` (8 flows), `test:accounts`, `test:plans`, `test:editor`, `test:intel` and `test:owner` through npm. Coverage included 320–1440 px viewports, keyboard focus, accessibility, reduced motion, one-shot scroll entrances, saving, sequence rearrangement, fixture MP4 exports and visible marketing content without scripts. Forms and checkout used local simulations. Also checked desktop and emulated touch sample selections, mid-transition motion preference changes, reading position and a timeline jump. No physical device or Safari testing.
- Verified fresh local marketing and demo previews on ports 44178 and 44173. Older processes on 44177 and 44174 were left running. Restart those previews before using their usual addresses for this revision. No GitHub push, public deployment, hosting changes or spending. Next, review motion on the intended devices and obtain publication approval. The private beta stays on hold pending hosting, security, capacity and recovery checks.

## GitHub publishing setup and memberships · 27 December 2026

- The founder published the original manual upload at [vodloot.netlify.app](https://vodloot.netlify.app). Direct HTTPS reads returned 200 for the homepage, both programs and pricing. Initially both forms were disabled. A later live read found both injected form names and Chrome verified both submit buttons enabled. No form was submitted. Notification delivery is unverified. The custom domain did not resolve from this Mac at inspection.
- Synced the marketing-only build to GitHub main at `b88053f`. See the [one-time connection steps](README.md). Verified two primary URLs from a clean temporary folder with 18 files each, plus skip behavior for an unrelated change and rebuilds for new, repeated and shared pricing commits. Actual Netlify linking and hosted build remain unverified. Owner GitHub authorization is required. No publication or DNS change performed by the agent. Cost incurred $0.
- [Marketing](evidence/marketing-home.png) and [signed-out workspace](evidence/visitor-home.png) show a compact membership summary. No checkout actions in the summary. On phones the three plans stack with the price on each row. The full comparison and signed-in workspace remain separate.
- Node 24.12 passed lint, type checking, 136 unit tests (zero skipped), the application and marketing builds, test:site, test:plans, test:e2e and test:accounts. Chrome included 320, 390 and 1280 px accessibility and overflow checks. Browser submissions and checkout used local fixtures.

## Marketing release candidate for vodloot.com · 27 December 2026

Local main based on bd03294. [Setup](WEBSITE-LAUNCH.pdf) · [Home](evidence/marketing-home.png) · [Testers](evidence/marketing-testers.png) · [Affiliate interest](evidence/marketing-affiliates.png)

- Added distinct application and affiliate interest pages, support fallback, explicit opt-ins, privacy disclosures and the future app link switch. Netlify collects interest only after deployment and detection. Access, referrals, approval and money remain separate. The eight-page, 18-file package includes canonical URLs and a sitemap. Checked the local ZIP against every build file and found only the intended support address. A first check matched the JavaScript preview guard. Inspection confirmed neither release form has the preview attribute.
- Node 24.12 passed lint, typecheck, all 135 unit tests, production build, both site builds, test:site and all eight test:e2e flows. Chrome tested navigation, keyboard, sample downloads, local-only preview, fallback, simulated Netlify detection, required choices, isolated consent, failure, retry, success, automated accessibility checks and horizontal overflow at 320/390/1280 px. Inspected desktop and mobile screenshots and both rendered setup pages. No real form submission was sent.
- Public DNS showed Spaceship nameservers and Zoho MX and SPF. No web address was returned for the root or www. Confirm the support alias and replies, review disclosures, approve publication, enable both forms, check real submissions and notifications, then verify custom-domain HTTPS. Free tester invitations remain on hold for the private service checks. Affiliate payouts and sales remain off. No public deployment, account or DNS changes, email sent, GitHub push or new spending. Cost $0.

## Marketing site and Stripe verification prep · 27 December 2026

Local work based on `58ac8f8`. [Desktop](evidence/marketing-home.png) · [Mobile](evidence/marketing-mobile.png) · [Pricing](evidence/marketing-pricing.png) · [Owner checklist](STRIPE-VERIFICATION.pdf) · [Local setup](README.md)

- Built six standalone pages for the free beta. Radar uses the project's original sample and actual ranking function. The site discloses planned pricing, manual Intel Lite metrics, beta limits, support and draft policies. No customer contact address has been supplied. The two-page guide includes official links and suggested profile text. Only the Stripe test account was visible. Live requirements and approval remain unverified.
- Node 24.12 passed `npm run lint`, `npm run typecheck`, `npm run build`, `npm test` (135 passed, zero skipped), `npm run build:site -- --preview` (12 files), and `npm run print:verification` (two pages). Initial lint findings were fixed. The operator status reader still expected version 5 after the database moved to 6. Corrected it and tested rejection of a newer unsupported version.
- Chrome passed `npm run test:site`, `test:plans`, `test:e2e` and `test:accounts`. Site coverage includes 320, 390 and 1280 px layouts, automated accessibility checks, keyboard sample interaction, download contents, links and separation from private routes. No site cookies or third-party requests observed. Plan tests used an intercepted checkout with fixtures. No live payment testing.
- `npm run build:site` correctly refused the missing support inbox and created no release directory. Hold publication for the verified mailbox, public host, approved disclosures and [policy review](BILLING.md). Hold tester invitations for the private hosting, security, capacity and recovery checks. No real payment, account submission, external release, hosting purchase or tester contact. Cost incurred $0.

## Pro checkout, owner access and hosting decision · 27 December 2026

Local main through `b9bb8e0` before this documentation update. The private GitHub sync uses a single equivalent tree on top of `21e5432`. No automated deployment.

- In an isolated Stripe test workspace, the hosted form accepted a $29.99 monthly Pro test payment with $0 tax for the test address. A signed event granted Pro without a manual refresh. Cancellation at period end, resumption, full test refund, return to Trial and final cancellation passed. The initial browser did not trust the local return certificate. A second full run with the local certificate pinned passed guest plan selection, invitation signup, checkout, authenticated return, Pro status and opening Intel Lite. Both test subscriptions were refunded and canceled. Earlier browser attempts had field and cookie lookup errors. The unused test forms were expired. The final temporary browser helper stalled after cancellation and was stopped separately. Its disposable database was removed.
- `npm run stripe:clock -- pro` confirmed initial payment, failed renewal, payment retry and deletion of the synthetic test clock. The owner’s open, unpaid Starter test session was closed. Its status changed to expired. The verified local owner binding now grants free Pro (1,200 minutes per UTC month, 90 per recording). No tester code, personal email in source, or new subscription is needed. The preview was backed up, restarted and checked. Trial users can close a pending checkout to choose another offer. Existing paid plans must end before switching tiers.
- On Node 24.12, lint, typecheck, production build and 131 unit tests passed, zero skipped. Browser runs passed for owner-live, plans, intel, billing, accounts and e2e. The first owner helper had a recursive condition caught by type checking and corrected before release. The short `npm run verify:host -- --mac-rehearsal` passed, including offline billing for both tiers and an encrypted restore. Six concurrent synthetic imports totaling 365 seconds finished in 20.931 seconds with one worker and 14.103 seconds with two. Each run had zero failed jobs and requests. These measurements cover the Mac only.
- **Hold hosting purchase and external beta.** [US price review](HOST-COSTS.md) found a $10 month-to-month VPS-2 base fee with no suitable US Linux stock available at inspection. No firm checkout quote. Review availability, direct LUKS support and the final total with the founder. No external deployment, real payment, invitations or hosting purchase. Cost incurred $0.
- Next, rehearse the reviewed private HTTPS configuration on approved Linux infrastructure. Complete off-device recovery, remote access, owner verification, privacy and security review before testers. Live Stripe also requires business verification, an accessible service description, policies, tax review, a separately authorized live integration and hosted event delivery. [Roadmap](PLAN.md) · [Hosting instructions](HOSTING.md)

## Pro, Intel Lite and tester signup · 27 December 2026

Local main through `a5e5038`. [Pro plans](evidence/pro-plans.png) · [Mobile](evidence/mobile-plans.png) · [Tester signup](evidence/tester-signup.png) · [Intel Lite with synthetic numbers](evidence/intel-sample.png) · [Operator instructions](README.md#free-pro-tester-links)

- Pro adds manual post tracking, totals, rankings and two-post comparison. The test offer is $29.99 USD per month plus applicable tax, 1,200 minutes per UTC month and 90 minutes per recording. Starter remains $14.99, 600 and 90. The prices and margins still need customer and infrastructure validation. Switching paid plans requires the existing subscription to end.
- Single-use tester links allow registration for a specific email for 24 hours. All customer features and Pro limits remain free until the operator ends access. No card, automatic subscription or owner access. Ordinary invitations still start on Trial. No invitations sent.
- Node 24.12 passed `npm run typecheck`, `npm run lint`, `npm run build` and `npm test` with 122 passing, zero skipped. The initial accounts and host-browser checks found an outdated expected list of workspace download fields. Both now require the publications field and check its empty state. A TypeScript mismatch in the new Vault labels was also fixed before the final run.
- All 13 local runs passed. Use `npm run test:NAME` with intel, plans, billing, accounts, host-browser, e2e, editor, owner, restore, recording, queue and stripe-lifecycle, plus `npm run test:stripe-lifecycle -- pro`. Browser checks cover the tester link, Vault labels, private posts, editing, comparisons, revocation, prohibited checkout, keyboard navigation and automated accessibility checks at selected mobile and desktop widths. Both payment lifecycle runs used fixtures.
- In the approved Stripe test account, created the monthly Pro product and exclusive-tax price. The test NJ tax calculation returned zero, with no active registrations. `npm run stripe:probe -- pro` verified both prices, opened an isolated unpaid Checkout, expired it and confirmed signed delivery with Trial preserved. Completing a Pro payment and refund through the actual hosted test form remains open.
- Verified an encrypted pre-upgrade backup, restarted the private preview with both prices and the signed listener, and checked version 6, database integrity, foreign keys, account and billing flags, and the new plan screen in a fresh Chrome session. The changes are local. No public deployment, live payment, outreach or new hosting expense. **Cost incurred $0.**
- Next, rehearse Pro checkout using test payment details, review the private repository changes before hosting, then obtain approval for the private Linux host. Benchmark real permitted workloads and verify hosted privacy, access, security, off-device restore and deletion handling before inviting testers. [Analytics roadmap](PLAN.md#before-hosting--intel-lite-pro-and-free-tester-access) includes CSV, authorized platform integrations, trends and personalized ranking.

## VODLoot Stripe and GitHub handoff · 27 December 2026

The founder renamed [the private repository](https://github.com/nohaxjustpug/VODLoot). Its ID and previous main commit `0551fe2` matched the original repository. The local origin now uses the new URL. This handoff includes the local VODLoot work through `3187015` and the Checkout heading change. Use a matching source tree for the hosted rehearsal. No hosting or automatic deployment has been enabled.

- The existing Stripe test product is now **VODLoot Starter**. The product and Price IDs, $14.99 monthly USD price, exclusive tax setting and product tax code were preserved. The test account accepted the square bolt, near-black background and violet accent. A disposable Stripe Checkout Session returned **VODLoot**, the renamed product, both colors, image references, a 1499-cent subtotal and automatic tax enabled. The session was expired unpaid. This verified the Stripe response only. The hosted form, emailed receipt and actual tax collection were not tested here.
- The account API declined the public business name change because it only supports that action for connected accounts. VODLoot supplies the Checkout heading directly. Check public business details and a test receipt separately before invitations. See [the billing guide](BILLING.md).
- On Node 24.12, lint, type checking, production build, 112 tests with zero skips, `npm run test:stripe-lifecycle` and `npm run test:plans` passed. The plans test used an intercepted destination. The restarted private preview verified the Starter price and signed event listener and served VODLoot with account mode and billing enabled.
- **Cost $0.** No live settings or payments changed. Next, confirm the private Linux host and monthly quote before provisioning. Use [the hosting review](HOST-COSTS.md) and [rehearsal instructions](HOSTING.md). External beta admission remains closed.

## VODLoot identity · 27 December 2026

On local main, based on 1644bc0. The [private preview](https://127.0.0.1:44174/) serves the rebuilt VODLoot app. The [desktop](evidence/visitor-home.png) and [phone](evidence/mobile-visitor.png) captures show the split V-shaped bolt, near-black surfaces, violet controls and highlighted sample cue. **Read in context** opens the real sample selection. The update covers authentication, Radar, Vault, editor, billing, notifications, owner tools, service copy, export names, study materials and the [product specification](VODLOOT_SPEC.md). Existing storage, backups and account settings use their original identifiers. See [decisions](DECISIONS.md).

- On Node 24.12, `npm run lint`, `npm run typecheck`, `npm run build` and `npm test` passed. All 112 tests passed, with zero skips. Chrome rendered the artwork via `node scripts/brand-assets.mjs`. The first touch icon capture was cropped. Rendering it in a separate page fixed the image and the regenerated files were checked.
- `npm run test:e2e` passed all eight flows including keyboard navigation, old project loading, mobile accessibility, study feedback and Vault downloads. `npm run test:accounts` and `npm run test:host-browser` passed the guest, sign-in, account isolation, workspace download and private asset checks. The new keyboard check opens the sample excerpt and confirms focus returns on Escape.
- `npm run test:recording`, `npm run test:queue` and `npm run test:editor` passed using original test media. The tests exercised real local WAV and MP4 transcription through JSON export, closed-tab processing, cancellation and playable individual and sequence MP4s. `npm run test:owner` passed with a synthetic owner. `npm run test:restore` passed with a temporary encrypted backup.
- `npm run test:plans`, `npm run test:billing` and `npm run test:stripe-lifecycle` passed with local fixtures and intercepted checkout navigation. The usual preview had no active transcription jobs and was restarted with `npm run beta`. Startup verified the existing Stripe test price. No external payment or hosted checkout was performed.
- Verified the HTML, JavaScript, CSS, bolt and PNGs matched the build over certificate-checked loopback HTTPS. The old icon returned 404. The first billing check expected 401 but lacked an origin and received 403. Verified both guards separately. A same-origin signed-out request returned 401 and a request without origin returned 403. Chrome with the local certificate pinned found no horizontal page overflow or automated WCAG A/AA violations on the signed-out landing page at 320, 390, 768, 960, 1280 and 1440 px. This is a local Chrome check only.

**Incremental spend $0.** Keep external admission closed. Review [name clearance](RESEARCH.md), domain, handles, hosted Stripe display and receipts before public use. Verify deployment, security and recovery on an approved host before invitations. No public deployment, registration or GitHub rename.

## Plans, checkout and beta preparation · 27 December 2026

**Main branch, local founder testing only.** [Plans](https://127.0.0.1:44174/#plans) now uses the approved Stripe test connection on the usual Mac preview. Its earlier default was a payment simulator. The account directory, primary cookie and Mac recording pipeline stay in place. Simulated access does not transfer. `npm run beta:local` explicitly selects simulation. [Checkout guide](BILLING.md)

- Visitors can compare before signing in. Choosing Starter returns them to plans after account creation or login. Existing users can upgrade from the workspace header, recording limits or Settings. A selected file stays in its tab during checkout. The plan page shows limits, monthly renewal, pricing, test instructions, payment progress and pending or confirmed status. Completed subscriptions link back to Settings.
- Lint, strict type checking, production build and 112 tests passed with no failures or skips. Eight demo browser flows, recording import, queue, editor exports, account browser, billing browser, signed offline Stripe lifecycle and encrypted local restore passed. The new `npm run test:plans` passed signup and login continuity, keyboard checkout, an unchanged trial on an unverified return, simulated activation, selected-file preservation, cancellation and resume. Chrome accessibility and overflow checks passed at 320, 390 and 1280 px. Reviewing the 320 px capture led to moving Starter above Trial for signed-in users.
- `FIRSTCUT_TEST_STRIPE=1 npm run test:plans` verified the browser received the same Stripe-issued test destination on initial checkout and resume. The test intercepted navigation before the hosted card form and expired its unpaid session. `npm run stripe:probe` separately passed signed checkout expiry. The earlier paid test predates the new return page. A new manual payment, ordinary browser certificate trust and real hosted delivery were not verified here. The final primary preview served the built assets with certificate validation and rejected a signed-out billing request with 401.
- [Hosting shortlist](HOST-COSTS.md) and [community pilot](phase3/community-pilot.md) prepared. No host ordered, deployment, outreach, tracking, payout or live billing. **Incremental spend $0.** Await host approval and verification, then review the invitation gate. The proposed affiliate terms need a separate decision after launch.

Earlier checkpoints below are historical.

## Connected Stripe tests and Radar · 27 December 2026

**Local test billing verified. Keep live billing and external invitations off.** Added an isolated [Stripe workspace](BILLING.md#connected-stripe-tests-on-the-prepared-mac). [Normal private Radar](https://127.0.0.1:44174/#radar) retains local simulated billing. No paid services, live charges, invitations or deployment. Incremental cost **$0**. Older checkpoints below describe previous versions.

### Verified in the First Cut sandbox

- `npm run stripe:checkout` created an account-bound hosted checkout for the $14.99 monthly Starter price with automatic exclusive tax. A manual test payment led to a verified signed delivery and the temporary FIRSTCUT account changed to Starter without refresh. Scheduling cancellation and resuming worked. A full test refund restored trial access. An immediate test subscription cancellation then reached FIRSTCUT. The disposable local workspace was removed. Test records can remain visible in Stripe.
- `npm run stripe:probe` confirmed signed expiry on a different unpaid checkout with no upgrade. `npm run stripe:clock` confirmed a paid first invoice, automatic failed renewal and successful retry of the same renewal invoice. The disposable clock was deleted. This separate clock checked provider behavior. The application's failed-renewal and restore paths used signed fixtures.
- The paid run preceded a cleanup refactor, concurrent event handling fix and session cookie separation. Repeated the expiry and clock tests after those changes. The ordinary browser's certificate trust on return from checkout remains unverified. The operator CLI is for local testing only.

### Highlight detection

New imports use a local English model trained on 35 original paired examples. It considers alternative endings, incomplete thoughts, turns, repetition, promotions, pauses and microphone checks. Older projects offer **Analyze a copy with the new model**. This reuses saved text and preserves edits without new transcription. The model cannot see a silent play, hear crowd energy or judge comedic timing. Review each cut against the recording.

`npm run test:radar` compared the highest-ranked cut with one preferred interval per original synthetic script. Complete allows extra material. Mean overlap is the intersection duration divided by union duration, averaged over ten scripts.

| Version | Exact boundaries | Complete passage | Mean overlap | Included marked unwanted material |
| --- | ---: | ---: | ---: | ---: |
| Previous rules | 1/10 | 4/10 | 0.454 | 4/7 |
| Initial model | 6/10 | 9/10 | 0.809 | 2/7 |
| After addressing microphone checks | 7/10 | 10/10 | 0.909 | 1/7 |

The first run missed the tournament play. Reviewing that miss led to the sound-check change, so these are regression cases. The race finish and workshop start early and the kitchen tip ends late. Independent quality, editor preferences and retention remain unknown.

### Local verification

Node 24.12 on this Mac passed `npm run lint`, `npm run typecheck`, `npm test` (112 passed, zero failures and skips) and `npm run build`. Early type errors in provider injection and certificate narrowing were corrected. Lint caught cleanup errors that could hide an earlier failure. Reworked cleanup and reran the checks.

- `npm run test:e2e` passed eight Chrome flows including a 320 px copy test that compared the original saved record byte for byte. `test:editor`, `test:recording` and `test:queue` passed single and sequence exports with picture and sound checks, WAV and MP4 through local speech to JSON, two-account processing and closed-tab recovery.
- `npm run test:stripe-lifecycle` passed signed synthetic events including delayed activation, dispute lookup, renewal failure, recovery, partial and full refunds, replay and isolation. `test:billing` passed simulated billing and accessibility checks. `test:host-browser` and `FIRSTCUT_TEST_HOST=1 FIRSTCUT_TEST_SPEECH=1 npm run test:restore` passed signed-in speech and encrypted local recovery with old sessions rejected.
- An earlier preview still held port 44174. Confirmed no active transcription jobs, restarted that preview and verified both local workspaces served the final browser bundle over certificate-checked HTTPS. Each rejected a signed-out billing read with HTTP 401.
- Next, measure independent cuts on authorized recordings. Await a founder-approved Linux host for performance, trusted HTTPS return, restricted test credentials, delivery during outages, independent restore and security review. Confirm tax treatment, support, policies and approval before live payments. No new tax registration was made. The earlier zero-tax test does not verify collection where tax applies.

---

## Historical checkpoints

## Starter and sandbox acceptance · 27 December 2026

**Keep invitations and live billing on hold.** The founder requested local preparation until a Linux host is supplied. No deployment, live payment, new paid service, tax registration, outside invitation or unauthorized recording. Incremental spending was **$0**. Earlier checkpoints below are historical.

- [Private Settings](https://127.0.0.1:44174/#settings) runs local simulation. The updated build was verified with the local certificate. Trial includes 30 minutes per recording and 120 per UTC month. Starter includes 90 and 600 respectively at $14.99 USD per month plus applicable tax. Existing months retain usage on upgrade and downgrade. The demo stays at 30. All limits are checked server-side.
- [Sandbox acceptance](BILLING.md) covers the actual Stripe test Price, tax settings, hosted card rejection and retry, paid invoice, scheduled cancellation, resume, two refunds totaling the full test payment, and verified termination. The provider responses were replayed through FIRSTCUT’s adapter. No genuine renewal invoice resulted from moving the billing date. A test token for a failing renewal was rejected by Stripe. The application now checks the service dates on the invoice. Automatic tax returned zero for a NJ test with no registrations. The browser return reached a local certificate warning.
- Open provider checks include securely supplying dedicated server-side test credentials, trusted return URL, signed event forwarding into the application, renewal failure and retry on an actual [test clock](https://docs.stripe.com/billing/testing), taxable calculation in a registered jurisdiction and recovery against the sandbox. The read-only check refused an unconfigured process as intended. Do not enable live mode.
- [Host runner](HOSTING.md) passed on this FileVault Mac with the explicit Mac option. Default mode refused macOS as expected. No Linux test has run. External review, trusted HTTPS ingress, remote owner verification, restore to independent infrastructure, retention, operational limits, policies, customer validation and approval remain open.

### Stripe connection follow-up

The Stripe connection covers operator actions only. The app now supports restricted test keys, rejects live keys and requires a paid Checkout status alongside a matching paid invoice. The retry identifier stays stable per checkout attempt. The latest run passed all **100 unit tests**, lint, type checking, production build, the billing browser suite and signed offline lifecycle through restore. The latter used a generated restricted-key fixture and verified delayed payment activation. The subscription adapter was rechecked against the recorded sandbox responses. Direct credential permissions, event delivery and provider renewal remain unverified. See [private configuration](BILLING.md).

### Development verification before the connection follow-up

Node 24.12.0 on Apple silicon. Lint, type checking, production build and all **99 unit tests** passed. Commands were `npm run lint`, `npm run typecheck`, `npm run build` and `npm test`. The compiler initially flagged price ID narrowing in the new read-only check. A scoped closure fixed it before these runs. Browser and integration suites passed for `test:e2e`, `test:accounts`, `test:owner`, `test:owner-live`, `test:recording`, `test:editor`, `test:restart`, `test:queue`, `test:billing`, `test:host-browser`, `test:stripe-lifecycle` and hosted-mode `test:restore` on loopback. The signed offline Stripe drill restored a fresh copy with paid access suspended, rejected stale sessions and reconciled through simulated provider reads.

`FIRSTCUT_TEST_LONG=1 npm run test:starter` completed 5,400 seconds of repeated original workshop speech in 240.693 seconds through the private host, with expected timestamps, analysis, 5,400 seconds of usage, plan checks and empty scratch. This individual exercise overlapped other tests. It measures prepared audio through recognition, not a full browser conversion of a 90-minute video.

`npm run verify:host -- --mac-rehearsal` passed. Two threads per worker. Each row covers one local six-account run with a total of 365 seconds of original synthetic speech. Each had zero failed requests or jobs. Timings start at loopback upload and include project commit.

| Workers | All six complete | Longest wait | Queue read p95 | Peak sampled combined RSS |
| ---: | ---: | ---: | ---: | ---: |
| 1 | 21.761 s | 14.857 s | 2.4 ms | 763.2 MiB |
| 2 | 15.514 s | 7.234 s | 4.0 ms | 1,070.6 MiB |

The same suite checked isolation, cookie flags, protected routes, incorrect origins, content restrictions, cancellation and scratch cleanup. Encrypted restore through a new login and project read took 1.292 seconds in the final short rehearsal. The old session was rejected. Post-snapshot edits were absent. This was a small same-machine test and gives no off-site recovery guarantee.

## Standalone processing and early Phase 4 · 27 December 2026

**Local testing is ready on main. External invitations and real billing remain on hold.** [Open Settings](https://127.0.0.1:44174/#settings) after signing in and choose **Subscription → Review Starter**. The prepared beta launcher defaults to a local simulation. No payment details, live payments, provider account, public hosting or outside participants were used. Incremental cost was **$0**. The earlier checkpoints below describe older versions.

### What changed

- Standalone Node HTTPS rehearsal service with a dedicated account directory and loopback-only production assets. Browser audio conversion, bounded PCM admission, CPU worker controls, encrypted storage verification and six-session tests use the actual speech recognizer. Candidate ranking remains the deterministic mock. See [setup and benchmark commands](HOSTING.md).
- Independent agent review and regression checks found overly permissive scratch access, linked database paths, an unsafe directory permission change and stale progress on final retry. Fixed these, checked operator storage before opening the database, limited the media tools' environment and removed successful authentications from the global failed-attempt budget. See [host review and incident checks](HOST-REVIEW.md).
- Schema 5 adds separate simulated and Stripe sandbox plan records, account-bound authorization, event deduplication and paid-access checks. Local test checkout, decline, quota changes, cancellation, resuming and simulated full refunds work in Settings. The server preserves usage across plan changes. Initial proposed Starter pricing is $14.99 per month for 600 minutes per UTC month. Trial remains 120. Both keep the 30-minute file limit. [Test procedure and limitations](BILLING.md)
- The official Stripe library ran against offline fixtures. Tests cover signature verification on unmodified bytes, stale, altered and live events, incorrect prices, untrusted redirects, binding to the account, duplicate deliveries, failure and retry, renewal failure, disputes, cancellation and full refund. A real Stripe sandbox session, deployed delivery and real refund processing remain unverified. Simulated activity does not count toward Phase 3 customer demand.

### Measured synthetic demand

One standalone HTTPS run per configuration on this Apple silicon Mac, Node 24.12.0. Six disposable accounts submitted concurrent prepared audio, checked queue status and read session and project data. Each worker used two CPU threads. Timing begins when the test starts its loopback uploads and ends at the last committed project. Browser preparation and wide-area network time are excluded.

| Source durations | Workers | Total elapsed | Longest wait to start | 95th percentile queue read | Peak sampled RSS, including test process |
| --- | ---: | ---: | ---: | ---: | ---: |
| 120, 90, 60, 45, 30, 20 seconds | 1 | 21.09 s | 14.34 s | 2.5 ms | 769 MiB |
| Same six inputs | 2 | 14.51 s | 6.78 s | 3.9 ms | 1,226 MiB |
| Two 30-minute loops plus 60, 45, 30, 20 seconds | 2 | 132.92 s | 6.03 s | 3.5 ms | 1,997 MiB |

All three runs had zero failed requests or jobs and verified isolated projects, correct usage and empty scratch. The longest run covered 3,755 seconds of generated interview audio and 660 queue reads. The short uploads reached the queue first. A short recording arriving after two long ones may wait much longer. These measurements do not establish a Linux VM's capacity or customer demand.

### Verification

- Lint, strict type checking, **93 automated tests with no failures or skips**, production build and npm runtime advisory audit passed. The audit reported zero known vulnerabilities. The original seven demo browser flows, both owner suites, account and standalone host flows with speech, queue, forced restart, WAV and MP4 recording imports and clip and sequence editor suites passed. The billing browser suite used disposable accounts, 320 px and desktop views, keyboard input and automated accessibility checks. It observed no external browser requests. The confirmation actions stack on narrow screens with no horizontal overflow.
- Both the Mac and standalone service restored disposable encrypted snapshots. The standalone drill measured 1.50 s from restore invocation through fresh sign-in and a verified project read for a tiny fixture. Vault notes, cuts and a 20-second usage charge survived, stale sessions were rejected and accounts stayed isolated. Tests checked suspension of Stripe entitlements in the copy while preserving the source. Lint flagged an early void return during integration, which was corrected before the clean run.
- Before upgrading the live local database, the existing key sealed and verified a new encrypted backup outside the checkout. The private HTTPS preview advertised billing, rejected a missing origin with 403 and a same-origin signed-out account read with 401. SQLite quick check passed at schema 5 and the foreign key check returned no violations. The demo reported private accounts disabled.

**Next decision.** Rehearse on an approved Linux host, including independent off-machine recovery, retention, monitoring, owner verification, external security and rights review. This Mac had no Linux runtime, so host-specific checks remain open. Compare [provider estimates](HOST-COSTS.md) with actual host results before selecting a paid plan. Configure a separate authorized Stripe sandbox and verify test checkout, renewals and refunds before any launch discussion. No invites or revenue trials until founder approval.

## Background recording imports · 27 December 2026

**Ready for local testing in the [private workspace](https://127.0.0.1:44174). Hold external invitations.** The signed-in recording workflow extracts AAC locally when supported, requests approval before a full-video fallback, and saves the analyzed project after transcription. Once queued, work continues with the tab closed while FIRSTCUT and the Mac run. Two workers share up to 16 pending or active imports with four per account. Radar shows progress, position, estimated wait when measurable, and cancellation. The owner report shows utilization, wait and processing times, and speed. Recognition is real local Whisper. Ranking is the deterministic mock. Optional browser alerts need an open tab and permission. Delivery through the operating system was not verified.

### Verification on this Mac

- Node 24.12.0, lint, strict type checking, **73 tests passed, zero failed or skipped**, and the production build passed. The [README](README.md) lists exact commands. The private HTTPS preview passed a certificate-verified mode check, returned 401 for a signed-out queue read and upgraded the local database to schema 4. SQLite quick check returned ok. The separate demo responded in browser-storage mode.
- `npm run test:queue` used two disposable accounts and four simultaneous original 20-second imports plus one canceled waiting job. Two concurrent recognizers ran. One run finished the four jobs in 2.23 s with 42 pairs of queue reads at 1.9 ms median and 2.7 ms maximum. Under competing restart and 30-minute speech tests, another run took 10.42 s with 193 pairs at 1.8 ms median and 19.8 ms maximum. These are loopback observations, with readiness observed by polling. They cannot predict hosted service latency. The drill rejected duplicate and cross-account access, verified usage and processing aggregates, and tested a separate browser session from audio-only upload through closing the tab, reopening Radar and saving to Vault.
- `FIRSTCUT_TEST_LONG=1 npm run test:queue` generated an exact 30-minute MP4 from repeated original workshop speech and a still frame. Two successful runs reached an analyzed project in 74.93 and 81.80 s from submission. Both showed 19 distinct speech progress readings, logged 1,800 seconds and saved to Vault after closing the tab. The final run also passed navigation, progress and cancel at 320 px without extra usage. A separate padded file check verified Chrome seeking beyond 4 GiB. This does not establish throughput for real multi-gigabyte video.
- `npm run test:restart` passed the original request interruption and retry drill, then force-stopped two recognizers with one import waiting. All three resumed from retained input and counted once. Running cancellation released its reservation and cleared temporary files. Automated tests also covered migration from v3, a queue entry excluded from backup, wait estimates, capacity and title removal on deletion.
- Seven demo flows, HTTPS accounts with speech, owner browser and live authorization checks, encrypted restore with speech, WAV and MP4 import through JSON export, and single and sequence MP4 downloads with audio and picture checks passed. The UI agent also checked a simulated queue at desktop and mobile widths, including keyboard use and automated accessibility.
- During integration, TypeScript caught a missing result type for queue IDs. The long recording check also exposed a bad size assumption. This particular one-frame video was 5,598,094 bytes and the extracted audio was 5,603,958 bytes because of container overhead. Chrome did not expose the submitted file body to the test. The drill now reads the disposable queued input directly, checks its size against the actual request, and verifies a single AAC track and the exact duration. All corrected checks passed.

**Incremental cost $0.** No deployment, recruitment, payments or customer media. Next, compare the same tests with an approved Linux hosting setup and an authorized representative workload. The current storage checks and audio decoding are Mac-specific. Confirm capacity, retention, recovery and independent security review before opening the beta. The [Phase 3 guide](phase3/guide.md) now includes queue behavior. No demand results have been recorded.

## Local owner dashboard and encryption

**Ready for the founder to enroll an account on this Mac.** The private preview now serves HTTPS on port 44174. No real account was selected or elevated during development. Double-click `setup-owner.command` to trust the local certificate for the loopback address if needed, select an existing account and confirm with macOS. Cost incurred was **$0**. [Setup and reporting instructions](README.md)

- The dashboard reports service activity, space, backup evidence, usage, actual bills when supplied, invitation counts, consented study outcomes when configured, and recent owner security events. Only the designated account receives the navigation link. A session-bound one-time code requires native operator approval. Access lasts five minutes. Owner recovery, changing ownership and revocation operate locally. The newer HTTPS service does not accept bearer tokens issued by the old HTTP preview.
- The private app verifies encrypted APFS storage for its database and recording scratch. The live workspace's first authenticated encrypted backup was saved outside the checkout with a separate local key. Read-back verification passed. A disposable encrypted restore drill recovered real application reads, including 20 seconds of locally transcribed speech, and rejected the old session. Operator-created legacy plaintext snapshots need explicit migration or retirement. The live founder database was never replaced. [Backup and recovery guide](OWNER-STORAGE.md)
- Lint, strict type checking, production build and **67 unit/integration tests** passed with no skipped tests. Two owner browser suites passed. Real HTTPS checks exercised guest and tester refusal, old session invalidation, wrong-session code refusal, role revocation, and report redaction of email, IDs, credentials, private notes and source content. A separate narrow mobile fixture checked expiry, hidden-tab clearing, keyboard access and automated accessibility. Native confirmation was type-checked; the browser drill called trusted operator functions on disposable accounts. The real biometric/password prompt and login-keychain trust change require the founder.
- The seven existing demo flows, private HTTPS account workflow, original WAV and MP4 imports, actual single and sequence MP4 downloads, and the hard-stop transcription/retry drill passed. The running founder service answered a certificate-verified request and returned 404 for a signed-out owner API read. Earlier HTTP and plaintext-backup instructions below describe prior checkpoints.
- Before external beta, approve the hosted environment and its encryption, independent recovery/retention, key custody, monitoring and independent security review. The Mac-local design assumes control of the unlocked OS. Copies users export and their original recordings have their own protection settings. A separate off-device recovery copy has yet to be configured.

## Phase 3 demand-test rehearsal

**Local materials and tools are ready. External demand remains unmeasured.** The [field guide](phase3/guide.md) includes a first-use task, an interview and timing protocol, three filmable demo scripts with working visitor previews, proposed price prompts, a participant form and a spreadsheet-ready cohort template. Settings can download a voluntary response on the participant’s device. The moderator needs separate consent to receive it and record observations. The customer ledger contains only column headings.

- On Node 24.12, lint, strict type checking, all 61 tests (zero failed or skipped) and the production build passed. Seven reporting tests used temporary synthetic rows to check denominators, unknown outcomes, slower handoffs, incomplete costs and invalid entries. Running `npm run study:report -- phase3/metrics.csv` returned **No participants recorded.**
- All seven demo browser flows passed. At 320 px, Chrome checked the feedback dialog with keyboard and automated accessibility checks, rejected empty downloads, read the actual JSON, verified that a canceled answer was discarded and observed no HTTP writes during the flow. [Feedback screenshot](evidence/study-feedback.png)
- Private account tests passed on local HTTP and HTTPS. They exercised all three visitor messages, unknown-message fallback, a signed-in visit with a message link opening Radar, and a feedback download containing only the form version and supplied answer. Each live visitor preview passed automated accessibility and width checks at 320 and 1280 px. [Visitor screenshot](evidence/study-visitor.png)
- Original WAV and MP4 recording imports passed through Whisper, Radar, Vault and JSON export. Chrome decoded the single-clip and sequence MP4 downloads and verified the picture and audio order. These are product regression checks with original fixtures.
- Incremental spend **$0**. No deployment, outside invitations, participant media, charges or demand observations. Proposed prices, longer paid recording limits, and a 20–30 person recruitment target are study inputs. A participant's stated intention to buy is recorded separately from a verified payment.

**Next gate.** Rehearse the session locally. Benchmark one authorized representative recording on a Linux setup comparable to the proposed host, verify the hosting/privacy prerequisites below, and get founder approval before recruiting. After genuine sessions, review activation, exports, seven-day use, paired time differences and objections by cohort. Billing stays in Phase 4.

## Phase 2 recovery and privacy checkpoint

**Decision: continue founder testing locally. Hold external invitations.** Private recording imports now save the transcript project and settle its minutes together. Radar can pick up a saved project after a lost completion response. Settings shows the last ten recording attempts, supports downloading the account's workspace, and requires a password and typed confirmation to delete the account.

- Lint, strict type checking, all 54 unit/integration tests and the production build passed on the prepared Mac. Six desktop/mobile browser scenarios passed. Both original WAV and MP4 recordings reached Radar, Vault and JSON download with real local Whisper. Chrome decoded the single and sequence MP4 exports and verified their picture and sound order.
- A disposable private server was force-stopped during actual speech recognition with 20 seconds reserved. Restart marked the job interrupted, released all 20 seconds and removed temporary media. Retrying, discarding the success response, replaying the request and restarting again left one queued transcript project and exactly 20 seconds used. The duplicate request returned HTTP 409. The drill checked the operator report and event fields.
- A live snapshot restored into a new directory passed application reads for Vault notes, a cut draft, 20 seconds of usage and two isolated accounts. The restored app rejected the old session, excluded post-snapshot changes and accepted a fresh login. No founder database was restored or replaced.
- HTTP and HTTPS browser account suites passed, including export of only the owner's data, cancellation, wrong-password refusal, session revocation and successful login to the surviving second workspace. During development a deletion test read an interim message as the password failure. It now waits for the actual server response. Review also uncovered a charge-before-save gap, fixed and covered by the lost-response drill.
- Tests used disposable accounts and original fixtures. Incremental spend was **$0**. Speech recognition and media export ran locally. Candidate ranking still uses the deterministic mock.

**Before external access**, select and approve a private hosting and TLS environment, backup encryption and retention (including deletion after restore), monitoring and incident ownership. Run an independent security/privacy and multi-user review against that configuration, then return to the founder for the invitation decision. Paid-provider configuration and production billing require separate approval. [Operator instructions and test commands](README.md)

## Visitor landing and signed-in home

The private app home gives signed-out visitors a read-only original sample, plus sign-in and invitation-based registration. Opening a sample passage creates no private project. On signup or return, the account home opens Radar with its source import and existing projects. Old Overview links resolve to Radar. Signed-in Vault and Settings bookmarks open directly. Sign-out returns to the visitor home. The standalone demo remains on port 44173.

The production build, lint, strict type checking and all 40 unit/integration tests passed. Local Chrome tests verified the visitor preview, first signup, returning sign-in, refresh, Back after sign-out and direct account links on HTTP and HTTPS. The six demo regressions, real signed-in recording workflow and MP4 editor download checks passed. On the running local app, the visitor page and sample dialog passed automated accessibility checks at 320 and 1280 px. [Visitor page screenshot](evidence/visitor-home.png)

The product is in Phase 2. Phase 3 covers offer design and demand validation. Phase 4 covers provider sandbox checkout, subscription access, cancellation, refund testing, and the approval gate for production deployment and real charges. External invitations and billing remain on hold. Incremental cost was $0.

## MP4 feedback, invitations and recovery

Both export actions display a progress bar beside the chosen action. It measures the fraction of the selected footage rendered across all cuts. Preparation and finalization have separate activity states. Canceling preserves the draft, and the completion message confirms the browser download request. [Live editor screenshot](evidence/export-progress.png)

New private accounts need a single-use, email-bound invitation. Existing users can sign in as before. The local operator can issue a recovery code. Resetting a password revokes existing sessions and keeps the account's projects. The local server also accepts an operator-provided TLS keypair. The default founder preview remains on loopback HTTP. [Setup and operator commands](README.md)

Verified on the prepared Mac with Node 24.12.0 and Chrome:

- Lint, strict type checking, all 40 unit/integration tests and the production build passed. Tests covered migration of an existing account workspace, expiration, one-use redemption, password reset and session revocation.
- Chrome checked a 390 px viewport with reduced motion, including visible intermediate percentages, keyboard cancellation, retry, and progress through reordered cuts of different lengths. It decoded the downloaded single clip (1.509 seconds) and sequence (2.508 seconds) and checked their moving picture and audio order.
- The six existing browser scenarios and the real WAV and MP4 recording suites passed. The account browser suite passed on loopback HTTP and HTTPS. The HTTPS run checked the Secure cookie, transcribed the original 20-second workshop fixture, reopened a saved cut and recovered the account. A first test left the cut editor open when navigating to Settings. Closing the editor before navigation fixed the test.
- The running founder previews served the new build. The sign-up and recovery screens passed automated accessibility checks. A fresh browser profile showed progress and downloaded an MP4 from the live demo. No invitations were sent. Incremental spend was $0.

**Next gate:** verify backup and restoration with real application reads, then recover interrupted jobs and transcription reservations after a process restart. Hosted network configuration, privacy/deletion review and independent multi-user review remain open before external admission.

## Local Phase 2 and editing verification

- The signed-in workspace at [127.0.0.1:44174](http://127.0.0.1:44174) supports account registration, sign-in/out, server-side project and draft storage, and usage reporting. The existing [device-local demo](http://127.0.0.1:44173) uses the original browser storage. No founder projects were migrated.
- A creator can open a timestamped Radar or Vault candidate, preview and trim the footage, mark a manual range, save and reorder a sequence, reopen the draft, and export one MP4 or the combined sequence. The editor currently supports one video, its original framing and foreground real-time encoding. The sample text has no accompanying source footage. Adjustable 9:16 framing and editable captions are planned.
- Lint, strict TypeScript checking, 37 unit/integration tests and a production build passed with Node 24.12.0. The six existing desktop/mobile/recovery Chrome flows passed. The real WAV and MP4 recording suites each reached Vault and JSON export. The new private-workspace Chrome suite verified registration, sign-out and re-login, isolation, saved work after refresh, stale-account refusal and zero private project entries in localStorage. Actual Whisper transcription charged 20 seconds to the correct account. The private cut draft survived a reload.
- In a separate editor browser test, Chrome decoded actual 160×96 MP4 downloads. The single cut contained moving blue footage and a 790 Hz tone over 1.486 s. The reordered assembly contained blue then red footage with corresponding 790 Hz then 320 Hz audio over 3.018 s. Reattachment, source mismatch handling and account cleanup during export were checked. This establishes the short-fixture workflow in desktop Chrome. Other browsers, long MP4 exports and frame-accurate timelines are unverified.
- GitHub confirmed the supplied repository is private and initially empty. The original local development commits are preserved. The private source handoff uses a project-tree comparison, including both file content and executable permissions. Reporter fixtures, screenshots and original sample media are versioned. Founder recordings and account databases are outside the handoff.
- Local limits are 20 projects, 32 MiB combined project data and 120 minutes of audio per UTC month per account. Each recording can still occupy up to 32 GiB and contain up to 30 minutes of audio. Ranking is a deterministic mock. Pricing and commercial demand remain unvalidated. Incremental spend **$0**.
- The subsequent local admission and recovery milestone is recorded above. Founder approval is required for hosting and tester invitations.

## Transcription progress and timestamp diagnosis
Recording import now displays current stage, elapsed time and measured upload or speech-recognition percentages. The tested MP4 contained a supported AAC track lasting 1,700.93 seconds. Its first 65 seconds yielded 28 valid cues. A full local audio-only pass produced 922 cues and 30 Radar candidates using both the previous and revised parser paths. The original failure did not reproduce. Inspection found that unrelated output and parsing failures previously shared a misleading no-speech error. Machine-generated empty and zero-duration cues are now isolated and error messages identify the actual failure category.

The updated preview successfully imported the exact supplied file through an isolated Chrome profile and showed 30 candidates. Polls observed native transcription percentages from 6% to 95% before completion. Only stage and count evidence was retained in the repository. Lint, strict type checking, the production build, 28 unit/integration tests, six browser scenarios and two real recording-to-export flows passed. [Verification results](evidence/progress-verification.txt) · [Live import results](evidence/transcription-live-check.txt)

## Larger recordings
Local import now accepts up to 32 GiB per file with the existing 30-minute audio window. The form and local server share the limit. Incoming bytes are counted as they stream to temporary disk, with a free-space check and a cleanup step. The QuickTime type identifier reported by this Mac for MOV is supported.

The live browser workflow transcribed an original 30:00 QuickTime video of 345,608,692 bytes (329.6 MiB), saved a candidate and exported it to JSON. The fixture used a full-length video track and stereo PCM, with synthesized speech at the beginning and end. The 32 GiB boundary and one byte above it were checked in request validation. The full-cap transfer was not benchmarked. Lint, type checking, production build, 23 unit/integration tests, five browser scenarios and the existing WAV/MP4 recording flows passed. [Verification output](evidence/large-recording-verification.txt)

## Recording-first local workflow

The prepared Mac can now generate timestamped English transcripts from an authorized audio or video file and pass them directly into Radar. The user can save and export the results without preparing captions. Actual speech recognition runs through whisper.cpp and base.en. Moment ranking remains deterministic and simulated. Imported and machine-generated transcripts carry distinct provenance in exports. The initial 250 MiB cap was superseded by the larger recording allowance documented above. System codec support applies. URL ingestion and hosted processing remain future work.

Verified locally on 27 December 2026. The one-time setup script rebuilt the recognizer from verified cached downloads. Lint, strict type checking, 22 unit/integration tests, a production build, and five existing browser scenarios passed. Two additional Chrome flows each transcribed real synthesized speech from a freshly generated recording (WAV and H.264/AAC MP4), checked recognizable words and bounded timestamps, and saved/exported a cut. A separate request confirmed that the preview on port 44173 recognized the sample MP4. An early test depended on an evicted Chrome inspector response body. The final test verifies the words in the customer-facing export instead. These short clean fixtures establish functional operation, not real-world accuracy, speed on long sources or hosted service economics.

[Actual test output](evidence/recording-verification.txt) · [Original sample recording](examples/clock-workshop.mp4) · [Install and use](README.md). Incremental spend $0. External beta remains on hold.

## Reel-guided design update

The preview now opens on a timestamped sample excerpt and a working cut list. Each row opens its own source passage. Radar presents selected cues and their neighbors together in source order. The transcript view labels each row, so color is supplementary. Buttons retain single-line labels in the tested narrow layouts. The browser tab and static share image use FIRSTCUT branding and original sample content.

Verified application revision `fb45038`. Lint, strict type checking, 19 unit/integration tests and the production build passed. All five Chrome scenarios passed, including focus return on Escape, opening two different sample cuts, and saving/exporting after import. The narrow case used a 320-pixel viewport, a 96-character project name, an 80-character tag and a timestamp near four hours. The six screenshot states passed the automated axe checks. Desktop and mobile screenshots were visually reviewed. The running loopback preview served the final build and both static images byte-for-byte. Physical phones and public social-card crawlers remain untested. Incremental cost was $0.

[Design verification output](evidence/design-verification.txt) · [Overview](evidence/overview.png) · [Transcript context](evidence/transcript-context.png) · [Mobile overview](evidence/mobile-overview.png)

## Delivered
- Local TypeScript app, original timestamped sample and deterministic mock. All editorial grades and angles are simulated. The sample generates three reviewable candidates.
- File and paste imports require permission and valid timing evidence. Radar supports bounded windows, ranking, chronology, timeline navigation, source context, recovery and insufficient-evidence states.
- Vault persists saved/skipped moments, tags, status, notes and feedback, provides project filtering and search, and downloads CSV/JSON. Settings provides local usage and project deletion.
- Research assessed seven competitor names, dated workflow evidence, source permissions, indicative hosting and processing prices and margin assumptions. Pricing and demand remain hypotheses. See [research](RESEARCH.md).
- Local preview at [127.0.0.1:44173](http://127.0.0.1:44173). Open the sample to seed a fresh browser. See [setup](README.md).

## Initial MVP verification
Executed a clean install and all checks in sequence using Node 24.12.0, npm 11.6.2 and Chrome 146.0.7680.80 on Apple Silicon. See the [actual command output](evidence/verification.txt).

| Command | Final result |
| --- | --- |
| npm ci and npm audit | Clean install, 22 packages audited, zero reported advisories |
| npm run lint | Six TS/JS files checked, zero diagnostics |
| npm run typecheck | Strict TypeScript check passed |
| npm test | 19 passed, zero failed or skipped. Parser/engine fixtures plus storage and workflow integration |
| npm run build | Vite production build passed |
| npm run test:e2e | Three Chrome scenarios passed against the production build. Desktop 1440×920, mobile viewport 390×844, recovery 1280×800 |

Chrome exercised sample analysis, invalid paste, missing authorization, VTT file recovery, context, saving, feedback, annotations, search, reload and project-scoped downloads. The test compared exported evidence to the original fixture and checked CSV quoting. An interrupted-job fixture verified resume, skip and deletion. The tests observed zero uncaught page errors and zero external HTTP(S) requests from the application. Automated axe WCAG 2/2.1 A/AA checks found zero violations on the five captured views. Mobile coverage used desktop Chrome viewport emulation. Screen-reader, physical-device, Safari and Firefox testing remain open.

Screenshots: [overview](evidence/overview.png), [Radar](evidence/sample-radar.png), [Vault](evidence/vault.png), [mobile overview](evidence/mobile-overview.png), [mobile Radar](evidence/mobile-radar.png).

## Failures resolved and access limits
- Dependency audit initially flagged the dev server and a transitive package. Updated both and reinstalled from the lockfile.
- The host's bundled Node rejected Rollup's native module. Used the official Node 24.12.0 macOS ARM64 archive, verified against its published SHA-256 checksum. The prepared workspace keeps this runtime under ignored .tools/.
- Local browser testing required loopback and Chrome access. First browser run exposed an ambiguous Vault project selector. Added an explicit accessible name and verified both download formats. Review also identified stranded running jobs after refresh. Added resume and a browser regression scenario.
- Default preview port 4173 was occupied. The supplied launcher uses port 44173.
- Anonymous cloning of the supplied GitHub URL required credentials. This is an independent local repository from the mirrored contract. That Phase 1 access issue was resolved through the GitHub connection in Phase 2.

## Cost and next gate
Incremental purchases, API charges, hosting, domains, subscriptions and outreach spend incurred by this work: **$0**. Existing equipment, subscription use and operator time have no attributed cost here.

1. Keep the verified private source tree in sync. Configure authenticated command-line Git to transfer the complete earlier development history.
2. Before external users, complete the hosted identity, recovery, operations and privacy gates above. Browser-profile demo storage is suitable for a single local operator.
3. Obtain approval for any provider, budget, external data handling or outreach. Confirm brand and rights handling before public use.
4. When cleared, compare end-to-end clipper workflows with authorized sources. Include time spent acquiring captions, whether the saved moment actually becomes an edit, repeat use and willingness to pay. No customers, measured savings, retention or commercial viability have been established.
