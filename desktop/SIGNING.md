# Signed Mac beta for invited testers

This procedure prepares an Apple Silicon disk image for private distribution. It keeps the existing preview and local license tests separate. The release tool never publishes a download, changes server settings or sends invitations. A passing local check is still several steps away from a verified install.

## What needs the owner

1. Confirm [Apple Developer Program membership](https://developer.apple.com/programs/enroll/) and the identity that should appear on signed applications. Apple lists US membership at $99 per year. Individual and sole proprietor enrollment requires an Apple Account with two-factor authentication. Review the name on the identity before enrolling. Get approval before enrolling or renewing. A certificate can reveal the legal name associated with the developer account.
2. Have the account holder set up a [Developer ID Application certificate](https://developer.apple.com/developer-id/) with its private key in the release Mac's login Keychain. This workflow distributes an app inside a DMG. Developer ID Installer is intended for installer packages. Keep certificate exports, private keys and passwords off the server and out of chat, shell history and Git.
3. Review the proposed HTTPS account address `https://app.vodloot.com` and obtain the **public** issuer configuration over the established trusted administrator connection. Verify the server's identity and compare its public key with the release Mac's copy. Save only `origin` and the Ed25519 public PEM `publicKey` in `.tools/tester-issuer.json`. Leave the issuer's private key on the encrypted service host. The local test configuration in `.tools/desktop-issuer.json` is ineligible.
4. Authorize Apple verification separately. Storing a new notarization profile can contact Apple. The release step contacts Apple's timestamp service and submits the entire signed disk image for notarization. No tester data, Stripe credentials or private configuration should be in that image.

## Offline checks

Use a trusted, encrypted Apple Silicon Mac. Follow the [desktop build prerequisites](README.md) through installer layout setup. Begin in the repository root. The read-only check reports missing tools and inputs together. It looks for a matching valid identity and checks the profile name's format. It does **not** contact the notary service or verify profile credentials.

```sh
export PATH="$PWD/.tools/node-v24.12.0-darwin-arm64/bin:$PATH"
node --test desktop/sign-release.test.mjs
node desktop/sign-release.mjs check
```

The tests simulate Apple replies and failures. They do not sign code. Missing inputs cause a nonzero exit from `check`. Keep Gatekeeper enabled. For a nonstandard Chrome installation set `CHROME_PATH` to its real executable. The installer uses the repository's pinned Python layout dependencies.

Run signing checks in a normal desktop session on the release Mac. Restricted sessions can hide valid Keychain identities and certificate authorities. The checker also looks for [Finder metadata and resource forks that break signing](https://developer.apple.com/library/archive/qa/qa1940/_index.html). If detected, rebuild from clean inputs and avoid browsing inside the application with Finder. Leave quarantine and other protections intact.

## Build and inspect

Rebuild from reviewed code with the hosted issuer. Verify the configured account site and certificate separately. The local check cannot establish that the server is reachable, that the issuer belongs to you or that a license will activate on a different Mac.

```sh
node desktop/build.mjs --licensed --beta
export VODLOOT_TEAM_ID='YOURTEAMID'
export VODLOOT_NOTARY_PROFILE='vodloot-beta'
node desktop/sign-release.mjs check
```

Replace the sample team ID with the ten-character team ID from the Apple account. The tool expects exactly one usable Developer ID Application certificate for this team. It inspects `.tools/mac-beta/VODLoot-darwin-arm64/VODLoot.app`, checks the bundle identity, version, engine helpers, matching public issuer and production Electron security settings, and rejects preview, local-license and debugging builds.

## Only after approval to use Apple services

If the profile does not already exist, use Apple's [Keychain credential workflow](https://developer.apple.com/documentation/technotes/tn3147-migrating-to-the-latest-notarization-tool). For an Apple Account, enter its address locally and supply the app-specific password only at Apple's hidden prompt. The saved profile and signing certificate must use the same team.

```sh
xcrun notarytool store-credentials "$VODLOOT_NOTARY_PROFILE" --apple-id 'YOUR_APPLE_ACCOUNT' --team-id "$VODLOOT_TEAM_ID"
```

After explicit approval to submit this build, use a fresh destination outside the repository in an owner-controlled directory. Keep the approval flag scoped to that one invocation.

```sh
VODLOOT_ALLOW_APPLE_SUBMISSION=YES node desktop/sign-release.mjs release "$HOME/VODLoot-beta-candidate-1"
```

The release tool uses [Electron's signing library](https://www.electronjs.org/docs/latest/tutorial/code-signing) on a private copy. It signs nested executables including Node and the speech helper with hardened runtime and timestamps. It checks the embedded permissions after signing. Only the Electron app, its helper apps and Node may have [JIT permission](https://developer.apple.com/documentation/BundleResources/Entitlements/com.apple.security.cs.allow-jit). Any extra permission, including debugger access or disabled library validation from an upstream binary, stops the release before upload. If a signed build fails to start, investigate before relaxing any protection. [Electron's guidance](https://github.com/electron/notarize) recommends against granting unsigned executable memory on modern releases.

The tool builds the branded disk image, signs it and [submits the outer DMG to Apple](https://developer.apple.com/documentation/xcode/packaging-mac-software-for-distribution). Apple's acceptance, a stapled and validated ticket, disk integrity, Gatekeeper assessment and final signature checks are required before the output directory is created. Distribute the complete image. The outer app's resource seal covers Node and the speech helper, so replacing either file in place invalidates that seal. See [Apple's nested code guidance](https://developer.apple.com/library/archive/technotes/tn2206/).

On failure, keep the reported staging directory private. Never distribute its contents. For a rejected submission, use the reported submission ID with `xcrun notarytool log SUBMISSION_ID --keychain-profile "$VODLOOT_NOTARY_PROFILE"` on the release Mac. Check the notary history before retrying a timed-out submission. A new attempt must use a fresh destination.

## Before inviting anyone

- Retain the private `receipt.json` with Apple's submission ID and the final SHA-256. Transfer only the stapled `VODLoot-VERSION-arm64.dmg` to the approved private distribution host. Configure `VODLOOT_MAC_INSTALLER` to its real path outside the checkout and `VODLOOT_MAC_SHA256` to the digest of the **stapled** image. Confirm only authorized signed-in accounts can download it.
- Test the browser download on a separate supported Apple Silicon Mac with a fresh user, FileVault and Gatekeeper enabled. Compare the downloaded checksum, open the image, drag VODLoot to Applications, eject and launch. Repeat first launch without a network connection on a fresh test machine to check the stapled ticket. Keep quarantine protections intact.
- Reconnect and verify tester activation, complimentary Pro, account isolation, license renewal and unlinking. Run authorized sample media through transcription, review, save and export. Confirm the dashboard stays hidden for a tester. A signed disk image alone proves none of these behaviors.
- Record the Mac and OS versions, release checksum, results and unresolved defects. Hold invitations until the owner reviews the private beta decision.
