# FIRSTCUT design reference

The founder selected [Charles Liu’s design polish reel](https://www.instagram.com/reel/Dg2mDu4Rx75/?lqvp=MThiMTBydTE4Nzhueg==) for the website and product. The reel compares small implementation choices. Its examples use several different brands. Apply each lesson using FIRSTCUT’s own typography, dark surfaces, lime accent and transcript content.

The times below are approximate playback positions. The middle column paraphrases the on-screen guidance. The last column gives our application to FIRSTCUT.

| Time | Detail from the reel | What to look for in FIRSTCUT |
| --- | --- | --- |
| 0:04 | Reduce competing alignment edges. | On a Radar card, align the title, excerpt and actions on one leading edge. Indent only when it communicates a relationship. |
| 0:06 | Give shared pages a deliberate title, description and preview image. | When preparing the public landing page, preview its link card with FIRSTCUT branding and original sample content. Keep private transcript text out of previews. |
| 0:07 | Choppy movement undermines an otherwise polished interaction. The reel suggests at least 24 fps. | If a menu or timeline animates, inspect it on a phone and honor reduced-motion preferences. A static state change is sufficient for saving a moment. |
| 0:09–0:10 | Keep related neutral shades in one hue family. | Compare the sidebar, card surfaces, borders and muted captions together. Use a shared cool-neutral scale. |
| 0:11–0:12 | Keep button labels on one line on small phones. | Let the action row stack before “Save to Vault” wraps inside its button. Check at narrow widths and enlarged text sizes. |
| 0:13–0:14 | Ease a gradient’s transition so its endpoint has no visible seam. | Where an overlay helps a label stay legible, inspect the edge against its background. Use a solid surface if a fade serves no purpose. |
| Around 0:15 | Use a distinguishable zero in code. | Choose a monospace face with a slashed zero for identifiers containing both letters and digits. Check a source ID containing O and 0. |
| 0:16–0:18 | Apply opacity to overlapping elements as a group. | When fading a composite timeline marker, fade its wrapper so the intersections retain their appearance. |
| Around 0:19 | Give highlights enough visual distinction. | In transcript context, make the candidate passage immediately distinguishable from the adjacent cues while keeping both readable. |
| 0:20 | Bring semantic colors into the product’s design system while preserving their meaning. | Use shared success and error colors for saved and failed states. Verify contrast on the actual panel background. |
| 0:22 | Preserve a visible keyboard focus indicator. | Tab from a candidate into its context dialog, close it, and locate focus again. Check the indicator on both dark and lime controls. |
| 0:24 | Prevent accidental sideways scrolling on phones. | Try a long project name, an unbroken tag and a wide timestamp range. Allow wrapping or scrolling within the relevant control while the page stays within the viewport. |
| 0:26 | Use sufficient stroke weight for small type. | Inspect timestamps, source labels and status messages at their rendered size. Use a legible regular weight for small labels. |
| 0:28 | Express urgency in words as well as color. | On a failed analysis, say what failed and offer the next action, such as “Retry analysis.” A colored dot alone leaves the user guessing. |
| 0:30 | Use the small viewport height for a stable full-screen mobile layout. | When a screen needs a viewport-height minimum, consider 100svh. Verify the actions remain reachable as browser controls appear and disappear, and allow longer content to scroll. |
| 0:32 | Tune shadows to the hue of a colored surface. | If a floating control needs depth above a colored panel, inspect the shadow against that panel. Existing flat surfaces can stay flat. |
| 0:34 | Hang opening quotation marks outside the text edge. | For a prominent quoted excerpt, align the first letter with subsequent lines. Keep the underlying transcript and exported quote exact. |

For a design review, open the changed screen with real interface states and the original sample. Compare desktop and narrow mobile views, use the keyboard, and inspect the longest plausible content. Record the detail that affected the decision and what you observed. Apply tips about animation, gradients and shadows only where those treatments serve the screen.
