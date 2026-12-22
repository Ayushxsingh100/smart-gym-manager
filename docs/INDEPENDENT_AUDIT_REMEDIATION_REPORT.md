# Independent Audit Remediation Report — Smart Gym Manager V1.0

- **Date:** 2026-12-22
- **Baseline Audited by Independent Reviewer:** `7a350d8`
- **Reviewer's Confirmed Passes:** `tsc`, `next build`, unit tests `43/43`, PostgreSQL 16.16 startup, migrations `001`–`004`, existing integration tests `7/7`, provisioning, initial password setup, token reuse rejection, valid login, session access, logout, CSRF cross-origin rejection.
- **Expenditure:** **₹0**

---

## Fix-by-Fix Remediation Summary

### Fix 1 — Critical Automation Permission Bug (`sgm_worker` INSERT on `follow_up_tasks`)
- **Original Problem:** `expiry_monitoring` failed with `permission denied for table follow_up_tasks`, leaving job in `retry_scheduled` with 0 follow-up tasks created.
- **Root Cause:** `db/migrations/002_roles_and_rls.sql` granted `SELECT, UPDATE` on `follow_up_tasks` to `sgm_worker`, omitting `INSERT`.
- **Source Changes:** Added forward-only migration `db/migrations/005_worker_followup_insert_grant.sql` executing `GRANT INSERT ON follow_up_tasks TO sgm_worker;` (preserving `FORCE ROW LEVEL SECURITY`; zero superuser/BYPASSRLS granted).
- **Regression Test:** Updated `tests/integration/db-and-workflows.test.ts` with real memberships at `D-7`, `D-2`, `D0`, `D+3`, and `D+5`. Asserts job `status === 'succeeded'` and `last_error === null`, exact milestone & channel (`phone_call` on `D+5`), zero duplicates on replay, and chained `daily_business_summary` job also reaches `status === 'succeeded'`.
- **Executed Status:** Migration written; live Postgres execution **BLOCKED in this environment** (PostgreSQL 16 is not installed on this machine; ready for reviewer re-run against PostgreSQL 16.16).

### Fix 2 — Failed Login SQL Type Error (`blocked_until` `text` vs `timestamptz`)
- **Original Problem:** Invalid password returned HTTP `500` (`column "blocked_until" is of type timestamp with time zone but expression is of type text`).
- **Root Cause:** Untyped parameters (`$2`, `$3`, `$4`, `$5`) and untyped `NULL` in `CASE ... THEN $5 ELSE NULL END` inside `recordFailedLoginAttempt()`.
- **Source Changes:** Explicitly cast all parameters in `src/modules/auth/rate-limit.ts` (`$1::text`, `$2::timestamptz`, `$3::timestamptz`, `$4::integer`, `$5::timestamptz`, `$5`/`NULL::timestamptz`).
- **Regression Test:** Added DB-backed rate-limit test in `tests/integration/db-and-workflows.test.ts` triggering 10 consecutive failures (crossing the `blocked_until` threshold), asserting rate-limit activation (`allowed === false`, `retryAfterSec > 0`) and clean recovery.
- **Executed Status:** Compiled cleanly (`tsc` 0 errors); live DB execution **BLOCKED locally** (awaiting reviewer re-run).

### Fix 3 — Database Bootstrap & Role Separation
- **Original Problem:** `.env.example` referenced `sgm_migrator`, but setup docs lacked a reproducible bootstrap script creating it cleanly separate from runtime roles.
- **Root Cause:** No automated bootstrap script separating setup-only `DATABASE_URL_ADMIN` from runtime credentials.
- **Source Changes:** Added `src/scripts/bootstrap-db.ts` (`npm run db:bootstrap`) using safe `format('%I ... %L')` password assignment (zero logging of passwords), creating `sgm_migrator`, `sgm_app`, `sgm_auth`, `sgm_worker`, and `sgm_provision`, ensuring `btree_gist`. Documented in `docs/DATABASE_BOOTSTRAP.md`, including explicit PostgreSQL `FORCE RLS` + `SECURITY DEFINER` owner notes.
- **Remaining Blocker:** None for code; owner runs against dev/test DBs.

