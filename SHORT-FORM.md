# VODLoot 0.2.6 · Desktop editor and video export

Windows and Mac share the same editor. The **private owner builds** include 22 videos. Ordinary builds include Drop and Garden. Both let you use a video from your device. Once installed, editing works locally.

The owner approved replacing 0.2.4 with 0.2.6 for the [existing private download window](deploy/README.md). See [release status](STATUS.md) for verification. Keep these owner installers and edits using the 20 private clips out of tester links, public posts and shared folders.

## First launch

New Windows and Mac profiles open License. Choose **Continue with Trial** or link an eligible account and open Radar. The four-step tour covers importing and queuing, finding a moment, saving it to Vault and exporting a clip or sequence. Use **Back**, **Next** or **Skip tour**. Escape dismisses the tour. Returning users can choose **Settings → Replay quick tour**. The tour never submits a recording or activates a subscription.

## Export a video

The controls above the editor apply to **Export this clip** and **Export sequence**. They reset when you close the editor. Check the dimensions and target rate shown before starting. The editor keeps the layout, captions and source audio. The file type menu is separate from **Format**, which sets the picture layout.

| Export as | Sound | Use |
| --- | --- | --- |
| MP4 · H.264 | AAC | Default for everyday playback and sharing |
| MOV · QuickTime | AAC | Recommended for Mac playback and editing. Uses H.264 |
| MP4 · HEVC or MOV · HEVC | AAC | Supported devices only. Check playback on the receiving computer |
| WebM · VP9 or MKV · VP9 | Opus | Workflows that accept these containers and codecs |

If QuickTime rejected an older file, reopen the original project, select **MOV · QuickTime** and export again. Renaming the old file will not convert it. New MP4 and MOV files use an explicit audio format and a finished movie index. A format unavailable on the current computer is disabled. Device limits can still prevent high-resolution encoding. Try a lower resolution or 30 fps.

- **Quality** sets a bitrate target. At 1080p and 30 fps, Compact targets 4 Mbps, High 12 Mbps and Maximum 32 Mbps. Rates vary with dimensions and frame rate. Maximum uses more storage and is still compressed. There is no ProRes or lossless mode.
- **Resolution** keeps the original proportions up to 4K. Original avoids stretching smaller footage. Portrait and Split default to 1080 × 1920. Choose **Up to 720p**, **Up to 1080p** or **Up to 4K** to change the output. A vertical 4K canvas is 2160 × 3840 and cannot recover missing detail from low-resolution footage.
- **Frame rate** targets 30 or 60 fps. Use 60 for suitable sources and hardware. The recorder runs in real time, so actual frame timing can vary. Keep the app visible. Canceling the export keeps the edits.

## Choose a background

Open **Edit clip → Format → Split → Browse library**. The preview shows a muted loop at a 50% split. Choose a thumbnail, play or pause, and drag the preview slider to inspect a moment. Use the arrow keys, Home or End to move between thumbnails. **Use video** applies the selection. Escape or **Close library** returns to the editor without changing the selection.

| Filter | Choices | Length |
| --- | --- | --- |
| Mega Ramp · private | 16 separate GTA 5 runs, including Rainbow Freefall, Monster Truck Bounce and City Plunge | About 20 or 25 seconds each |
| Parkour · private | Four Minecraft runs named Cherry Cavern, Crystal Ruins, Sunset Islands and Lava Bridge | About 63–68 seconds each |
| More | Drop and Garden | 18 and 27 seconds |

Search by name, category or clip ID. In the owner build, try `monster truck`, `GTA 5` or `Minecraft`. Select **All** to search across categories. If nothing matches, **Clear filters** resets the search and category.

For a file on your computer, choose **My video** from Format or the library, confirm permission and select a playable MP4, MOV, M4V or WebM under **Background video**. VODLoot reads the file locally. Uncheck permission to forget its saved link.

## Cut a short

