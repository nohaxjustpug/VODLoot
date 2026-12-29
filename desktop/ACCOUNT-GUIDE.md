# VODLoot on Mac · account and license test

**For both 0.2.2 candidates**, start with the [paired setup guide](../DESKTOP-BETA.md). Choose **Connect account**, check the matching code in your browser and approve your own device. The earlier profiles below use separate local services.

## InterServer founder preview

Use the new **VODLoot InterServer** folder beside the checkout. The app has a separate profile and an integrated Mac header. Keep the private server connection open and follow [the InterServer instructions](../deploy/README.md). Sign in through Safari. Choose **License → Get link code** in the app and approve only your own code in [Desktop](https://127.0.0.1:44240/#desktop). The [owner dashboard](https://127.0.0.1:44240/#owner) is also available after registration and designation.

**Test Download.command** in this folder opens a temporary download page on the Mac. The disk image is a private installation rehearsal. Do not distribute it. The older profile below still points to a separate local service.

## Test on the prepared Mac

This private 0.2.0 rehearsal uses the existing web accounts and a separate desktop profile. Leave the 0.1.0 preview and any existing Applications copy in place. No project migration or automatic billing takes place.

1. Use [Desktop in your account](https://127.0.0.1:44238/#desktop). If the server is stopped, double-click **Start Accounts.command** in **VODLoot License Test** and keep its Terminal open. It checks the existing Stripe test profile and both monthly prices. Stop with Control-C. If your browser distrusts the certificate, verify the local identity with the operator first. Never bypass a browser warning.
2. Sign in with the designated web owner account. For a separate invited tester, open the single-use invitation while signed out and register using its email address. Each gets free Pro without opening checkout. Other accounts start on Trial and can use the plan page to rehearse Stripe test mode.
3. Open the **VODLoot.app** in **VODLoot License Test**. Choose **License → Get link code** and use **Open account**. In your browser enter the code from your own Mac and choose **Approve Mac**. Leave License open or press **Refresh license**. Enter this code only in the matching local account site. It expires in ten minutes.
4. To test the installer, choose **Download for Mac** in the signed-in browser or open **Test Download.command** for a local-only download rehearsal. Open the disk image, drag to Applications only if there is no existing copy, eject it and launch. Use the original locally built app if macOS blocks this development build. Do not disable security controls or send this build to testers.
5. To move a plan, use **Desktop → Unlink Mac** and confirm. An offline Mac can retain access until the signed period ends, at most 24 hours. This does not erase local projects. Each web account can link one local profile at a time. The active license applies to all projects in that macOS profile. Keep separate Mac user accounts on a shared computer.

### Owner dashboard

Use **Settings → Owner dashboard** on the account site. A Mac linked as the owner can also choose **License → Owner dashboard**, which opens the browser. Sign in there even if the app is already activated. No dashboard request is accepted by the desktop helper. The public site contains no customer records or management screen.

Bookmark the [Mac owner dashboard](https://127.0.0.1:44238/#owner) or use **Settings → Owner dashboard**. The private VPS has a [separate link](https://127.0.0.1:44240/#owner) while connected. Sign in with the designated account. A fresh sign-in opens the read-only report for five minutes. Re-enter the account password in that browser after it locks. No Terminal command or approval code is needed to view the report. Each request checks the current owner and session. Hiding the page clears the report and a visible page refreshes every 15 seconds. An owner workspace export also requires recent authentication. Keep your password private. See [InterServer setup](../deploy/README.md) for initial account registration.

The report separates current Trial, Starter, Pro, free tester and owner accounts. Scheduled cancellations with valid access count until the period ends. Past-due access counts as Trial. Test subscriptions and simulated subscriptions are labeled separately by environment. Counts are based on the latest locally verified billing state. They do not measure revenue. The dashboard omits emails, account identifiers, payment details and project content.

The chart shows six UTC months of committed web transcription and voluntarily reported Mac usage grouped by current access. It excludes unreported desktop activity. **Settings → Write feedback** lets an activated user choose **Share with owner** and optionally include this month’s transcription time and project count. No continuous desktop analytics are collected. A new submission replaces the previous response, and a monthly summary replaces that month’s previous snapshot. A text-only answer does not erase a previous summary. The latest ten comments can be opened as plain text. Sharing comments is optional and the author can still identify themselves in text. The download button alone never shares responses. **Desktop → Shared feedback and usage → Remove shared data** withdraws both on the account service. This does not reset quotas. Responses are retained for 90 days and summaries for six calendar months, pruned at startup, dashboard refresh and export. Encrypted backups may retain older data until rotation.

## Build and reproduce

Use the [desktop build prerequisites](README.md), including Chrome, Python 3.11+, Mac command line tools, the local TLS identity and the approved Stripe test CLI profile for the account launcher. Leave the repository named firstcut beside the new release directory on the prepared Mac. Run from that repository root.

```sh
export PATH="$PWD/.tools/node-v24.12.0-darwin-arm64/bin:$PATH"
python3 -I -B desktop/installer-layout.py setup
node scripts/license-setup.ts
npm run build
export VODLOOT_LICENSED=1
node desktop/build.mjs --qa
node desktop/acceptance.mjs "$PWD/.tools/mac-qa/VODLoot-darwin-arm64/VODLoot.app/Contents/MacOS/VODLoot"
bash desktop/preview.sh "../VODLoot License Test"
VODLOOT_MAC_INSTALLER="$(cd "../VODLoot License Test" && pwd -P)/VODLoot-0.2.0-arm64.dmg" node desktop/acceptance.mjs "$PWD/.tools/mac-qa/VODLoot-darwin-arm64/VODLoot.app/Contents/MacOS/VODLoot"
```

Use a fresh destination for every build. The installer tools verify pinned wheel hashes. QA uses a temporary profile, simulated billing and port 44239. The second acceptance run checks the actual DMG through the authenticated portal. The launcher serves the local test account site on 44238 with a pinned SHA-256, a dedicated session cookie, and test-mode Stripe delivery. The account portal does not run speech workers, accept recording uploads or open web project editing. The earlier web editor remains available separately pending a verified migration. The two services share the web database. Use the new portal for account changes during this transition.

To rehearse a local tester registration use `VODLOOT_INVITE_ORIGIN=https://127.0.0.1:44238 npm run access -- tester EMAIL` from the repository root with the appropriate operator authority. Use only disposable accounts for testing. The link works on this machine only. The built-in acceptance flow needs no actual invitations. Use `npm run access -- end-test EMAIL` to end a tester grant. Do not use an ordinary invite when complimentary Pro is intended.

## Boundaries for release

- An operator-only Ed25519 key in the encrypted sibling directory .vodloot-licensing signs short-lived licenses. Only the public key, local account address and public TLS certificate enter the app. Version 0.2.2 seals the device credential with a random key protected by the operating system login. Earlier builds used FileVault-protected files. The server stores its digest. Protect the unlocked Mac and the credential like a password. It identifies an installation profile, not hardware.
- Refresh occurs on startup, every 15 minutes while running, or on request. Expiration or rejection returns the app to Trial limits. Subscription access is capped at the paid-through time. A Mac that is offline can use a previously issued unexpired license. Owner and tester grants are evaluated by the same server policy as checkout. Owner status on a device never grants administrative access.
- No centralized desktop usage enforcement, app-to-app migration, remote account endpoint, live Stripe purchases, signed update channel, Windows or Linux installer is provided by this rehearsal. Desktop quotas are local and optional usage summaries must never be trusted for enforcement. The pre-existing local web workflow is retained for recovery.
- Before admitting a tester, configure an approved HTTPS account host, verify external origin and certificate rotation, limit device-code traffic at the trusted edge, protect device credentials on supported platforms, complete recovery and access reviews, and provide a Developer ID signed, notarized build tested on a clean Mac. Confirm packaging rights, policy dates and the live payment gate separately. Rebuild for the approved host. Local and private-server profiles deliberately use loopback. The separate [beta build](SIGNING.md) requires the reviewed public signing key and the exact approved HTTPS address.
