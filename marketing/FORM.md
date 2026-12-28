# VODLoot Founding Testers — form build sheet

**Published with founder approval, 2026-12-27.** Public respondent link: https://tally.so/r/EqLzLX. Founder-approved Tally Free (2026-12-27): unlimited forms/responses and URL hidden fields under its current fair-use policy; verify terms and privacy. Alternative: Google Forms with manually prefilled Community code and restricted response sheet. Tally is connected and the founder reports the account email has been switched to the VODLoot business email. The form editor is at https://tally.so/forms/EqLzLX. A form on the main website can be linked/embedded later after approved hosting work.

## Public copy (build sheet)
**The stream ended. The hunt starts now.**
VODLoot helps independent clippers identify worthwhile moments in long recordings, review the context, save a shortlist and export cuts. We're preparing an invite-only beta and looking for active clippers who can give honest feedback. Apply for possible free Pro testing once the private beta is ready. No payment, card, promotion or positive review required. Applying does not guarantee an invitation. Takes about two minutes.

## Fields
| Question | Type | Required | Choices / details |
|---|---|---|---|
| Are you at least 18 years old? | single select | yes | Yes / No; disable submission and display adult-only notice if No; verify the Next button is blocked in preview |
| What best describes you? | single select | yes | Paid campaign clipper; independent clipper/editor; creator clipping own content; small clipping team; learning to clip; other |
| How often have you clipped in the last 30 days? | single select | yes | Daily; 3–5 days/week; 1–2 days/week; once or twice; not yet |
| What content do you typically have permission to clip? | multiple select | yes | Streams; podcasts; interviews; gaming; other; none yet |
| How much time do you typically spend searching a one-hour recording for moments? | single select | yes | Under 15 min; 15–30 min; 31–60 min; over 60 min; not sure |
| Biggest frustration with your current workflow? | short text | no | max 500 characters; no private client names or media |
| Which platforms do you post on? | multiple select | no | TikTok; Shorts; Reels; X; other; none |
| Can you test on desktop and provide optional feedback within 7 days of access? | single select | yes | Yes; Maybe; No |
| Contact email | email | yes | used only for responding to this application and agreed beta follow-up |
| Discord username | short text | no | if comfortable; never collect passwords |
| Are you interested in hearing about a possible separate affiliate pilot later? | single select | no | Yes; Maybe; No; no compensation promised |
| Public creator/profile URL | URL | no | show only if affiliate interest Yes/Maybe; no login or account access |
| Consent | checkbox | yes | I agree to be contacted about this application and have read the privacy notice. I can withdraw by contacting VODLoot. |
| Affiliate follow-up permission | checkbox | no | I agree to be contacted separately about a possible affiliate pilot. |
| source | hidden | no | e.g. discord, website, organic |
| community | hidden | no | non-personal code d001 |
| variant | hidden | no | time, moments or workflow |

The saved age No rule disables submission; verify in preview that the respondent cannot advance to contact fields. Ensure no response is stored in the No path and delete any nonqualifying records promptly. Don't request DOB, legal name, financial info, source recordings, client details, account passwords, payment details or social analytics access.

## Draft privacy notice — founder review required
VODLoot uses this information to decide who to contact about the beta, arrange testing and, only with separate permission, discuss a possible affiliate pilot. Tally processes responses for us; see https://tally.so/help/data-processing-agreement. We restrict response access to authorized VODLoot operators. We propose deleting unselected applications after 90 days, retaining selected candidate contact details only for the active beta and agreed follow-up, and deleting upon request subject to required obligations. Contact privacy@vodloot.com for access, correction or deletion requests. No public response sheet, no selling applicant information, no unsolicited marketing. Final policy and actual retention implementation require founder review.

## Implementation status (2026-12-27)
- Published with founder approval. Live link: https://tally.so/r/EqLzLX. Desktop respondent QA passed: selecting age No hides Start button and shows adult-only notice; Yes restores it; page navigation works; affiliate Yes reveals optional profile and consent; No hides them again; required beta consent checked; dummy submission succeeded and thank-you appeared. Tally retrieved the completed synthetic response with source=qa, community=test, variant=test. Exclude this single dummy from metrics; request founder confirmation before trashing. Mobile, duplicate rejection, and CSV export not tested. Logo omitted pending approved asset upload/URL; existing dark/lavender and wordmark are live. No paid upgrades.
- Saved draft: https://tally.so/forms/EqLzLX (editor link, not a public responder link).
- Configured three application pages plus thank-you page, hidden attribution fields, age No submission block, conditional optional affiliate questions, separate required beta consent and optional affiliate consent, duplicate submission setting by email, progress bar and dark/lavender styling. The saved block ledger and live desktop flow were checked; CSV export has not been tested.
- Founder confirmed privacy@vodloot.com and approved proceeding with publication after seeing the proposed retention. Manually enforce the published proposed 90-day retention for unselected applications and active beta/opted-in follow-up for selected applicants. No new paid Tally feature added. No applications solicited.
- 15% affiliate commission remains the planned pilot rate, not advertised as a live offer in the beta application. Final terms and public claims require review.
- Attribution: append `?source=discord&community=d001&variant=time` to verified responder URL, using the zero-padded prospect ID (d001–d043). Keep exact post variant and community recorded; no personal identifiers in query strings.