### Fix 4 — Environment Variable Loading & Test DB Safety
- **Original Problem:** Standalone scripts (`db:migrate`, `env:check`, `cli:provision`, `demo:seed`, `worker-main`, `test:integration`) did not automatically load `.env`, and tests lacked a hard guard against modifying real databases.
- **Root Cause:** Node.js scripts do not auto-load `.env` like `next dev`.
- **Source Changes:** Added zero-dependency `src/lib/env.ts` (`loadEnvFile()` supporting `SGM_ENV_FILE`, never overwriting existing env vars, plus `assertSafeTestDatabaseUrl()` requiring DB name ending with `_test` unless `ALLOW_TEST_DB=true`). Wired into all 5 scripts, `worker-main.ts`, and `tests/integration/db-and-workflows.test.ts` (explicitly loading `.env.test`). Added `.env.test.example` and `tests/unit/env.test.ts`.
- **Executed Status:** `tests/unit/env.test.ts` **PASS** (rejects non-`_test` DBs).

### Fix 5 — Financial Request Idempotency (Backend & Frontend)
- **Original Problem:** Frontend generated `Date.now()` keys on each click, and backend returned cached replay without checking if reused key payload matched the original request.
- **Root Cause:** Ephemeral timestamp keys + replay checks lacking payload verification.
- **Source Changes:**
  - `src/modules/fees/service.ts`: `recordManualPayment()`, `reversePayment()`, and `renewMembership()` verify reused idempotency keys match original request parameters; mismatches throw `ConflictError` (HTTP `409`).
  - `src/app/api/v1/fees/[feeId]/payments/route.ts`: maps `ConflictError` to HTTP `409`.
  - `src/app/fees/page.tsx` & `src/app/members/[memberId]/page.tsx`: replaced `Date.now()` with stable operation-scoped `crypto.randomUUID()` keys in React refs persisted across retries (cleared only on success) plus `disabled`/`busy` double-click guards.
- **Regression Test:** Added mismatched idempotency-key rejection tests for payments, reversals, and renewals in `tests/integration/db-and-workflows.test.ts`.

### Fix 6 — Reporting & Worker Archived-Member Consistency
- **Original Problem:** `getLiveDashboard()` and `runDailySummaryTx()` excluded archived members from `totalMembers` but NOT from `activeMembers`/`scheduledMembers`/`expiringMembers`/`expiredMembers`/`pendingFollowUps`, and delayed/reconstructed runs could overwrite a genuine `scheduled_snapshot`.
- **Root Cause:** Missing `JOIN members ... AND m.is_archived = FALSE` and missing `WHERE` guard on `daily_business_summaries` upsert.
- **Source Changes:** Added `JOIN members m ... AND m.is_archived = FALSE` in both `src/modules/reports/service.ts` and `src/automation/worker.ts`, and added `WHERE daily_business_summaries.capture_mode <> 'scheduled_snapshot' OR EXCLUDED.capture_mode = 'scheduled_snapshot'` to preserve genuine historical snapshots.
- **Regression Test:** Added archived-member dashboard consistency test in `tests/integration/db-and-workflows.test.ts`.

### Fix 7 — Dependency Security Audit
- **Current `npm audit --omit=dev`:** `2` (`1` moderate `next@15.5.31`, `1` high transitive `postcss` via `next`; `0` critical, `0` direct high).
- **Current `npm audit` (all):** `5` (`2` moderate [`next`, `@vitest/mocker`], `1` high [`postcss`], `2` critical dev-only [`vitest@3.2.7`, `tinypool`]).
- **Decision:** All 5 fixes require **semver major** upgrades (`next@16.5.3`, `vitest@5.1.2`). Upgrading `next` 15→16 or `vitest` 3→5 without live PostgreSQL integration verification in this environment risks introducing silent breaking changes. Per instruction, **no blind `npm audit fix --force` was executed**. Residual risk documented: `postcss` is unreachable from untrusted user input; `vitest`/`tinypool`/`@vitest/mocker` are dev-only and excluded from production runtime.

### Fix 8 — Real Playwright Browser E2E Test Suite
- **Source Changes:** Installed `@playwright/test` (Apache-2.0, ₹0, zero new advisories), created `playwright.config.ts` (`mobile-360` + `desktop-1280` viewports) and `tests/e2e/full-workflow.spec.ts` covering setup password → login → gym config → plan creation → member registration → partial payment → remaining payment (`paid`) → early renewal (`Upcoming Scheduled Membership`) → follow-ups → reports & CSV export link → logout & protected route redirect → zero horizontal overflow. Added `"test:e2e": "playwright test"` script.
- **Executed Status:** Typechecks cleanly (`tsc` 0 errors); browser execution **BLOCKED locally** (requires running PostgreSQL test DB + `npx playwright install chromium`).

### Fix 9 — Revised Owner Final Checklist
- Updated `docs/OWNER_FINAL_CHECKLIST.md`: removed paid hosting as an approved solution, retained strictly ₹0 policy, stated explicitly **no external API keys required**, and separated Required Local Setup / Required Verification / Optional Zero-Cost Hosting Qualification / Commercial Release Approval.
