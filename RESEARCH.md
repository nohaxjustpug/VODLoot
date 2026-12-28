# VODLoot market and feasibility review

Checked 27 December 2026. Public pages, no accounts, paid APIs, product trials, interviews or outreach. Prices below are publicly advertised USD web prices where identifiable. Taxes, region, discounts, checkout availability and actual service quality were outside this review.

## Commercial decision

Generic highlight discovery already has several substitutes. At the proposed $14.99 monthly price, a clipper could spend one cent more for OpusClip Starter, including editing and posting. VODLoot needs evidence that a transcript-grounded cut list fits a paid clipper's existing editing workflow. Test whether they can obtain a timestamped transcript with permission, find a worthwhile moment, verify the surrounding lines and use the export in their next edit. Count time spent obtaining the transcript. A faster analysis screen alone could mask a slower total workflow. [OpusClip pricing](https://www.opus.pro/pricing)

## Competitor check

| Product | Discovery, delivery and alerts observed | Public price and implication |
| --- | --- | --- |
| OpusClip | AI clipping with a vendor-defined virality score. Offers captions and posting. Pro lists Premiere and Resolve export. The pricing page establishes scoring and handoff. | Free includes 60 credits per month. Starter includes 150 for $15 monthly. Pro shows $174 billed annually. Direct competitor for ranking and handoff. [Plans](https://www.opus.pro/pricing) |
| Eklipse | Preview highlights from linked streams. Premium enables export, Premium Pro adds live clipping and automated publishing. The help center covers email and app notifications. | Premium $24.99 monthly or $179.99 annually. Pro $39.99 monthly or $299.99 annually. Live detection is already sold. [Pricing](https://eklipse.gg/help/how-much-does-eklipse-premium-cost/) · [Plan features](https://eklipse.gg/help/is-eklipse-free-or-paid/) |
| StreamLadder | ClipGPT finds and edits moments from Twitch and Kick streams. Creator lists up to 30 clips per stream under fair-use limits. | Basic manual editor free. Starter $15 monthly. ClipGPT starts on Creator at $27 monthly or $270 annually. [Pricing and features](https://www.streamladder.com/pricing) |
| ClipRoute | Voice catchphrases can mark moments. Pro offers automatic clipping of new streams and scheduled posts. | Pricing page starts at $9 monthly. Entry price alone does not establish the cost of automatic discovery. [Workflow](https://cliproute.com/) · [Plans](https://cliproute.com/pricing) |
| ClipRadar | Distinct sites use this name. The indexed .app page describes daily ranked YouTube videos, a source-selection tool. The indexed .co page describes campaign alerts via email, Discord and Telegram, moment selection and a clipper workspace. Affiliation unknown. | Current checkout and price unconfirmed. The direct pages were unreadable in this review. Treat the indexed descriptions as vendor leads and recheck before making comparisons publicly. [Source discovery](https://clipradar.app/) · [Campaign discovery](https://clipradar.co/) |
| Framedrop | Historically converted long video into captioned short clips. Its founder announced closure, reported 13 January 2026. | Historical competitor. Exclude from active price comparisons. [Founder statement](https://www.linkedin.com/posts/mariotarouca_after-a-lot-of-thought-i-want-to-share-something-activity-7416830163591663616-D_w4) · [Jornal de Negócios](https://www.jornaldenegocios.pt/empresas/tecnologias/detalhe/de-promissora-ao-fecho-startup-framedrop-ai-encerra-portas) |
| Powder | Historically identified gaming highlights locally using audio and visual signals. Its company profile says operations ceased in 2025. The former Pro URL redirects to a community notice. | Indexed plan tables persist after closure. Exclude as a current offer. [Company profile](https://www.linkedin.com/company/powdergg/) · [Former Pro page](https://powder.gg/pro) |

Where a source did not establish an alert channel, availability remains unknown. A campaign-availability alert, a creator going live and a timestamped moment found within a stream serve different workflows. Products offering one do not establish demand for the others.

## Problem evidence and substitutes

- On 22 June 2018, an OBS user described spending almost two hours marking a five-hour recording and requested timestamp hotkeys. On 12 November 2022 a second user described needing chapter timestamps, and a respondent suggested existing timestamp plugins. These are self-reports from creators, with free, low-complexity alternatives. [OBS forum thread](https://obsproject.com/forum/threads/is-there-any-way-to-mark-a-specific-time-in-a-file-to-save-to-a-notepad.87035/)
- A later r/Twitch discussion (displayed as one year old on access) describes accelerated VOD review still taking hours. The poster adopted a marker workflow in Resolve after difficulties with another editor. This supports testing editor compatibility and manual markers as a baseline. It supplies neither market size nor measured VODLoot time savings. [Creator workflow discussion](https://www.reddit.com/r/Twitch/comments/1nbb7dc/collecting_clips_editing_workflow_advice/)
- Whop documents selectable campaign platforms, assets, requirements and submission review states including rejection. This verifies that campaign-specific constraints exist. It does not establish typical rejection rates, waiting times, creator consent for third-party processing or clipper earnings. [Campaign guide](https://whop.com/blog/whop-content-rewards/) · [Participation terms](https://whop.com/content-rewards-terms-of-service/)

## Source availability and integration boundaries

- YouTube caption-track downloads require OAuth scope and permission to edit the video's captions. A public watch URL is insufficient evidence of access. Local Phase 1 should accept an authorized export. [YouTube caption download reference](https://developers.google.com/youtube/data/reference/rest/v3/captions/download)
- Twitch EventSub supports broadcaster-online notifications. It can redeliver a message with the same ID. This supports a future opt-in alert with deduplication. Access to event metadata alone supplies no audio or transcript. Storage and deletion conditions apply when handling Twitch API data. Verify specific rights, permissions and scopes before connecting a channel. [EventSub overview](https://dev.twitch.tv/docs/eventsub/) · [Twitch Developer Services Agreement](https://legal.twitch.com/en/legal/developer-agreement/)
- A campaign's approved assets, platforms and terms determine permitted uses. Before accepting external media, establish who can authorize transcription, third-party processing, retention and deletion. Today's local sample and rights attestation allow product testing. No external licenses or platform permissions were obtained. [Whop terms](https://whop.com/content-rewards-terms-of-service/)

## Technical dependencies and operating assumptions

Node supports running erasable TypeScript directly, with explicit local import extensions. A separate compiler check is needed, and the browser build must produce JavaScript. Local browser storage is origin-specific, survives ordinary restarts and can be cleared or unavailable. Use one documented localhost origin for the demo. It does not provide account-based isolation or backup. For the actual tool versions and tested setup see the repository README and STATUS. [Node TypeScript execution](https://nodejs.org/learn/typescript/run-natively) · [MDN storage behavior](https://developer.mozilla.org/en-US/docs/Web/API/Window/localStorage)

The local fixture and deterministic provider require no hosting, model or transcription bill. The following estimates concern a possible later service. No provider was activated.

| Input | Public rate or assumption | Consequence |
| --- | --- | --- |
| Hosted text analysis, illustrative model | GPT-4.1 mini lists $0.40 per million input tokens and $1.60 per million output tokens, standard uncached text. | A hypothetical 12,000 total input and 2,000 output tokens cost $0.008 per run. Repeated context, retries and transcription add cost. Token counts are assumptions. [OpenAI model card](https://developers.openai.com/api/docs/models/gpt-4.1-mini) |
| Commercial hosting example | Vercel Hobby has personal/noncommercial limits. Pro lists a $20 monthly platform fee including one deploying seat and $20 in usage credit, with overages. | A single month would consume two thirds of the $30 validation ceiling before database, storage or support. The ceiling is not spending authorization. [Fair use](https://vercel.com/docs/limits/fair-use-guidelines) · [Pro billing](https://vercel.com/docs/plans/pro-plan) |
| Payment processing example | Standard US online domestic cards, 2.9% plus $0.30 per successful payment. | At $14.99, the modeled fee is about $0.73. With a 70% gross-margin target, total direct costs must stay below about $4.50 per paid customer-month, leaving about $3.76 after that fee. Billing software, refunds, support, delivery and allocated infrastructure still need costing. [Stripe pricing](https://stripe.com/pricing) |

The $5 one-off and $9.99, $14.99, $29.99 and $49.99 subscriptions remain pricing hypotheses. 401 subscriptions at $24.99 yield $10,020.99 monthly gross before taxes, fees, refunds or churn. No subscribers, willingness to pay, activation, conversion, retention, savings, acquisition cost or revenue were measured here.

## Evidence needed for the next decision

1. Finish the privacy, access-control, deletion and abuse-control work in the build plan before processing external material. Keep transcript-only scope for the next internal comparison.
2. With founder approval, observe consenting clippers using their current process and VODLoot on comparable authorized material. Record transcript acquisition time, time to first usable moment, excerpt/context corrections, saved and actually edited candidates, editor used and handoff failures. Include manual markers or their existing tool as a baseline.
3. Check repeat use at seven days, source supply and price objections before paying for better models, real-time ingest or alerts. Recruit and charge only at the respective authorized gates. Record actual token counts, retries, support time and refund experience before setting credits or promising margins.

## Hosting and community distribution · checked 27 December 2026

[OVHcloud US VPS pricing](https://us.ovhcloud.com/vps/) lists VPS-2 from $8.50 monthly for four virtual cores, 8 GB RAM and 75 GB NVMe. Its weekly image stays in the same data center. [US region documentation](https://docs.us.ovhcloud.com/en/bare-metal-cloud/vps/upgrading-configuration) names Vint Hill and Hillsboro. Target Vint Hill for the first US East quote. Verify availability, commitment, renewal, tax and ability to mount direct LUKS before purchase. A [read-only GitHub deploy key](https://docs.github.com/en/authentication/connecting-to-github-with-ssh/managing-deploy-keys) can fetch approved releases. Cost and performance remain unmeasured on Linux.

[Discord policy](https://discord.com/safety/platform-manipulation-policy-explainer) restricts unsolicited bulk messages and artificial engagement. Check server-specific rules and obtain moderator approval. US [FTC disclosure guidance](https://www.ftc.gov/business-guidance/resources/disclosures-101-social-media-influencers) covers financial and free-product relationships. Include disclosures with endorsements. The [pilot](phase3/community-pilot.md) is a hypothesis. No audience, response rate, affiliate demand or willingness to pay has been verified.

## VODLoot naming review · 27 December 2026

The founder chose VODLoot for local development. The preliminary [US federal search](https://tmsearch.uspto.gov/) found no exact record for VODLOOT, VOD LOOT or VOD-LOOT. A broad lightning design search found other filings involving video software. The V-shaped bolt still needs a visual comparison. Check [earlier unregistered uses, state records and similar marks](https://www.uspto.gov/trademarks/search/comprehensive-clearance-search-similar-trademarks) before launch or spending.

The registry check found no record for [vodloot.com](https://lookup.icann.org/en/lookup?name=vodloot.com). Registration and pricing remain unconfirmed. The founder confirmed that the existing [Instagram](https://www.instagram.com/vodloot/), [YouTube](https://www.youtube.com/@vodloot) and [Twitch](https://www.twitch.tv/vodloot) profiles are unrelated to this project. The Instagram bio mentioned streamer highlights, which could lead customers to mistake that page for our account. The review did not establish prior commercial use. Keep domains and social links out of public materials until the founder controls and verifies them.

## Public interest site · 27 December 2026

- [Netlify pricing](https://docs.netlify.com/manage/billing/billing-for-credit-based-plans/credit-based-pricing-plans/) shows 300 monthly credits on Free with a hard cap and free form submissions. A project can pause at the cap. Confirm the actual account terms at setup.
- [Static detection](https://docs.netlify.com/manage/forms/setup/), [spam filtering](https://docs.netlify.com/manage/forms/spam-filters/) and [email notifications](https://docs.netlify.com/manage/forms/notifications/) support separate interest forms without hosting the workspace. Detection injects a form name. This was simulated locally. Real inbox and provider checks require an approved public project.
- [Netlify external DNS](https://docs.netlify.com/manage/domains/configure-domains/configure-external-dns/), [Spaceship records](https://www.spaceship.com/knowledgebase/dns-records-types/) and [Zoho aliases](https://www.zoho.com/mail/help/adminconsole/user-settings.html) support keeping DNS and mail separate from the site. Use the assigned project hostname for www. The standard root A record is a fallback. Check actual project settings before editing DNS.

## Netlify Git connection · 27 December 2026

The [existing project can link a repository](https://docs.netlify.com/build/git-workflows/repo-permissions-linking/) through the GitHub App. [Private personal repositories](https://docs.netlify.com/build/git-workflows/overview/) are supported. [Build variables](https://docs.netlify.com/build/configure-builds/environment-variables/) provide the primary URL and commit references. [Ignore commands](https://docs.netlify.com/build/configure-builds/ignore-builds/) exit zero to skip. [Form detection](https://docs.netlify.com/manage/forms/setup/) must be enabled before a deployment to process new forms.
