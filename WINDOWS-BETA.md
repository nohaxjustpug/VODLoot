# VODLoot Windows beta • PC qualification

**Private 0.2.6 owner build.** The [quick tour and export guide](SHORT-FORM.md) covers first use, QuickTime, quality, frame rate and output size. Check the selection on the playback bar and the active sequence row. Confirm the tour appears on the first empty Radar, then use Settings to replay it. Check a MOV sequence and the default MP4 clip in an independent player.

**0.2.6 owner review.** This private pair includes the [20-video library, custom backgrounds, saved links, project deletion and captions](SHORT-FORM.md). Keep the founder’s download code private. The same video library is included in tester candidates. Check [current verification](STATUS.md) before downloading. Tester distribution is closed.

Use the [Mac and Windows beta guide](DESKTOP-BETA.md) for both builds, file digests, security requirements and tester setup. The checks below are for an internal reviewer with an actual Windows PC. Testers use the normal installer and web account. The operator tools and commands stay private.

The 0.2.6 EXE is unsigned. Stop if SmartScreen, your browser or Windows warns, blocks installation or requests administrator approval. Keep security protections enabled. Record the warning without personal details. A matching hash alone cannot establish a trusted publisher.

## First run on a controlled PC

1. Use a standard personal account and a private local NTFS profile on Windows 11 x64 with an Intel or AMD processor. Allow at least 4 GiB free **after** installation, plus space for source material and exports. The Windows login protects the app’s encrypted workspace. Device Encryption or BitLocker is recommended for additional protection. Keep existing security settings on.
2. During the approved 24-hour owner test, open [the private download page](https://download.vodloot.com) in your PC browser. Enter the private download code, choose Windows and download only `VODLoot-0.2.6-x64.exe`. Use the browser’s file check before opening the installer. See the [one-file Trial walkthrough](DESKTOP-BETA.md#first-pass-on-a-clean-computer). Internal reviewers can also compare the Windows result below with the independent record. The candidate is 413498635 bytes. Any new build needs its own review and hash.

   ```powershell
   Get-FileHash -Algorithm SHA256 -LiteralPath '.\VODLoot-0.2.6-x64.exe'
   ```

   `c33ff2d9e3dc60f79b8c779acb755218143c5b3e2b654baaa7e013b5085382bf`
3. Only if Windows allows it, launch Setup normally and look for **VODLoot Beta** in Start. No separate download of Node or a speech model should be required. Review scaling at 100% and 150%, dragging the top bar, minimize, maximize, close, keyboard navigation, search and menus. If 0.2.3 is installed, close it, choose **Uninstall** in Setup, leave your workspace intact and launch the new Setup again.
4. Choose **Continue with Trial**. Check the sample, then transcribe a short recording you own. Check progress, transcript timing, suggestions and editing. Play both a single MP4 and a sequence outside the app. Quit and reopen with the same Windows login. Confirm the project and trims remain.
5. After testing, quit the app. Open the same Setup again, choose **Uninstall** and confirm. Alternatively, use **Settings → Apps → Installed apps → VODLoot Beta → Uninstall**. Check the Start shortcut and app folder are gone. Keep `%LOCALAPPDATA%\VODLoot Beta\Workspace` intact. Confirm saved projects survive reinstall on the protected profile.

## Separate storage and account checks

1. Internal QA may run the operator’s independently checksum-verified `Verify-PC.mjs` from its own folder with the installed runtime. It creates a disposable directory to check Windows storage permissions, SQLite, junction rejection, worker timestamps and an isolated local HTTPS identity. Do not send the operator bundle to testers.

   ```powershell
   & "$env:LOCALAPPDATA\Programs\VODLoot Beta\resources\engine\node.exe" .\Verify-PC.mjs
   ```
2. After account access is approved, repeat the browser download from **Desktop** in the controlled test account. Verify activation and a 30-minute recording you have permission to process. Check saved trims after restart, Intel Lite and both exports. Record CPU type, RAM, Windows version, source duration, processing time, export time and failures without sharing source media or identifiers.
3. Test airplane mode after pairing, relaunch and restore connectivity. Verify renewal, withdrawal of shared data, unlink and re-link, and revocation on the next successful refresh. Require a clean end-to-end pass before an external invitation.

## Distribution after founder approval

Use the [shared tester checklist](DESKTOP-BETA.md#distribution-after-founder-approval) and [hosting procedure](deploy/README.md). Windows and Mac follow the same invitation and device approval process.

## Reproduce on the release Mac

Use the [paired build and verification procedure](DESKTOP-BETA.md#reproduce-on-the-release-mac). The Windows setup uses Electron 45.8.2, Node 24.12.0, CPU-only whisper.cpp 1.8.3 with base.en and an NSIS per-user installer. The optional Windows-only delivery check remains available as `npm run test:windows-download`.
