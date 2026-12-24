# GymNiti — Final Independent Audit Remediation Report

- **Date:** `2026-12-24`
- **Baseline Audited:** `4bbd278` (prior reviewer confirmed fresh PG 16.16, migrations `001`–`008`, `db:verify`, 64 unit tests, 12 integration tests, both builds, and desktop/tablet E2E after selector adjustments).
- **Budget:** **₹0** (zero paid tools, services, gateways, POS, or external AI dependencies).

---

## Summary of All 8 Required Fixes

### 1. Mobile Responsiveness (`320`, `360`, `390`, `768`, `1280px`)
- **Root Cause:** `.grid` used `1fr 1fr` (default `minmax(auto, 1fr)`), allowing narrow mobile cards (`~134px` inner width at `360px`) containing `white-space: nowrap` `Collect ₹1,500` buttons or long member names to stretch past the viewport width. `.seg` also lacked horizontal containment for 4–5 tabs.
- **Fix ([globals.css](../src/app/globals.css)):**
  - Zero global `overflow-x: hidden` hacks.
  - Set `minmax(0, 1fr)` on `.grid`, `.two`, `.cards`, `.rack`, and `min-width: 0; overflow-wrap: anywhere` on cards/names/headings/rows.
  - Enabled `.seg` scrolling containment (`max-width: 100%; overflow-x: auto`) and compact wrappable mobile `.btn.pay`.
  - Clean single-column layout at `<= 420px` for `.grid`, `.money`, and `.people .row` so `320px`, `360px`, and `390px` fit comfortably without clipping or overlapping.
  - Increased mobile `<main>` bottom padding to `124px` so the fixed bottom `.tabs` never obscures content.
- **Verified (Real Chromium `chromium-1259` against `next start`):** **45 / 45 PASS** — `320/320`, `360/360`, `390/390`, `768/768`, and `1280/1280` across `/login`, `/dashboard`, `/members`, `/members/m1`, `/fees`, `/follow-ups`, `/plans`, `/reports`, and `/setup` (using long synthetic names, ₹12,500 pending amounts, 5-tab `Scheduled` segment, and daily summaries).

### 2. End-to-End Tests ([full-workflow.spec.ts](../tests/e2e/full-workflow.spec.ts))
- Replaced ambiguous `getByText('Monthly')` with scoped `.peg` heading selector (`page.locator('.peg').getByRole('heading', { name: 'Monthly' })`).
- Added explicit waits for modal/confirmation sheets (`#plan`, `#add`, `#import`, `#pay`, `#reverse`, `#ok`) to close and refreshed list rows to render before subsequent actions.
- Updated deferred renewal `#rr` entry to use realistic keyboard interaction (`click` → `Control+a` → `Backspace` → `pressSequentially('500')`) and assert `toHaveValue('500')`.
- Kept **all** `assertNoHorizontalOverflow()` checks intact and added `members-after-import` check.
- **Local Status:** **BLOCKED** (requires disposable PostgreSQL `_test` DB).

### 3. Database Restoration Safety ([restore-db.ps1](../scripts/restore-db.ps1), [restore-db.sh](../scripts/restore-db.sh), [restore-guard.ts](../src/lib/restore-guard.ts))
- Parses the **actual** database name from `DATABASE_URL_ADMIN` (handling query strings and URL encoding).
- Refuses restoration if `DATABASE_URL_ADMIN` DB name does **not** match declared target DB (before `db:bootstrap` or `pg_restore`).
- Refuses non-disposable targets unless `ALLOW_PRODUCTION_RESTORE=YES`.
- Verifies `.sha256` checksum and executes `SELECT current_database();` via `psql` before any writes.
- Tested directly by executing `scripts/restore-db.ps1` in [restore-guard.test.ts](../tests/unit/restore-guard.test.ts) (**5 / 5 PASS**).

### 4. Driver-Level TLS Security ([db.ts](../src/lib/db.ts), [db-config.test.ts](../tests/unit/db-config.test.ts))
- **Root Cause:** `pg` (`pg-connection-string`) silently overwrote `config.ssl` when URL contained `?uselibpqcompat=true&sslmode=require` (resulting in `client.connectionParameters.ssl = { rejectUnauthorized: false }`).
- **Fix:** Added `stripSslQueryParams()` removing `sslmode`, `uselibpqcompat`, `sslcert`, `sslkey`, `sslrootcert` before passing the DSN to `pg`, enforced fail-closed `{ rejectUnauthorized: true }`, preserved custom `DATABASE_SSL_CA`, and threw errors if insecure TLS is configured on cloud (`NETLIFY=true`) or remote production hosts.
- **Verified:** Direct `new pg.Client(buildPoolConfig(...)).connectionParameters.ssl` assertions pass for all cases (**6 / 6 PASS**).

