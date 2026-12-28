# VODLoot design reference

The founder selected [Charles Liu’s design polish reel](https://www.instagram.com/reel/Dg2mDu4Rx75/?lqvp=MThiMTBydTE4Nzhueg==) for the website and product. The reel compares small implementation choices. Its examples use several different brands. Apply each lesson using VODLoot’s own typography, near-black surfaces, Ultraviolet accent and transcript content.

## VODLoot visual identity

Write **VODLoot** with uppercase VOD and L. Use the [V-shaped bolt](public/vodloot.svg) beside a compact upright monospace wordmark. The diagonal gap separates the V’s left stroke from the lightning bolt. Keep the gap open when scaling down. Place the mark alone on the browser tab, notification and home screen. The tagline is **The stream ended. The hunt starts now.** Use it on the visitor page, demo and share card. Signed-in users open Radar directly.

| Role | Color | Usage |
| --- | --- | --- |
| Canvas | **#0B0B0D** | Workspace, video surround and touch icon |
| Charcoal | **#161619** | Panels and dialogs |
| Graphite | **#1B1B1F** | Secondary controls |
| Off-white | **#F5F5F7** | Headings and source text |
| Muted | **#AAAAB4** | Context and metadata |
| Ultraviolet | **#B69BFF** | Bolt, primary actions, current destination, selection and timestamps |
| Mint and coral | **#9CE3C7** and **#FFBCB2** | Successful completion and errors, always paired with text |

Use the shared tokens in [style.css](style.css). Let the timeline show the gaps and cue lengths from the original sample. The highlighted block corresponds to the quoted passage. Avoid simulated audio levels. Keep source text and timecodes legible at 320 px.

After changing the mark, sample or typography, run `node scripts/brand-assets.mjs` with Chrome installed, inspect both PNGs, then rebuild. The [link preview](public/vodloot-preview.png) uses only the original sample. Keep all three files in the private host’s asset list. Set a fully qualified link image URL once a public domain is approved. Test screenshots can be refreshed with `npm run test:e2e` and `FIRSTCUT_SCREENSHOTS=1` on the accounts, editor and plans browser tests.

## Review guide

The times below are approximate playback positions. The middle column paraphrases the on-screen guidance. The last column gives our application to VODLoot.

| Time | Detail from the reel | What to look for in VODLoot |
| --- | --- | --- |
| 0:04 | Reduce competing alignment edges. | On a Radar card, align the title, excerpt and actions on one leading edge. Indent only when it communicates a relationship. |
| 0:06 | Give shared pages a deliberate title, description and preview image. | When preparing the public landing page, preview its link card with VODLoot branding and original sample content. Keep private transcript text out of previews. |
| 0:07 | Choppy movement undermines an otherwise polished interaction. The reel suggests at least 24 fps. | If a menu or timeline animates, inspect it on a phone and honor reduced-motion preferences. A static state change is sufficient for saving a moment. |
| 0:09–0:10 | Keep related neutral shades in one hue family. | Compare the sidebar, card surfaces, borders and muted captions together. Use a shared cool-neutral scale. |
| 0:11–0:12 | Keep button labels on one line on small phones. | Let the action row stack before “Save to Vault” wraps inside its button. Check at narrow widths and enlarged text sizes. |
| 0:13–0:14 | Ease a gradient’s transition so its endpoint has no visible seam. | Where an overlay helps a label stay legible, inspect the edge against its background. Use a solid surface if a fade serves no purpose. |
| Around 0:15 | Use a distinguishable zero in code. | Choose a monospace face with a slashed zero for identifiers containing both letters and digits. Check a source ID containing O and 0. |
| 0:16–0:18 | Apply opacity to overlapping elements as a group. | When fading a composite timeline marker, fade its wrapper so the intersections retain their appearance. |
| Around 0:19 | Give highlights enough visual distinction. | In transcript context, make the candidate passage immediately distinguishable from the adjacent cues while keeping both readable. |
| 0:20 | Bring semantic colors into the product’s design system while preserving their meaning. | Use shared success and error colors for saved and failed states. Verify contrast on the actual panel background. |
| 0:22 | Preserve a visible keyboard focus indicator. | Tab from a candidate into its context dialog, close it, and locate focus again. Check the indicator on both dark and violet controls. |
| 0:24 | Prevent accidental sideways scrolling on phones. | Try a long project name, an unbroken tag and a wide timestamp range. Allow wrapping or scrolling within the relevant control while the page stays within the viewport. |
| 0:26 | Use sufficient stroke weight for small type. | Inspect timestamps, source labels and status messages at their rendered size. Use a legible regular weight for small labels. |
| 0:28 | Express urgency in words as well as color. | On a failed analysis, say what failed and offer the next action, such as “Retry analysis.” A colored dot alone leaves the user guessing. |
| 0:30 | Use the small viewport height for a stable full-screen mobile layout. | When a screen needs a viewport-height minimum, consider 100svh. Verify the actions remain reachable as browser controls appear and disappear, and allow longer content to scroll. |
| 0:32 | Tune shadows to the hue of a colored surface. | If a floating control needs depth above a colored panel, inspect the shadow against that panel. Existing flat surfaces can stay flat. |
| 0:34 | Hang opening quotation marks outside the text edge. | For a prominent quoted excerpt, align the first letter with subsequent lines. Keep the underlying transcript and exported quote exact. |

For a design review, open the changed screen with real interface states and the original sample. Compare desktop and narrow mobile views, use the keyboard, and inspect the longest plausible content. Record the detail that affected the decision and what you observed. Apply tips about animation, gradients and shadows only where those treatments serve the screen.

## Pro and Intel Lite

Use the [Pro comparison](evidence/pro-plans.png) and [mobile plan list](evidence/mobile-plans.png) for the top tier. Reserve the ultraviolet edge, three short slashes and the crown containing the actual VODLoot bolt for Pro. Keep the plan name in text. Visitors see Pro first. During checkout preserve the selected tier and show pending or current status in words. Keep Trial and Starter prices and actions legible. Avoid popularity claims without evidence.

The [tester form](evidence/tester-signup.png) states the free access terms at signup. Intel Lite uses compact totals, comparable bars and a two-post table. The [Intel screenshot](evidence/intel-sample.png) uses synthetic numbers entered during testing. The product should always open with an empty list for a new account.

## Motion

Use the [design reel](https://www.instagram.com/reel/Dg2mDu4Rx75/?lqvp=MThiMTBydTE4Nzhueg==) at 0:07, 0:16 and 0:22 as the reference for smooth movement, grouped artwork and visible keyboard focus. The shared rules live in [motion.css](src/motion.css) and [reveal.js](src/reveal.js). Keep primary actions available immediately. Preserve text contrast during every frame.

- Reveal a section once as it comes into view. Use 9–14 px of travel and a short stagger for related items. Leave scrolling, focus, and history under browser control. Draw the real intervals on the sample timeline. Keep the selected range and both markers together.
- In the workspace, keep page transitions brief and anchor them to the destination. Show a save at its bookmark and a reorder at the changed rows. Keep routine refreshes still. Use measured progress for work in flight.
- Respect reduced motion throughout, including jumps to timeline choices. Keep content readable without animation or observation. Scroll-driven details and page crossfades depend on browser support. Check touch, keyboard, desktop, narrow screens and the motion preference while a transition is running.
