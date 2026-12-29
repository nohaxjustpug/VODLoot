# VODLoot desktop

**Private 0.2.6 owner build.** The [quick tour and export guide](../SHORT-FORM.md) covers first use, QuickTime, quality, frame rate and output size. Check the selection on the playback bar and the active sequence row. Confirm the tour appears on the first empty Radar, then use Settings to replay it. Check a MOV sequence and the default MP4 clip in an independent player.

For the Mac and Windows 0.2.6 builds, follow the [editor guide](../SHORT-FORM.md). Standard builds contain two reviewed videos with posters and credits. The owner builds use an explicit private option to include 20 additional silent videos and matching posters. Keep them out of tester distribution. The marketing build and account service do not serve the library.

Start with the [Mac and Windows tester guide](../DESKTOP-BETA.md) for the two private 0.2.6 candidates. Both support the same browser-based invitation and app license flow. Only administrators perform server maintenance in Terminal. A clean internet installation on Mac and a native Windows PC test are still required. Use only the approved [owner download window](../deploy/README.md). Invitations remain closed.

## Mac window controls

The Mac window keeps the native red, yellow and green controls in the workspace header. Drag empty header space to move the window. The VODLoot logo returns to Radar. Older copies need a new build to show the integrated controls.

## Choose the right build

- **Tester candidates** use the approved account address and separate VODLoot Beta profiles on Apple silicon Macs and Windows 11 x64 PCs. See [build instructions](../DESKTOP-BETA.md#reproduce-on-the-release-mac) and [the hosted procedure](../deploy/README.md). The Mac candidate uses a local ad hoc signature. [Apple distribution signing](SIGNING.md) is a future option that requires separate funding and approval.
- **Internal account rehearsals** use the [Mac account walkthrough](ACCOUNT-GUIDE.md) and [private server connection](../deploy/README.md). These older images point to local addresses. Keep them and the operator launchers private.
- **Original 0.1.0 Mac preview** runs independently. The setup and download rehearsal below apply only to that preview.

## Try the offline preview

Use the Apple Silicon Mac with FileVault enabled and at least 4 GiB free. Keep extra space for exports. Open **VODLoot.app** inside the generated **VODLoot Preview** folder. No Terminal, server account, API key, network connection or card is needed for editing. This build grants local preview access to Pro tools.

1. In Radar choose **Explore sample** for the transcript walkthrough. To test actual video and audio export, use **Import recording** or drop a recording you can use. The repository includes [an original short MP4](../examples/clock-workshop.mp4). Confirm permission and start transcription. Keep the app open.
2. Open a candidate in **Edit clip**. Play or scrub to a point, mark both ends and choose **Export this clip**. To combine clips from this recording, add each to the sequence, reorder, preview and export. Save files to a folder you control. Keep the window visible during rendering.
3. Save a moment to Vault. Search for it, log an example post for Intel, quit and reopen. Retain the original file to reattach it after a restart. A transcript alone does not include playable video.
4. Press Command–1 for Radar, Command–2 for Vault, Command–3 for Intel, Command–comma for Settings or Command–O in Radar for a recording.

Settings provides a workspace JSON export. Treat it as private. It is a data copy and does not recreate the original media or provide automatic recovery. The workspace lives under `~/Library/Application Support/VODLoot Preview/Workspace`. Anyone using this unlocked macOS profile can access it. Preserve that whole folder, including its device key. Existing browser and VPS projects have not moved. The engine uses a private local address with its own temporary access check. The bundled language model transcribes English. Clip rankings are experimental.

## Try the founder preview download

Keep the preview folder together. Double-click **Test Download.command** to open the private page for 15 minutes. Keep Terminal open until the transfer finishes. Control–C stops it early. Click **Download for Mac**. The file is also supplied directly as **VODLoot-0.1.0-arm64.dmg**. Quit VODLoot, open the image, drag the app to Applications if no copy is already there, eject and launch. The Applications shortcut opens the normal system folder. The local page is only for rehearsing the download.

The preview uses a local development signature. macOS may block a browser-downloaded copy. Keep system security enabled and use the original locally built app if that happens. Keep this image private. Use the [current tester candidates](../DESKTOP-BETA.md) for release qualification, including a clean installation and recovery check. No automatic updates, live payments or hosted license activation are included.

## Reproduce locally

Start at the repository root on Apple Silicon with an encrypted APFS home and checkout, Xcode command-line tools, CMake, curl and Chrome. Set CHROME_PATH if required. Use the verified Node 24.12.0 darwin-arm64 distribution extracted under .tools/node-v24.12.0-darwin-arm64 including its LICENSE. Node is bundled so the installed preview needs no separate Node installation. The root lockfile resolves Vite and esbuild. Desktop packaging tools have their own lockfile. Initial setup downloads open source dependencies, Electron and English speech weights.

```sh
export PATH="$PWD/.tools/node-v24.12.0-darwin-arm64/bin:$PATH"
npm ci
npm run setup:transcription
npm ci --prefix desktop --ignore-scripts
node desktop/node_modules/electron/install.js
node desktop/artwork.mjs
python3 -I -B desktop/installer-layout.py setup
node_modules/.bin/biome check desktop/*.mjs desktop/main.cjs desktop/*.ts desktop/workspace.css src/controls.css
node_modules/.bin/tsc -p desktop/tsconfig.json
node desktop/build.mjs --qa
node desktop/acceptance.mjs "$PWD/.tools/mac-qa/VODLoot-darwin-arm64/VODLoot.app/Contents/MacOS/VODLoot"
bash desktop/preview.sh "../VODLoot Preview"
```

Choose a fresh output directory for each build. The QA build has debugging enabled and uses a disposable test profile during automation. Never distribute it. The release build disables debugging, verifies the icon and model, excludes the Stripe SDK, signs locally and checks the app. The preview script includes the sample Radar image from acceptance testing. It downloads the resulting DMG in Chrome on loopback, compares SHA-256, mounts read-only, checks the Applications link and verifies the signatures and copied files in a temporary location. It never writes to Applications. Repeat that part with `node desktop/test-download.mjs "../VODLoot Preview"`.

Run `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`, `npm run test:e2e`, `npm run test:editor`, `npm run test:intel`, `npm run test:site` and `npm run test:motion` for shared regressions. See the [main README](../README.md) for public site build variables. Keep generated packages outside marketing-dist, public, and Git.
