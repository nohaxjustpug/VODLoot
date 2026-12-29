# VODLoot desktop beta for Mac and Windows

**Private 0.2.6 owner build.** The [quick tour and export guide](SHORT-FORM.md) covers first use, QuickTime, quality, frame rate and output size. Check the selection on the playback bar and the active sequence row. Confirm the tour appears on the first empty Radar, then use Settings to replay it. Check a MOV sequence and the default MP4 clip in an independent player.

**0.2.6 owner review.** This private pair includes the [20-video library, custom backgrounds, saved links, project deletion and captions](SHORT-FORM.md). Keep the founder’s download code private. The same video library is included in tester candidates. Check [current verification](STATUS.md) before downloading. Tester distribution is closed.

**29 December 2026 · Internal qualification for 0.2.6.** The owner can [test the two downloads](#first-pass-on-a-clean-computer) during the approved private window. General account access, tester invitations and payments remain closed. Both platforms still need checks on clean computers with normal browser and operating system protections.

## What a tester will do

1. Choose the [Mac guide](https://vodloot.com/download#mac) or [Windows guide](https://vodloot.com/download#windows). Check the requirements below. Request an invitation for [Mac](https://vodloot.com/testers#mac) or [Windows](https://vodloot.com/testers#windows). This records interest only.
2. Once selected, open your one-time invitation while signed out. Within 24 hours, create an account using the invited address and a password. **Desktop** should show **Tester · Free Pro**. No card or subscription is required.
3. In **Desktop**, choose your platform, download the file and select **Check downloaded file**. Select that same file in the picker. Your browser checks it locally. A match confirms its contents. It cannot establish a trusted publisher.
4. **Stop on a mismatch, security warning or administrator request.** Leave protections enabled and contact [support](https://vodloot.com/support) with the platform and message only. Never forward the invitation, passwords or device code. If all checks pass, install as shown below.
5. Choose **Connect account** on the first screen or under **License**. Sign in if prompted in your browser. Check that the email and code are yours and match the app, then choose **Approve this device** within ten minutes. Return to VODLoot. It refreshes automatically. If the browser did not open, choose **Open browser again** or use **Copy code** and paste it under **Desktop** in your account. Cancel unexpected requests. Never approve someone else’s code.

| Platform | Requirements | Install |
| --- | --- | --- |
| Mac | Apple silicon (M1 or newer), macOS 14.0 or later, private local APFS profile | Open the DMG, drag VODLoot to Applications, eject the image and open VODLoot from Applications. Keep any existing installation safe. |
| Windows | Windows 11 x64 on Intel or AMD, private local NTFS profile | Open the EXE, follow Setup in your normal user account and launch VODLoot Beta from Start. |

Use your own Mac or Windows login. It protects the key to VODLoot’s encrypted workspace. Full-drive encryption is optional for saving, transcription and activation. We recommend FileVault on Mac and BitLocker or Device Encryption on Windows to help protect original recordings and exports outside the workspace.

Leave at least 4 GiB free **after** installation, plus space for recordings and exports. Intel Macs and Windows on Arm are outside this beta. Testers use the app and their browser. They never need Terminal, server credentials, a backup passphrase, development tools or a separate model download.

One computer can be linked at a time. Use **Desktop → Unlink device** before moving to another computer. An issued license works offline until its displayed expiry, at most 24 hours. Unlinking or ending a grant leaves local projects in place. Retain the original recordings for playback and export. Recordings, transcripts and projects stay on the computer. Sending feedback and sharing usage summaries are optional. Use **Desktop → Shared feedback and usage → Remove shared data** to withdraw them.

## Internal qualification

### First pass on a clean computer

Use a browser on the computer you want to test. During the approved 24-hour window, open [download.vodloot.com](https://download.vodloot.com), enter the owner’s private download code and select **Continue**. Keep the code private. This checks installer access only. Leave account activation for the hosted test.

1. Choose **Windows** for **VODLoot-0.2.6-x64.exe** or **Mac** for **VODLoot-0.2.6-arm64.dmg**. Once downloaded, select **Choose installer** under **Check downloaded file** and pick the saved installer. Proceed only if it matches. Sign out of the download page and follow the setup instructions above. Stop at a security warning, blocked launch or administrator request.
2. Choose **Continue with Trial**. Use **Explore sample** to try suggestions and **Save to Vault**. This sample contains only text. Use a separate spoken recording for export.
3. Select **Import recording**. Choose a short English MP4 you own or the project's [20-second speech sample](examples/clock-workshop.mp4). The sample has a solid background and synthesized speech. Confirm permission, select **Transcribe and analyze**, check progress and play a suggestion. Use **Edit clip** to trim the selection.
4. Choose **Format → Split → Browse library**. Check 16 Mega Ramp, four Parkour and two More videos. Select a background, preview it, choose **Use video** and adjust **Loop start**. Also try **My video** with a local file you can use. Save your edit, use **Add to sequence**, then **Export this clip**. Add another selection and choose **Export sequence**. Play both MP4s outside VODLoot, checking sound, cuts and sequence order. Quit, reopen and check the Vault and draft. Leave the original and any custom background in place. Confirm that both reconnect without a file picker and the style and background selection persist.
5. Quit VODLoot. On Windows, reopen the same Setup, choose **Uninstall** and confirm, or use **Settings → Apps → Installed apps → VODLoot Beta → Uninstall**. On Mac, move VODLoot from Applications to the Trash. Leave the saved workspace intact. Reinstall using the same checked file and verify that your projects return under the same operating system login.
6. Record the OS, hardware, elapsed times and any warning without personal details. The hosted exercise below still needs a separate account download, device approval and free Pro verification.

On the build Mac, `npm run stage:installers` puts both files in **VODLoot Installers 0.2.6** beside the checkout. The command verifies release identity, size and hash and refuses to overwrite an existing folder. Run `npm run test:installers` to check corrupt or substituted inputs. Separate optional internal worksheets use `npm run stage:qualification` and `npm run test:qualification`. Simulated worksheet answers never qualify a build.

### Full qualification after the private desktop check

The Mac DMG has a local ad hoc app signature. There is no paid Apple enrollment, Developer ID signature or notarization in this build. The Windows installer is unsigned. Browser delivery alone does not establish that either app can launch. Review [Apple’s security guidance](https://support.apple.com/en-us/102445) and [Microsoft’s SmartScreen guidance](https://learn.microsoft.com/windows/apps/package-and-deploy/smartscreen-reputation). Keep Gatekeeper, SmartScreen and other protections on. If blocked, retain the warning without personal data, hold distribution and offer a demonstration. Never ask a tester to override a warning.

Check the following against the independently retained release record before any transfer. Each sibling folder outside the repository contains only the candidate and supporting review files. Rebuilding requires a new review and digest.

| Candidate | Bytes | SHA-256 |
| --- | ---: | --- |
| `VODLoot Mac 0.2.6/VODLoot-0.2.6-arm64.dmg` | 435914326 | `bc3ba9238863c396e657d558338211474c76a987636b6efb3743ba1122013faa` |
| `VODLoot Windows 0.2.6/VODLoot-0.2.6-x64.exe` | 413498635 | `c33ff2d9e3dc60f79b8c779acb755218143c5b3e2b654baaa7e013b5085382bf` |

- **Mac.** Run `npm run test:mac` from the release checkout to inspect the candidate, verify its manifest, rehearse a local browser transfer, mount the image and check a temporary copy. This does not launch the downloaded app. Use a separate clean Apple silicon Mac and a standard user profile for the real internet download. Test the minimum macOS version before claiming compatibility. Check Finder layout, Applications shortcut, launch, integrated traffic lights, dragging, full screen, keyboard shortcuts, relaunch and removal. Keep the private workspace at `~/Library/Application Support/VODLoot Beta/Workspace` intact. The older Preview, License Test and InterServer images are founder-only builds with separate profiles.
- **Windows.** Follow [the PC checks](WINDOWS-BETA.md#first-run-on-a-controlled-pc). Inspect installation, scaling, controls, speech, profile permissions, relaunch, uninstall and reinstall on an actual Windows 11 x64 PC. Browser layout previews and payload inspection cannot substitute for these checks.
- **Both.** Use a founder-controlled tester account after the hosted rehearsal is approved. Verify a normal browser transfer, local file check, first launch, device approval, automatic renewal, offline use, unlink, re-link and revocation. Test a sample, an original short spoken recording, then a permitted 30-minute recording. Verify progress, transcript timing, suggestions, saved trims after restart, Intel Lite, single and sequence MP4 playback with audio. Record OS, hardware, source duration, processing and export times, and failures without private content. Confirm guest, ordinary and revoked accounts cannot fetch either file.

## Distribution after founder approval

1. Complete the [private maintenance procedure](deploy/README.md), [recovery checks](deploy/README.md) and [hosted rehearsal](deploy/README.md). Obtain separate approval for public account access, installer delivery and outreach. Review **Netlify → VODLoot → Forms → testers** for opt-in requests, including the platform and its matching eligibility confirmation. Reconfirm older submissions. Affiliate interest is separate.
2. After internal qualification, start with one to three consenting testers. Use the [operator admission procedure](deploy/README.md) to issue one email-bound `tester` link per person. Send each link privately from the monitored inbox only when authorized. Never post a link publicly or attach installers. Cancel expired or unused grants with `end-test` before reviewing a replacement.
3. Follow the tester steps above. Confirm each tester gets Pro without a charge and cannot see the owner dashboard. The designated owner retains complimentary Pro through the [private account connection](https://127.0.0.1:44240/#desktop) on the Mac and approves their own Mac or Windows code there. Owner sign-in stays private. Never share the operator launcher.
4. Ask where setup was confusing, how long processing took, where the first useful moment appeared, which moments were missed and whether both exports played. Missing usage can mean someone declined sharing. Keep personal content out of feedback.
5. Use `end-test` to withdraw a grant. Verify both downloads are denied and the next online refresh shows Trial when no separate subscription applies. An offline device can retain access until the issued license expires. Handle deletion requests separately.

## Reproduce on the release Mac

Use Apple silicon, Node 24.12.0 in `.tools/node-v24.12.0-darwin-arm64` including its license, npm, Xcode command line tools, CMake, Python 3 and Chrome. Run from the repository root. The first setup downloads build dependencies and the local English speech model. Use the independently confirmed public identity in `.tools/interserver-issuer.json` to prepare `.tools/tester-issuer.json` with only `origin` set to `https://app.vodloot.com` and the identical `publicKey`. Keep all signing secrets on the protected server.

Preserve any previous reviewed candidates and manifests before rebuilding. Use fresh sibling output folders. For the **existing** candidates, skip setup and build steps and run the verification commands. The Mac build requires the sibling `VODLoot Mac` directory to be absent and creates it itself.

```sh
export PATH="$PWD/.tools/node-v24.12.0-darwin-arm64/bin:$PATH"
npm ci
npm ci --prefix desktop
npm run setup:transcription
node desktop/artwork.mjs
python3 -I -B desktop/installer-layout.py setup
npm run setup:windows
npm run setup:mac
npm run build
npm run lint
npm run typecheck
node_modules/.bin/tsc -p desktop
npm test
npm run build:windows
npm run build:mac
```

The current checkout builds locally into `VODLoot Windows 0.2.6` and `VODLoot Mac 0.2.6`. Prepare the [20-video library](SHORT-FORM.md#prepare-the-desktop-library) before either release build. Match the checksums below for the revised pair. The download page identifies this revision with **20 backgrounds**. Never substitute another build under the same hash. Each builder requires a fresh output directory for a new version. Keep both folders outside version control. Use the following checks with existing candidates.

```sh
npm run test:windows
npm run test:windows-layout
npm run test:mac
npm run test:shorts
npm run test:editor
npm run test:onboarding
VODLOOT_CHECK_UHD=1 npm run test:video-exports
node tests/windows-download.mjs "$PWD/../VODLoot Windows 0.2.6/VODLoot-0.2.6-x64.exe" "$PWD/../VODLoot Mac 0.2.6/VODLoot-0.2.6-arm64.dmg"
# Only with the reviewed private 0.2.6 pair present
npm run test:desktop-downloads
npm run test:issuer
npm run test:issuer-host
npm run test:issuer-recovery
npm run test:hosted
unset VODLOOT_PUBLIC_APP
VODLOOT_SITE_ORIGIN=https://vodloot.com VODLOOT_SUPPORT_EMAIL=support@vodloot.com VODLOOT_POLICY_DATE=2026-12-28 npm run build:site
npm run test:site
npm run test:portal
```

The private owner pair is blocked from tester staging. For a separately reviewed release with approved media, the operator-only `npm run stage:windows` command stages the shared account service for **both** platforms. It needs the reviewed host scripts, existing private bundle, known host and verified proxy archives. Confirm the fresh `.tools/windows-host.*` folder includes both `release.json` for Windows and `mac-release.json` for Mac. Keep its checksums with the matching staged files. Staging makes no deployment. Review the policy date and update the download tests and hashes on every new release.