1. Import a video you can use and open **Edit clip** in Radar or Vault. For a saved project, open the cut editor. **Trim** sets the in and out points.
2. In **Format**, choose **Original** to preserve the frame, **Portrait** to show the full frame over a blurred copy, or **Split** for a cropped source above a second video. The vertical modes start at 1080 × 1920. Drag **Top video** between 35% and 65% and pan the source crop. Short windows scroll inside the format panel.
3. Choose a background as described above. Set **Loop start** in Format to choose the first frame for playback and export. The library's preview slider is just for browsing. Drop starts at 64%, Garden at 48% and other videos at zero. The silent bottom track continues across cuts in a sequence. Only the original source supplies sound.
4. Use **Captions** to pick Pop, Ink or Clean, a text color and a position. Check timing in **Preview cut**. Word highlights use estimated positions within timestamped transcript cues. Captions become part of the picture. A project uses one style for all cuts.
5. Choose **Export this clip** or add multiple selections to a sequence and choose **Export sequence**. Keep the editor visible until the video is complete. It renders in real time. Check the picture and sound before sharing.

## Reopen or remove a project

The desktop app remembers the source selected during import, a permitted custom lower video and the style in protected local records. It keeps file links. Leave the originals available to the same computer account. Older projects, moved files or transcript imports may require selecting the original once. If a draft has a saved identity, a different size or sampled fingerprint is rejected. Browser-only sessions require reattachment on reload.

Use the trash action in Projects or **Settings → Project data**. Wait for analysis to finish. Review the project name and select **Cancel** or **Delete permanently**. Deletion clears the project, its transcript, saved cuts, feedback, linked Intel posts, local file links and formatting. Source videos and exported files remain on disk.

## Sharing and credits

**Private owner footage.** The five supplied recordings are for the owner's private test. The filename “No Copyright” does not establish permission to bundle a recording in a commercial product or to let others reuse it in exports. Review the [Minecraft video guidelines](https://www.minecraft.net/en-us/usage-guidelines) and [Rockstar fan-posting policy](https://support.rockstargames.com/articles/7bNaeoMFTV0iUDGhStTXvz/policy-on-posting-copyrighted-rockstar-games-material). Before including these clips in a tester build, record the source and written terms for each recording, underlying game material and any other third-party content. Check both installer redistribution and downstream use in edits, including commercial use. Record required credits and restrictions with the source hashes. Until then, use the ordinary builds for any separately approved tester release.

