# Changelog — Smart Gym Manager

## [0.1.0-rc1] — 2026-12-22 (Local Release Candidate — DB Verification Pending)

### Added
- **Architecture & Spec (Phase 0 / 0.1):** Complete 12-document architecture package + independent audit corrections (94/100 score).
- **Database & RLS:** Forward-only SQL migrations (`001_initial_schema.sql`, `002_roles_and_rls.sql`) with `btree_gist`, 16 tables, composite same-gym FKs, `EXCLUDE` overlap guard, standalone DB checks, append-only `payment_records` trigger, `FORCE RLS` default-deny policies, and least-privilege roles.
- **Module 1 (Auth & Gym Setup):** Async OWASP `scrypt` (`N=32768,r=8,p=3`, bounded concurrency), operator CLI (`provision-gym.ts`), single-use SHA-256 hashed setup/reset tokens, DB-backed rate limits, `__Host-` secure cookie sessions, Origin/CSRF check, magic-byte logo validation.
- **Module 2 (Members & Plans):** Plans CRUD (incl. zero-price & inline edit), member CRUD/search/detail (`/members/[memberId]`), dynamic `scheduled`/`active`/`expiring`/`expired`/`completed` lifecycle, inclusive expiry math, CSV dry-run preview/commit with optional opening balances, formula-escaped export.
- **Module 3 (Fees & Renewals):** Append-only ledger (`manual_payment`, `opening_balance`, `reversal`), audited exact full reversals, early renewal creating `scheduled` future period, FR-15/Q-03 deferred-fee exception with mandatory audit note.
- **Module 4 (Automation & Reminders):** Native TypeScript + PostgreSQL persistent job queue (`FOR UPDATE SKIP LOCKED`, `lease_token`/`fence_token`, retries, restart/missed-job catch-up), Q-04 latest-missed-milestone selector, manual `wa.me` deep links, honest status tracking.
- **Module 5 & 6 (Dashboard & Reports):** Live KPIs, date/status filters, retained daily summaries with honest `capture_mode`, monthly collections (excluding opening balances), renewals report, CSV exports.
- **Commercial Pilot Docs:** Quick-start guide, operator onboarding, backup & restore guide, 5-minute demo script, fictional sample CSV, release checklist, third-party notices.
- **Bounded list queries:** Added `LIMIT 500` guards on `listMembers`, `listFees`, and `listFollowUps`.

### Security
- Upgraded `zod` from `3.25.76` to v4, eliminating direct runtime high advisory `GHSA-mrhx-c7xc-m3w5`.
- Remaining advisories documented in `docs/FINAL_KNOWN_ISSUES.md` and `docs/SECURITY_AUDIT.md`.
