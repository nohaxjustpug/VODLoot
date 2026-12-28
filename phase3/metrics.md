# VODLoot demand-test ledger

The [empty CSV](metrics.csv) is a spreadsheet template for a facilitator. No entries means no customer evidence. The report works offline and reads one file. VODLoot does not populate it from account data or track people in the background.

## Before a session

Use this ledger only for approved research with consenting participants. Tell each person which actions you want to observe, who will see the results and how long the operator will keep them. Agree on withdrawal and deletion before observing. Give the participant a random study ID. Keep any contact details and consent records separately with restricted access.

Copy the header into a private directory outside the repository and synced project files. Keep completed ledgers, interview notes and reports out of Git. Use one row per person, including people who decline the offer or stop early. Remove the row if consent is withdrawn. The built-in sample, operator rehearsals, browser tests, demos and employee accounts do not count as participants or real activation.

```sh
mkdir -p -m 700 ../firstcut-study
cp phase3/metrics.csv ../firstcut-study/session.csv
node scripts/cohort-report.mjs ../firstcut-study/session.csv
```

Set the spreadsheet's text import option for IDs, categories and ISO dates. Preserve the original header, column order and UTF-8 CSV format when saving. The report still reads VODLoot task times from `firstcut_seconds` so previous ledgers remain usable. Blank means unknown or unobserved. Enter a numeric zero or `no` only with evidence that you actually checked. No free text belongs in this sheet. Keep a paraphrase of the participant's objection in private session notes under the study ID if they agree.

## What to enter

| Column | Entry and evidence |
| --- | --- |
| participant_id | Unique study ID with `P-` followed by 3–8 digits. A returning participant keeps one row. |
| cohort | Required lowercase category, such as `week-one`. Assign by a prespecified enrollment window or test group, before seeing outcomes. |
| consented_on | Required UTC calendar date (`YYYY-MM-DD`) of enrollment with consent. |
| channel | Required lowercase acquisition category based on how this participant actually arrived, e.g. `creator-referral`. Use `unknown` for missing attribution. |
| message | Primary message shown to the participant. Assign one of `time-saved`, `overlooked-moments`, `past-performance`. Record it when shown. The last message tests interest in learning from past results. Intel remains planned. |
| analyzed | `yes` when a consented participant's authorized non-sample source finishes analysis and yields a reviewable candidate. Use `no` if their measured session ended without this milestone. Otherwise leave blank. |
| saved, exported | Record separately. A save means at least one moment saved to Vault. An export means an observed completed download from their authorized project (CSV, JSON or MP4). Count each person once for each milestone. Opening a menu or exporting the entire account does not count. Rates use activated participants with known outcomes. |
| d7_return | Look for a second distinct session with a qualifying action (analysis, candidate review, save or export) on exactly UTC date `consented_on + 7 days`, following an earlier qualifying session. A landing-page visit or follow-up interview alone does not qualify. Enter `yes` with consented evidence of the return, `no` with confirmation of no qualifying return in the whole window. If the person cannot be reached or consented evidence is incomplete, leave blank. |
| baseline_seconds, firstcut_seconds | Use a stopwatch for two comparable, completed tasks. Decide the same endpoint before starting, e.g. a context-checked timestamp and handoff. Use comparable unfamiliar passages with similar durations, alternate task order across participants and include wait and correction time. Record actual elapsed seconds per method. For a partial comparison keep only the completed arm. Leave incomplete runs in notes. |
| estimated_minutes_saved | Optional signed numeric estimate from the participant for the same task. A negative value means VODLoot took longer. Never substitute an estimate for an observed stopwatch result. |
| candidates_reviewed, candidates_useful | Counts of distinct candidates reviewed and rated by this participant in the measured session, and how many they judged usable for the stated task. When judgments are incomplete, leave both blank. The report pools counts across participants and prints the number of respondents. |
| offer | Optional single price hypothesis actually shown. Codes are `founding-monthly` ($9.99/month), `starter-monthly` ($14.99/month), `pro-monthly` ($29.99/month), `studio-monthly` ($49.99/month) or `one-analysis` ($5 once). Label each as proposed. Studio requires advanced value before sale. Use one offer per participant for this comparison. Record the exact wording and limits used under the cohort protocol. |
| price_response | `interested`, `declined` or `unsure` only after showing the corresponding offer. Leave blank if the person did not respond. The report counts answers separately for each offer. |
| objection | Participant's primary objection, coded after the session, e.g. `price`, `source-limit`, `trust`, `workflow-fit`, `missing-feature`, `other` or `none-raised`. Blank means unrecorded. Allocate one category to retain a clear denominator. |
| payment | Leave blank throughout Phase 3. Only after founder approval, real checkout and clear refund terms, enter `yes` for a verified settled first purchase or `no` for a verified nonpurchase by the observation cutoff. Expressed interest and test-mode payments do not count. |
| canceled | For an actual paid subscription only, enter `yes` for a verified cancellation by the cutoff or `no` for a verified active subscription. Leave blank for one-off payments and unknowns. The reported cancellation rate uses paid participants with a known subscription status. |
| acquisition_usd, acquisition_minutes | Actual attributable cash and staff time for recruiting, entered separately. Include the full cohort's recruiting effort, including time and costs spent on contacts who never enroll. Allocate shared effort once across enrolled rows, document the rule and reconcile with the operator's totals. Enter 0 only for a verified zero. Keep a separate record of spending on campaigns with no enrollments. The report cannot infer these costs. |

## Reading the report

Run `node scripts/cohort-report.mjs PATH --as-of YYYY-MM-DD` on a saved snapshot containing only observations known by that UTC date. The date represents the start of the report day for D7 maturity. For enrollment on January 1, the observation window is January 8 UTC and the first report that accepts its outcome is January 9. The date option cannot reconstruct an earlier state from later edits to a ledger.

The report prints the combined sample and each cohort, with participant counts, activation, saves, exports and primary objections for each of the three messages. These are descriptive comparisons among enrolled participants. People who saw a message and never enrolled are outside the ledger. Rates show positive/known, percentage and unknown count. A participant whose D7 window is still open is listed separately. The observed mean uses paired differences in seconds divided by 60. Keep negative savings and compare similar tasks. Separately reported self-estimates can disagree. A zero denominator yields `n/a`.

Paid conversion and cancellations use verified statuses. A high rate with many unknowns should not drive a decision. Cash and time CAC divide all acquisition inputs for the group by its distinct verified payers. The report withholds each CAC if its inputs or any payment status are missing, or there are no payers. Verify completeness against external cost records, especially cohorts with zero enrollment. These are observed cohort figures, with no projections for later customers.

Review objection counts alongside sample size, actual use and private session notes. The target of 20–30 consenting clippers describes the study design. The five-paying-tester threshold applies after real approved checkout. Neither is evidence of demand.