## Build in Tally
1. Sign into a founder-approved existing account or set up Tally using the verified VODLoot business email after domain registration and Zoho Mail configuration. Create new blank form; copy public copy above. Add fields and conditional logic for age and optional social profile. Add a visible privacy notice and consent; do not use an unconfigured address.
2. Add three hidden fields source, community, variant. Test with non-personal dummy values. URL pattern only: `https://tally.so/r/FORM_ID?source=discord&community=d001&variant=time`. Replace FORM_ID with verified published ID; do not present this pattern as live.
3. Configure thank-you message: "Thanks for applying. We'll contact selected testers as access becomes available. No purchase or promotion required." Avoid artificial urgency. Disable public response sharing and unnecessary integrations. Review access and data retention. Optional Google Sheets export must be private and approved.
4. Preview on phone and desktop; verify age gate, required fields, optional affiliate path, privacy, submission confirmation and CSV export with labeled dummy answer. Delete dummy only after confirming export. Keep real applicant data out of Git.
5. Request founder approval for publication, privacy language, source links and moderator-approved first channel. Verify actual responder link using approved public test. Later link or embed on VODLoot site only after separate authorization.

## Contact templates
Selected, pending hosting: "Thanks for applying to VODLoot! Your workflow sounds like a good fit for the upcoming beta. We're still preparing access. Would you be available for a short feedback session when it is ready? No payment or promotion is required."
Not selected / waitlist: "Thanks for your interest. We're starting with a small group and can't offer access yet. We’ll contact you if a suitable opening is available, unless you prefer to withdraw."
Affiliate interest after using product: "Thanks for trying VODLoot. You opted in to hear about potential partnerships. Would you be open to discussing a separate referral pilot? Details are not final, and there's no commitment."

## First outreach batch — prepared, not sent (2026-12-27)
Public listing focus and approximate member counts checked 2026-12-27; count is listing-reported, not verified reachable audience. Invites, rules, moderator identity and posting permission not yet checked. Amplify Media listing could not be retrieved, so deferred in favor of Content Rewards. Start with smaller communities first to learn; contact each moderator individually only after founder approves scope/message. No unsolicited bulk DMs or posts.

| Community | Listed members | Directory | Tracked application URL (time variant) |
|---|---:|---|---|
| ClipOfficial | 4,100 | https://disboard.org/server/1473417014768046153 | https://tally.so/r/EqLzLX?source=discord&community=d001&variant=time |
| Clipso | 2,200 | https://disboard.org/server/1416004039598149654 | https://tally.so/r/EqLzLX?source=discord&community=d004&variant=time |
| Reachpoint Clipping | 1,100 | https://disboard.org/server/1433487888682582291 | https://tally.so/r/EqLzLX?source=discord&community=d003&variant=time |
| ClipTanium | 226 | https://disboard.org/server/1541385050363531295 | https://tally.so/r/EqLzLX?source=discord&community=d002&variant=time |
| Content Rewards | 214,100 | https://disboard.org/server/1464347192545251422 | https://tally.so/r/EqLzLX?source=discord&community=d006&variant=time |

Moderator request draft: Hi! I’m building VODLoot, a tool to help clippers find worthwhile moments in authorized long-form content without spending so much time reviewing it. We’re recruiting a small group of adult clippers to test it for free and give honest feedback when the beta is ready. Would a short post with our application link be permitted here? If so, which channel and format work best? No worries if not.

Approved-channel post draft (replace URL with the community's exact tracked link): Spending more time looking for moments than actually clipping? We’re building VODLoot, a timestamp discovery and organization tool for clippers. We’re looking for adult clippers to try the upcoming invite-only beta for free and share honest workflow feedback. No card, purchase, promotion or positive review required. The application takes about 2–3 minutes: [community-specific form link].
