# Development Roadmap — Smart Gym Manager (Phase 0.1)

> **Current Position:** Phase 0.1 corrections applied. **STOPPED — awaiting independent reviewer and product-owner approval before Phase 1.**

---

## Phase 0 / 0.1: Architecture & Independent Audit Corrections (Current)
- Original Phase 0 12-doc package completed (independent review verdict: CONDITIONAL PASS, 84/100).
- Phase 0.1 corrections applied across existing docs + `docs/PHASE_0_1_CORRECTION_REPORT.md`.

## Phase 1: Foundation, Auth, RLS & Gym Setup
- Separate Git repo, Next.js + TypeScript + Tailwind + PostgreSQL 15+ (`btree_gist`).
- Install required dependencies only; run and record transitive `package-lock.json` license evidence.
- Forward-only SQL migrations including least-privilege roles (`sgm_migrator`, `sgm_app`, `sgm_auth`, `sgm_provision`, `sgm_worker`), `FORCE RLS` default-deny policies, composite FKs, `EXCLUDE` overlap guard, standalone DB authority checks.
- Pure helpers: `lib/dates.ts`, `lib/money.ts` (stringified `BIGINT` JSON boundary), `lib/phone.ts` (Q-05), `lib/image-check.ts` (magic-byte validation).
- Operator CLI (`provision-gym.ts`) + single-use setup/reset tokens (Q-01), async OWASP `scrypt` with bounded concurrency (Q-07), DB-backed rate limits, `__Host-` secure cookie sessions, Origin/CSRF check.
- Gym setup & validated logo upload (FR-01–FR-04).
- `StandaloneFinancialAdapter` + disabled `SmartDukaanConnectAdapter` stub.
- **Checkpoint at end of Phase 1:** Early zero-cost deployment feasibility checkpoint (Q-06) evaluating free-tier PostgreSQL 15+ (`btree_gist`, RLS, `NOBYPASSRLS`), 08:00 IST execution, backups, and commercial TOS.

## Phase 2: Members, Plans, Scheduled Periods & CSV Import/Export
- Plans CRUD (including zero-price plans), member CRUD/search, dynamic `v_memberships_effective` (`scheduled`/`active`/`expiring`/`expired`/`completed`).
- CSV import with **mandatory dry-run preview → validation → duplicate detection → explicit owner confirmation** and optional opening balances (Q-02); formula-escaped CSV export.

## Phase 3: Append-Only Fee Ledger, Reversals & Renewal (Workflow 3)
- Fee obligations, `payment_records` append-only ledger (`manual_payment`, `opening_balance`, `reversal`), audited reversals, idempotency, concurrency safety.
- Atomic early renewal creating `scheduled` future membership (without invalidating current period), independent `renewal_idempotency_key`, deferred-fee exception flag (Q-03 / FR-15 proposed change), cancellation of obsolete reminders.

## Phase 4: Fenced Native Automation & Reminders
- PostgreSQL worker with `lease_token` + `fence_token`, retries, restart recovery, IST scheduler.
- Workflow 1 (Expiry Monitoring), Workflow 2 (latest-missed-milestone catch-up per Q-04, manual `wa.me` deep links, honest statuses, outcomes).

## Phase 5: Dashboard, Honest Reports & V1 Hardening
- Live owner dashboard (excluding opening balances from collections).
- Workflow 4 (`scheduled_snapshot` vs. `delayed_catchup` vs. `reconstructed`), monthly collections, renewal reports, CSV export, retained history.
- Playwright mobile E2E (`360px`), security checklist, encrypted `pg_dump` restore drill.

## Final Pre-Deployment Release Gate (Q-06)
- Verify chosen host (free-tier or owner-approved paid host), TLS, encrypted backups, restore test, legal/privacy retention review, and independent security sign-off before onboarding paying gyms.