### 5. Scheduled Automation Deadlines & Cancellation ([runner.ts](../src/automation/runner.ts), [worker.ts](../src/automation/worker.ts), [netlify/functions/](../netlify/functions/))
- End-to-end `deadlineEpochMs` with explicit `cleanupReserveMs: 4_000` (inside `25_000ms` budget, leaving `5s` headroom before Netlify's `30s` hard termination).
- Sets real PostgreSQL transaction-local `statement_timeout` and `lock_timeout` inside `executeClaimedJob()` so slow/contended queries cancel cleanly and roll back (no uncancelled `Promise.race`).
- Isolates failed jobs and preserves fencing, idempotency, and lease recovery.
- **Verified:** Unit tests cover deadline reservation, slow execution stopping before next claim, failed job isolation, and graceful shutdown (**5 / 5 PASS**).

### 6. Authoritative Server-Side Fee Totals, Pagination & Search ([fees/service.ts](../src/modules/fees/service.ts), [members/service.ts](../src/modules/members/service.ts), APIs & UI)
- `listFeesWithMeta` + `GET /api/v1/fees`: runs exact integer-paise `SUM()`/`COUNT()` aggregates across **ALL** matching records (never capped at 500!), separates actual `netCollectionsPaise` from historical `openingBalancesPaise`, and returns `pagination` (`page`, `pageSize`, `totalCount`, `totalPages`).
- `listMembersWithMeta` + `GET /api/v1/members`: server-side search across **all** members, exact server-side `counts` (`all`, `active`, `expiring`, `expired`, `scheduled`), and pagination.
- Updated `/fees` and `/members` UIs to render authoritative server totals, `Old balance` separation, debounced server search, and `Previous` / `Next` pagination.
- Added **520-record scale regression test** in [db-and-workflows.test.ts](../tests/integration/db-and-workflows.test.ts) (executes on PG 16; blocked locally).

### 7. Membership & Report Regressions ([dashboard/page.tsx](../src/app/dashboard/page.tsx), [members/page.tsx](../src/app/members/page.tsx), [reports/page.tsx](../src/app/reports/page.tsx), [export/route.ts](../src/app/api/v1/reports/export/route.ts))
- Restored **`Scheduled`** filter tab with server count on `/members` and `"X scheduled"` link on `/dashboard`.
- Restored **`Daily summaries`** collapsible section on `/reports` honestly labeling `Daily snapshot` / `Later same day` / `Rebuilt later`.
- Updated `GET /api/v1/reports/export?type=renewals` and the `/reports` Renewals CSV link to pass exact selected `month`/`fromDate`/`toDate`.

### 8. Backup Encryption & OCI Cutover ([backup-db.ps1](../scripts/backup-db.ps1), [backup-db.sh](../scripts/backup-db.sh), [ORACLE_CLOUD_MIGRATION_RUNBOOK.md](ORACLE_CLOUD_MIGRATION_RUNBOOK.md))
- `backup-db.{ps1,sh}` fail safely (non-zero exit, zero plaintext fallback) whenever encryption is requested (`BACKUP_REQUIRE_ENCRYPTION=true` or `BACKUP_AGE_RECIPIENT`) and `age` is missing; checksums cover final `.dump.age`.
- `restore-db.{ps1,sh}` decrypt `.dump.age` into temporary files cleaned up unconditionally in `finally`/`trap`.
- OCI runbook updated to use Docker internal networking (`gymniti_internal`, no exposed host port 5432) and a genuine read-only cutover (`ALTER DATABASE ... SET default_transaction_read_only = on;` + terminate writer sessions) preventing split-brain dual writes.

---

## Exact Verification Results

| Command / Check | Status | Result |
|---|---|---|
| `npm audit` | **PASS** | `found 0 vulnerabilities` |
| `npm audit --omit=dev` | **PASS** | `found 0 vulnerabilities` |
| `npm run typecheck` (`tsc --noEmit`) | **PASS** | `0` errors |
| `npm run test:unit` (`vitest 5.1.2`) | **PASS** | **17 / 17 files, 73 / 73 tests** (8.46s) |
| `npm run build` (Docker `standalone`) | **PASS** | `Next.js 16.5.3 Turbopack` (33 / 33 routes) |
| `NETLIFY=true npm run build` (Netlify) | **PASS** | `Next.js 16.5.3 Turbopack` (33 / 33 routes) |
| Real Chromium viewport overflow audit | **PASS** | **45 / 45 checks** (`320, 360, 390, 768, 1280px` × 9 pages; mocked API payloads) |
| `npm run test:integration` (PostgreSQL 16) | **BLOCKED locally** | PostgreSQL not installed locally (new 520-record scale test added) |
| `npm run test:e2e` (live PG 16, 4 viewports) | **BLOCKED locally** | Requires disposable PostgreSQL `_test` DB |
| `pg_dump` / `pg_restore` / `age` live drill | **BLOCKED locally** | `psql`, `pg_dump`, `pg_restore`, and `age` not installed locally |
| `docker build` (AMD64 & ARM64) | **BLOCKED locally** | `docker` not installed locally |

**Stopped cleanly after producing `release-archive/GymNiti_Release_Qualification.zip`.** No push, deploy, or production changes performed.
