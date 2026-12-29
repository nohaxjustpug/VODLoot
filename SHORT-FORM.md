# VODLoot 0.2.7 · Desktop editor and video export

Windows and Mac share the same 20 built-in videos. Choose from 16 Mega Ramp clips and four Parkour clips, or pick a video from your device. Preview and export work locally.

The [temporary owner download](deploy/README.md) is separate from [tester access](TESTER-LINKS.md). Both use the same reviewed library. Keep the temporary code and operator tools private.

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
| Mega Ramp | 16 separate GTA 5 runs, including Rainbow Freefall, Monster Truck Bounce and City Plunge | About 20 or 25 seconds each |
| Parkour | Four Minecraft runs named Cherry Cavern, Crystal Ruins, Sunset Islands and Lava Bridge | About 63–68 seconds each |

Search by name, category or clip ID. Try `monster truck`, `GTA 5` or `Minecraft`. Select **All** to search across categories. If nothing matches, **Clear filters** resets the search and category.

For a file on your computer, choose **My video** from Format or the library, confirm permission and select a playable MP4, MOV, M4V or WebM under **Background video**. VODLoot reads the file locally. Uncheck permission to forget its saved link.

## Cut a short

1. Import a video you can use and open **Edit clip** in Radar or Vault. For a saved project, open the cut editor. **Trim** sets the in and out points.
2. In **Format**, choose **Original** to preserve the frame, **Portrait** to show the full frame over a blurred copy, or **Split** for a cropped source above a second video. The vertical modes start at 1080 × 1920. Drag **Top video** between 35% and 65% and pan the source crop. Short windows scroll inside the format panel.
3. Choose a background as described above. Set **Loop start** in Format to choose the first frame for playback and export. The library's preview slider is just for browsing. New selections start at zero. Older edits using a retired video open with the first available clip at zero. Review the replacement before exporting. The silent bottom track continues across cuts in a sequence. Only the original source supplies sound.
4. Use **Captions** to pick Pop, Ink or Clean, a text color and a position. Check timing in **Preview cut**. Word highlights use estimated positions within timestamped transcript cues. Captions become part of the picture. A project uses one style for all cuts.
5. Choose **Export this clip** or add multiple selections to a sequence and choose **Export sequence**. Keep the editor visible until the video is complete. It renders in real time. Check the picture and sound before sharing.

## Reopen or remove a project

The desktop app remembers the source selected during import, a permitted custom lower video and the style in protected local records. It keeps file links. Leave the originals available to the same computer account. Older projects, moved files or transcript imports may require selecting the original once. If a draft has a saved identity, a different size or sampled fingerprint is rejected. Browser-only sessions require reattachment on reload.

Use the trash action in Projects or **Settings → Project data**. Wait for analysis to finish. Review the project name and select **Cancel** or **Delete permanently**. Deletion clears the project, its transcript, saved cuts, feedback, linked Intel posts, local file links and formatting. Source videos and exported files remain on disk.

## Footage and permissions

The founder confirmed permission to use the five supplied recordings in the desktop library on 29 December 2026. Retain the original permission records and any applicable conditions with the source material. No independent license review has been performed. Keep the five originals, cut sheet and release media out of the public repository. For **My video**, confirm permission before choosing the file and follow the terms of that video.

## Prepare the desktop library

Use the [release Mac setup](DESKTOP-BETA.md#reproduce-on-the-release-mac) with pinned Node, dependencies and local Chrome. Start from the repository root and preserve earlier installers and manifests before rebuilding. The two build types use the same versioned output names, so use fresh output folders for each pair.

1. Keep all originals outside the repository. Supply a folder and a private JSON array of five MP4 basenames in this order — the hour-long Mega Ramp, Cherry Cavern, Crystal Ruins, Sunset Islands and Lava Bridge. The prepared Mac has this list at `.tools/starter-024/sources.json`. Alternatively, omit the list when using copies named `ramp.mp4` and `parkour-1.mp4` through `parkour-4.mp4` in that order.
2. Prepare the videos once from authorized files. If the pack is already prepared, start with the two build commands. Use fresh output folders.

```sh
node scripts/prepare-starter.mjs /path/to/recordings .tools/starter-024/sources.json
npm run build:windows
npm run build:mac
npm run build
npm run test:packaged-backgrounds
```

Check that both packages contain the same 20 silent videos, matching thumbnails and no other media in their library folders. The marketing site and hosted account service do not include this collection.

For the desktop workflow on the prepared Mac, run the following in the checkout. This builds a separate test app using temporary accounts, isolated projects and a local test license service. A successful run does not establish a clean internet installation or reachability of the real account server.

```sh
node desktop/build.mjs --licensed --qa
for clip in extra-03 gta-12 file; do
  VODLOOT_TEST_STARTERS=1 VODLOOT_TEST_BACKGROUND="$clip" VODLOOT_LICENSED=1 \
    node desktop/acceptance.mjs "$PWD/.tools/mac-qa/VODLoot-darwin-arm64/VODLoot.app/Contents/MacOS/VODLoot" || break
done
```

The [preparation script](scripts/prepare-starter.mjs) verifies all five SHA-256 hashes before processing. It trims the hour at keyframes, keeps the four parkour runs at full length, and copies the original encoded pictures without re-encoding. It removes audio, checks playback and seeking in Chrome, and generates a 400 × 225 JPEG for each clip. The reviewed pack contains 20 MP4s and 20 JPEGs totaling 143,493,452 bytes. Two parkour sources are 360 × 640, two are 720 × 1280 and the ramp footage is 1280 × 720. A large crop may look softer on the lower-resolution clips.

Keep the media folder and cut sheet under the ignored `.tools/starter-024/` path. The [library validator](desktop/owner-footage.mjs) verifies the expected 20 IDs, titles, categories, durations, poster files and size limits. A release build stops if the pack is missing. Source-only editor development supports a personal video without the library. Use `VODLOOT_PREVIEW_LIBRARY=1 npm run dev` on the prepared release Mac for a local library preview.

## Developer verification

On the release Mac, use Node 24.12.0, Chrome and the Swift tools. These checks use original short test media on the local machine. The optional Apple checks decode frames and audio independently through AVFoundation. They do not launch QuickTime Player. Only set the HEVC flag for the Swift check when both HEVC encodes ran in this run.

```sh
npm run test:onboarding
VODLOOT_CHECK_UHD=1 npm run test:video-exports
VODLOOT_CHECK_UHD=1 VODLOOT_CHECK_HEVC=1 swift tests/quicktime-check.swift --fixtures
```

For a packaged test, add `VODLOOT_TEST_QUICKTIME=1` to the acceptance command above. Verify both movie containers, captions, audible source sound and a restart. Save targets use a disposable test directory. Check the native Save dialog manually on clean hardware.

Run `npm run test:shorts` for playback and decoded export checks, `npm run test:editor` for trim, sequence and cancellation checks, and `node --test tests/backgrounds.test.ts tests/media-control.test.ts` for credits, file access and saved preferences. See [paired package tests](DESKTOP-BETA.md#reproduce-on-the-release-mac) for the installer procedure.

On each platform, check that **All** shows 20 videos. Search for a clip from each category, preview it and export a two-cut sequence. Reopen the project and verify the background and start position. Test a custom file separately.
