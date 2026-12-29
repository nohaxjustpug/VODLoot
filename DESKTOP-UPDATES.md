# Updating the VODLoot desktop beta

## Moving from 0.2.6

Version 0.2.6 needs a one-time manual upgrade. Sign in to [Desktop](https://app.vodloot.com/#desktop) with the account you already linked. You do not need another invitation. Choose the installer for your computer and use **Check downloaded file**. Wait for all exports and transcription jobs to finish, then quit VODLoot.

- **Windows 11 x64** — Open the verified EXE and choose **Update**. Choose **Uninstall** only if you want to remove the app. Setup stages the new program separately and attempts to restore the previous program on failure.
- **Mac with Apple silicon** — Open the verified DMG, drag VODLoot to Applications and choose **Replace**. Eject the image and reopen VODLoot from Applications.

Keep the same computer login and leave your workspace and original videos in place. If a security warning or unexpected administrator prompt appears, stop and contact [support](mailto:support@vodloot.com). The Mac build is locally signed without notarization. The Windows build is unsigned. Keep operating system protections on.

Open **Settings → App updates** to confirm version **0.2.7**. Check your license, saved edits and a short export. Under **Settings → Write feedback**, answer any questions you like and choose **Share with owner** to send your answers. **Download answers** saves a local copy. Sharing replaces your previous answers. Usage sharing is optional.

## Future updates

Linked beta devices check for updates after launch, after linking and every six hours while open. A newer eligible version downloads in the background. Click **Update ready** when you finish working, then **Install update** and **Open installer**. You can choose **Later**. The app asks before opening Setup or the disk image. Installation still uses the normal platform steps above.

Turn off **Download updates automatically** in Settings to stop scheduled checks and background downloads. **Check for updates** still works. If a check fails, confirm that the device is linked, reconnect to the internet and try again. An expired or revoked beta grant requires review by the owner. A failed check leaves the existing app in place.

## Preparing a release

1. Assign a new three-part version in both desktop package files. Keep the existing public update key for installed clients. Prepare the licensed library and both candidates following [the desktop guide](DESKTOP-BETA.md). Review both installers, sizes, executable contents and SHA-256 hashes. Do not reuse a released version number.
2. Update [qualification pins](desktop/qualification-pins.json) after independent review. Run the client and workflow tests, package checks and local hosted rehearsal. Use the matching private signing key on the release Mac to sign the exact metadata. The portable [signing utility](desktop/publish-update.cjs) also accepts a private key through a protected pipe and a matching public PEM. Only the public key belongs in source control. Keep an independently protected backup of the release key. Losing it requires a manual upgrade to establish a new key.
3. Serve each installer with its existing release record and a sibling named `<installer filename>.update.json` containing the signed payload. The account service needs no release signing key. It checks the file against its approved hash. The desktop verifies the Ed25519 signature, platform, architecture, version, size and digest before offering installation. It checks access and the file again at handoff. A signed update record does not provide Apple notarization or Windows publisher verification.
4. Before switching, require current verified backups, working rollback, no active installer transfers and owner approval. Keep both platforms on the same release. Verify account, admin and protected download routes after the switch. Retain the previous programs on encrypted storage. Avoid rolling back customer records with program files.
5. Rehearse the next release on real linked machines. Confirm that manual checks work with automatic downloads off, a new version downloads once with progress, an interrupted download leaves the current app usable, choosing Later keeps editing available, and applying the update preserves license, project and source links. Verify signed-out and revoked devices cannot fetch either package.

```sh
npm run typecheck
npm run test:updates
npm run test:admin
npm run test:hosted
npm run test:desktop-downloads
npm run test:installers
```

The automated client tests use disposable keys and simulated future releases. The browser and hosted tests exercise local accounts. A clean native upgrade and the live next-version handoff require separate device checks.
