# VODLoot | Engineering and launch plan

## Phase 0 — Validate and scaffold
Lead: inspect files, create PLAN.md, STATUS.md, DECISIONS.md, and a private Git repository locally if appropriate. Research agent: check current competitors, customer pain and source/API rights; write RESEARCH.md with evidence and uncertainty. Product agent: map core UX and write acceptance criteria. Engineering lead: choose stack and interfaces; avoid paid integrations. Deliver a reproducible local demo plan and cost estimate. Research does not block local mock development, but blocks claims or paid integrations.

## Phase 1 — Working local MVP
- Scaffold app, responsive landing, dashboard and sample project using original synthetic transcript fixtures.
- Implement SRT/VTT and timestamped text parsing, normalization, safe validation, duration limits and helpful errors. Reject malformed or missing timestamps unless user explicitly selects untimed notes mode (no fabricated timestamps).
- Implement provider adapter, deterministic mock, structured output validation, candidate ranking and context viewer. Real AI provider optional behind explicit config and approved budget. Chunk long transcripts with overlap; merge near duplicates and verify evidence against source. Persist analysis status and retry safely.
- Implement timeline, candidate cards, saving/tagging, search and CSV/JSON export. Provide source links only when supplied/authorized. Add feedback (useful/not useful, reason, time saved).
- Test using fixtures: funny story, strong hook, ambiguous context, silence, malformed timestamps, long transcript, duplicate segments, prompt injection inside transcript, failed provider. Mark all simulated analyses clearly.
- Acceptance: clean setup via README, test and build commands succeed, end-to-end demo completes from import to export, no invented quotes/timestamps, accessible mobile layout, useful error states. Save screenshots and test results locally.

## Phase 2 — Private beta readiness
Add real authentication, tenant isolation, database migrations, private storage if needed, quota tracking, deletion/export, rate limits, job persistence, monitoring and audit logs. Implement server-only AI keys, cost counters, retries and per-user limits. Test authorization, abuse cases, oversized uploads, malformed AI output, idempotency, failure recovery and accessibility. Do not ingest actual customer media until privacy and permissions are addressed. Ask founder to approve provider configuration and any spend. Run independent QA and security review; report residual risks.

## Phase 3 — Demand test
Prepare beta instructions, a short interview script, three demo scripts, feedback form, landing copy, and a spreadsheet/CSV schema for acquisition and retention metrics. Founder approves recruiting/outreach and public content before sending. Test with 20–30 consenting clippers. Use genuine observed workflow timings. Give invited testers free Pro access through email-bound links. Verify signup, Intel Lite, account separation, backup and revocation before external invitations. Evaluate a separate opt-in paid cohort only after checkout is ready and payment approval and refund terms are in place. Report objections and usage by cohort. No fabricated feedback or results.

## Phase 4 — Monetization and launch gate
Implement payment provider sandbox checkout, signed webhook verification, idempotent entitlement updates, cancel/refund flows and usage limits. No real charges until approved. Verify commercial hosting, provider rights, current prices, domain/trademark, privacy/terms, rights handling, cost budgets, support contact, backups, incident response, and full test results. Founder must approve production deployment and real payment activation. Track actual per-analysis cost and churn, not just gross revenue.

## Phase 5 — Expansion only after demand
INTEL: user analytics CSV import, map performance to moments, segment by creator/topic/duration, minimum sample sizes, descriptive comparisons, explain confounding. ALERTS: permitted feeds, source deduplication, opt-in notification preferences, cost guardrails. GAPS: authorized reference corpus, transcript similarity and coverage visualization with explicit coverage limits. Live processing: verify permission, test latency and per-hour cost, shared processing only when rights allow, limit concurrency, no unlimited plans. LAB: experiment tracking. Each feature must have own acceptance tests, cost estimate and founder-approved prioritization.

## Parallel agent assignments
Lead/architect: interfaces, decisions, integration and status. Research: competitor matrix, rights, provider quotes, evidence log. UX/frontend: landing, dashboard, responsive states, accessibility. Backend/AI: ingestion, adapters, jobs, data integrity and quotas. QA/security: independent test suite, browser checks, threat review. Growth: launch materials and interview plan, drafts only. Parallelize only disjoint work; use worktrees/branches and lead review. No agent may purchase, deploy publicly or contact third parties without approval.

## Recommended commands (adapt to chosen stack)
Document exact install/dev/test/typecheck/lint/build commands in README. For npm-based project typically npm ci, npm run dev, npm run lint, npm run typecheck, npm test, npm run build, npm run test:e2e. Include .env.example and seed instructions. Never assert commands pass until run.

## Handoff at every checkpoint
STATUS.md: date, branch/commit, completed deliverables, actual commands/results, unresolved issues, costs incurred, next task, founder decisions needed. PLAN.md: ordered backlog and dependencies. DECISIONS.md: choices, rationale, alternatives. RESEARCH.md: source URLs and dated evidence. Keep a clear distinction between implemented, mocked, planned and blocked.