| Option | Source and changes | Sharing |
| --- | --- | --- |
| [Drop](desktop/backgrounds/drop.mp4) | [Tumbili Kings Dominion Front POV // NEW 2022 ROLLER COASTER](https://commons.wikimedia.org/wiki/File:Tumbili_Kings_Dominion_POV.webm) by The Coaster Scoop. 5–23 seconds, 18 seconds total. Real front-seat footage. | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). Credit the creator, include the source and license, and identify changes. |
| [Garden](desktop/backgrounds/garden.mp4) | [Manifold Garden B-roll](https://commons.wikimedia.org/wiki/File:Manifold_Garden_B-roll.webm) by William Chyr. 138–165 seconds, 27 seconds total. Game footage with a Wikimedia permission record. | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Credit and license shared adaptations under the same terms. Only choose it if you can share the resulting edit that way. VODLoot requires confirmation before export. |
| My video | Choose a file you have permission to use and confirm that permission. | Follow the terms of your own footage. Uncheck permission to remove the stored background link. |

Drop and Garden are trimmed, muted and resized. Split screen crops the footage and may loop it. Their credit stays in the picture. Select **Copy credit** and include it with the published post, noting further changes. If the posting terms or rights in your other material are incompatible with ShareAlike, use Drop or your own footage. See [packaged notices](desktop/backgrounds/CREDITS.txt) or [compare the two clips locally](desktop/background-review.html).

## Prepare the private owner pack

Use the [release Mac setup](DESKTOP-BETA.md#reproduce-on-the-release-mac) with pinned Node, dependencies and local Chrome. Start from the repository root and preserve earlier installers and manifests before rebuilding. The two build types use the same versioned output names, so use fresh output folders for each pair.

1. Keep all originals outside the repository. Supply a folder and a private JSON array of five MP4 basenames in this order — the hour-long Mega Ramp, Cherry Cavern, Crystal Ruins, Sunset Islands and Lava Bridge. The prepared Mac has this list at `.tools/starter-024/sources.json`. Alternatively, omit the list when using copies named `ramp.mp4` and `parkour-1.mp4` through `parkour-4.mp4` in that order.
2. Run the following commands **only for the private owner pair**. Substitute the folder containing the originals.

```sh
node scripts/prepare-starter.mjs /path/to/recordings .tools/starter-024/sources.json
npm run build:owner:windows
npm run build:owner:mac
npm run build
npm run test:packaged-backgrounds -- --owner
```

For an ordinary pair, use `npm run build:windows` and `npm run build:mac` in a separate build tree, then `npm run build` and `npm run test:packaged-backgrounds` without the owner flag. The check compares both sets of packaged files and verifies that the browser build omits the private collection.

For the desktop workflow on the prepared Mac, run the following in the checkout. This builds a separate test app using temporary accounts, isolated projects and a local test license service. A successful run does not establish a clean internet installation or reachability of the real account server.

```sh
node desktop/build.mjs --licensed --qa --owner-footage
for clip in extra-03 gta-12 file; do
  VODLOOT_TEST_STARTERS=1 VODLOOT_TEST_BACKGROUND="$clip" VODLOOT_LICENSED=1 \
    node desktop/acceptance.mjs "$PWD/.tools/mac-qa/VODLoot-darwin-arm64/VODLoot.app/Contents/MacOS/VODLoot" || break
done
```

The [preparation script](scripts/prepare-starter.mjs) verifies all five SHA-256 hashes before processing. It trims the hour at keyframes, keeps the four parkour runs at full length, and copies the original encoded pictures without re-encoding. It removes audio, checks playback and seeking in Chrome, and generates a 400 × 225 JPEG for each clip. The reviewed pack contains 20 MP4s and 20 JPEGs totaling 143,493,452 bytes. Two parkour sources are 360 × 640, two are 720 × 1280 and the ramp footage is 1280 × 720. A large crop may look softer on the lower-resolution clips.

Keep `.tools/starter-024/choices.json`, `sources.json` and `footage/` private. The [owner build validator](desktop/owner-footage.mjs) checks all 20 unique IDs, names, categories, durations and file sizes. The owner installer includes the clips, thumbnails and display details. Original basenames and cut positions stay in the private list. Ordinary `npm run build:windows` and `npm run build:mac` omit this pack even when it is present locally.

## Developer verification

On the release Mac, use Node 24.12.0, Chrome and the Swift tools. These checks use original short test media on the local machine. The optional Apple checks decode frames and audio independently through AVFoundation. They do not launch QuickTime Player. Only set the HEVC flag for the Swift check when both HEVC encodes ran in this run.

```sh
npm run test:onboarding
VODLOOT_CHECK_UHD=1 npm run test:video-exports
VODLOOT_CHECK_UHD=1 VODLOOT_CHECK_HEVC=1 swift tests/quicktime-check.swift --fixtures
```

For a packaged test, add `VODLOOT_TEST_QUICKTIME=1` to the acceptance command above. Verify both movie containers, captions, audible source sound and a restart. Save targets use a disposable test directory. Check the native Save dialog manually on clean hardware.

To reproduce Drop and Garden, obtain the original WebMs through the linked Commons file pages, name them Drop.webm and Garden.webm, then run `node scripts/prepare-backgrounds.mjs /path/to/originals` on the build Mac. This writes both MP4s and thumbnails. The tool verifies the source hashes and uses local decoding and encoding. Compare new output visually and recheck release hashes before use. Each clip is silent 1280 × 720 AVC at 30 fps.

Run `npm run test:shorts` for playback and decoded export checks, `npm run test:editor` for trim, sequence and cancellation checks, and `node --test tests/backgrounds.test.ts tests/media-control.test.ts` for credits, file access and saved preferences. See [paired package tests](DESKTOP-BETA.md#reproduce-on-the-release-mac) for the installer procedure.

On each owner build, check that **All** shows 22 videos, search and preview one from each category, and export a private two-cut sequence. Reopen the project and verify the background and start position. Repeat with **My video**. For ordinary builds, confirm only two library clips appear and no `gta-*` or `extra-*` files are present in the packaged backgrounds directory.
