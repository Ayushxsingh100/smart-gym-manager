# Second Independent Audit Remediation Report — Smart Gym Manager V1

- **Date:** 2026-12-23
- **Baseline Audited:** `db9b5d0` (by independent reviewer on PostgreSQL 16.16)
- **Expenditure:** **₹0**

---

## Defect-by-Defect Resolution

### A & B — Fresh-Install Auth & Worker Gym Discovery Fail Under `FORCE RLS` (`sgm_migrator` `NOBYPASSRLS`)
- **Root Cause:** `bootstrap-db.ts` creates `sgm_migrator` with `NOBYPASSRLS`. Because `002` enables `FORCE ROW LEVEL SECURITY`, the 5 `SECURITY DEFINER` lookup/cleanup functions owned by `sgm_migrator` returned 0 rows.
- **Permanent Least-Privilege Fix:**
  - Added forward-only migration `db/migrations/006_rls_definer_role.sql` transferring ownership of all 5 narrow `SECURITY DEFINER` functions to a dedicated **`NOLOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT`** role **`sgm_definer`**.
  - Column-level `SELECT` grants ONLY (`id, timezone` on `gyms`; minimal auth columns on `users`, `sessions`, `password_action_tokens`; `DELETE` on `sessions` with RLS enforcing `expires_at < pg_catalog.now()`).
  - Hardened `SET search_path = pg_catalog, public` and schema-qualified every table reference.
  - Zero `BYPASSRLS` anywhere — **all 6 roles** (`sgm_definer`, `sgm_migrator`, `sgm_app`, `sgm_auth`, `sgm_worker`, `sgm_provision`) are `NOSUPERUSER NOBYPASSRLS`.
  - Updated `src/scripts/bootstrap-db.ts` to create `sgm_definer` and grant non-inherited ownership-transfer membership strictly to `sgm_migrator` (`WITH INHERIT FALSE, SET TRUE` on PG 16+).
  - Supports **both** fresh installs and upgrades of databases already migrated through `005`.
- **Regression Test:** Added test verifying all 5 roles remain `NOSUPERUSER NOBYPASSRLS`, testing all 5 functions (`auth_lookup_user_by_email`, `auth_lookup_action_token`, `auth_lookup_session`, `worker_list_gyms_for_scheduling`, `worker_cleanup_expired_sessions` leaving active sessions intact) in `tests/integration/db-and-workflows.test.ts`.
- **Local Status:** Code & SQL ready; **live PostgreSQL re-run pending** (PostgreSQL is not installed on this machine).

### C — Automation Replay Integration Test Failure
- **Root Cause:** Unfiltered `claimNextJob()` claimed the previously queued `daily_business_summary` job instead of the newly inserted `expiry_monitoring` replay job.
- **Fix:** Added optional deterministic filter `{ id?, gymId?, jobType? }` to `claimNextJob()` in `src/automation/worker.ts`. Updated `tests/integration/db-and-workflows.test.ts` to deterministically claim the exact job ID/type, verify expiry replay creates zero duplicates, verify chained `daily_business_summary` succeeds, verify genuine `scheduled_snapshot` cannot be overwritten by a delayed run, and test scheduler hours (`< 08:00 IST` enqueues 0; `08:00 IST` enqueues; repeat tick enqueues 0).
- **Local Status:** Typechecks cleanly; **live PostgreSQL re-run pending**.

### D — Renewal Idempotency Accepted Changed Payment Payload
- **Root Cause:** Replay check compared only `previous_membership_id` and `plan_id`.
- **Fix:**
  - Added forward-only migration `db/migrations/007_idempotency_fingerprints.sql` (`request_fingerprint TEXT` on `memberships` and `payment_records`).
  - Added canonical SHA-256 fingerprinting helper `src/lib/idempotency.ts` normalizing equivalent rupee strings (`"1000"` == `"1000.00"`), trimming text, normalizing booleans, and covering **all material fields** across payments, reversals, and renewals.
  - Updated `src/modules/fees/service.ts` to persist & verify `request_fingerprint`, catch concurrent identical-key `23505` races cleanly (`ROLLBACK` + lookup + replay), return full original committed payload on replay, and throw `ConflictError` (`HTTP 409`) on any material mismatch.
  - Updated `src/app/api/v1/payments/[paymentId]/reverse/route.ts` to return `200` on replay / `201` on create.
  - Updated `src/app/members/[memberId]/page.tsx` so the renewal idempotency key scope includes all material fields.
- **Tests:** Added `tests/unit/idempotency.test.ts` (4/4 **PASS**) + live DB integration tests for concurrent identical retries and every material field mismatch.

### E — Dependency Security Advisories (**RESOLVED: 0 Vulnerabilities**)
- **Before (`db9b5d0`):** `npm audit`: 5 (`2` mod, `1` high, `2` crit); `npm audit --omit=dev`: 2 (`1` mod, `1` high).
- **Action:** Upgraded `next` → **`16.5.3`** and `vitest` → **`5.1.2`** (zero blind `--force`).
- **After:**
  - **`npm audit`:** **`found 0 vulnerabilities`**
  - **`npm audit --omit=dev`:** **`found 0 vulnerabilities`**
  - **Transitive lockfile entries:** reduced from 221 → **207** (0 GPL/AGPL/SSPL/BUSL/UNKNOWN; 14 optional `@img/sharp-*` `LGPL-3.0-or-later` unchanged & documented).
  - **`tsc --noEmit`:** PASS (0 errors). **`vitest run tests/unit`:** **12 / 12 files, 49 / 49 tests PASS**. **`next build` (Turbopack):** PASS (33/33 pages/routes built).

### F — Browser E2E Verification Suite
- Upgraded `playwright.config.ts` (`mobile-360`, `mobile-390`, `tablet-768`, `desktop-1280` + `webServer` on port `3100`) and `tests/e2e/full-workflow.spec.ts` to provision a **unique synthetic gym, owner, and single-use setup token per browser project** against `.env.test` (refuses non-`_test` DBs, throws loudly if env vars missing instead of silently skipping green), checks horizontal overflow on every page, and covers setup/invalid+valid login/gym setup/plan create+edit/member register/CSV preview+commit/partial+full payment/early renewal+deferred exception/follow-ups/reports+CSV link/logout+protected route redirect.
- **Local Status:** Typechecks cleanly; **browser execution pending** (requires PostgreSQL `_test` DB).

### G — Backup & Restore Procedure
- Corrected `docs/BACKUP_AND_RESTORE.md` so `pg_dump` uses an **operator-only privileged connection** (`DATABASE_URL_ADMIN` or dedicated backup role with `BYPASSRLS` + `pg_read_all_data`) instead of `sgm_migrator` (`NOBYPASSRLS`), because `FORCE ROW LEVEL SECURITY` blocks `sgm_migrator` from reading tenant rows.
- **Local Status:** Procedure corrected; **live dump/restore drill pending** (PostgreSQL CLI not installed locally).
