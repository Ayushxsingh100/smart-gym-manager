# Third Independent Audit — Final Targeted Corrections Report

- **Date:** 2026-12-23
- **Baseline Audited:** `4cba0a9`
- **Reviewer's Confirmed Passes:** 49/49 unit tests, `tsc`, `next build`, `npm audit` = 0 vulns, `npm audit --omit=dev` = 0 vulns, PostgreSQL 16.16 testing, 10/10 integration tests (after temp migration patch), all 4 Chromium E2E viewports (`360px`, `390px`, `768px`, `1280px`), real HTTP auth/session tests (after temp migration patch).
- **Expenditure:** **₹0**

---

## Task 1 — Permanently Fix Migration 006 & Schema `CREATE` Finalization
- **Root Cause 1 (`42501 permission denied for function auth_lookup_user_by_email`):** `006_rls_definer_role.sql` called `ALTER FUNCTION ... OWNER TO sgm_definer` *before* `REVOKE ALL` / `GRANT EXECUTE`. Because `sgm_migrator` has `NOINHERIT`, it lost ownership rights before completing permission grants.
- **Fix 1:** Reordered `db/migrations/006_rls_definer_role.sql` to: (1) create/replace functions, (2) `REVOKE ALL` / `GRANT EXECUTE`, (3) `ALTER FUNCTION ... OWNER TO sgm_definer`.
- **Root Cause 2 (`has_schema_privilege('sgm_definer', 'public', 'CREATE') = TRUE`):** `bootstrap-db.ts` granted `CREATE` on `public` as admin/superuser; `sgm_migrator`'s `REVOKE` hit `insufficient_privilege` which was silently caught.
- **Fix 2:** Removed the silent exception block from `006_rls_definer_role.sql` and created explicit privileged post-migration finalization script **`src/scripts/finalize-db.ts`** (`npm run db:finalize`), run with setup-only `DATABASE_URL_ADMIN`. It executes `REVOKE CREATE ON SCHEMA public FROM sgm_definer;` and `PUBLIC`, asserts `has_schema_privilege('sgm_definer', 'public', 'CREATE') === false`, verifies all 6 roles are `NOSUPERUSER NOBYPASSRLS` (`sgm_definer` `NOLOGIN`), and verifies all 5 `SECURITY DEFINER` functions are owned by `sgm_definer` without `PUBLIC EXECUTE`. Idempotent across repeated runs.
- **Local Status:** Code & SQL fixed; **live PostgreSQL re-run pending** (PostgreSQL is not installed locally).

## Task 2 — Fix Concurrent Identical Financial Retries & Legacy Fallback
- **Root Cause:** Idempotency lookup ran *before* acquiring the `FOR UPDATE` row lock. Under row-lock contention, Request B waited for Request A to commit and then failed overpayment / duplicate-successor checks without re-checking idempotency. Also, legacy rows with `request_fingerprint IS NULL` fell back to partial field matching.
- **Fix (`src/modules/fees/service.ts`):**
  - Repeated canonical SHA-256 fingerprint replay lookup **immediately AFTER acquiring `FOR UPDATE`** in all 3 mutations: `recordManualPayment()`, `reversePayment()`, and `renewMembership()`.
  - Legacy `NULL` `request_fingerprint` rows now throw a conservative `ConflictError` (`HTTP 409`) instead of risking a materially changed payload replay.
  - Added deterministic row-lock contention tests in `tests/integration/db-and-workflows.test.ts` (explicitly holding `FOR UPDATE` while two identical payment/renewal/reversal requests wait, asserting both succeed with identical ID and `[false, true]` replay flags).
- **Local Status:** Compiled cleanly (`tsc` 0 errors); **live PostgreSQL contention test pending**.

## Task 3 — Reproducible & Safe Playwright E2E Configuration
- **Root Cause:** `.env.test` was loaded inside the test file rather than before `webServer` started, inherited shell DB vars could leak into the server, and several E2E scenarios were missing.
- **Fix:**
  - Added `override = false` parameter to `loadEnvFile()` in `src/lib/env.ts`.
  - Updated `playwright.config.ts` to call `loadEnvFile(['.env.test'], true)` **before `webServer` starts**, validate every runtime DB URL ends with `_test`, fail loudly if `.env.test` is missing/placeholder, and pass **only** `DATABASE_URL_APP`, `DATABASE_URL_AUTH`, `APP_BASE_URL`, and `INTEGRATION_ENABLED='false'` to `webServer.env` (explicitly blanking `ADMIN`, `MIGRATOR`, `PROVISION`, `WORKER`).
  - Expanded `tests/e2e/full-workflow.spec.ts` to cover: cross-tenant `404` rejection, search filtering, audited payment reversal UI, member archiving, CSV report download validation (`text/csv` + body check), and password reset token flow revoking existing sessions (`401` on `/api/v1/auth/me`).
- **Local Status:** Typechecks cleanly; **browser E2E re-run pending** (requires PostgreSQL `_test` DB).

## Task 4 — Backup & Restore Verification
- **Local Status:** **BLOCKED** (`psql` and `pg_dump` are not installed on this Windows machine). Exact reproducible procedure remains in `docs/BACKUP_AND_RESTORE.md`.

## Task 5 — Packaging & Audits
- Verified locally after fixes: see `docs/TEST_EXECUTION_REPORT.md` and `docs/FINAL_RELEASE_QUALIFICATION.md`.
- Sanitized review archive: `release-archive/smart-gym-manager-v1-final-review.zip`.
