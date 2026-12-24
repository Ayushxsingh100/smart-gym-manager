# GymNiti V1 — Final Cloud Release Blocker Remediation Report

- **Workspace:** `E:\Gym Owner Project`
- **Baseline Commit:** `fb3f15f845429a33958047525eabbd8f2eca271c` (`fb3f15f`)
- **Branch:** `main` (not pushed to GitHub; awaiting independent reviewer approval)
- **Budget Policy:** Strictly **₹0** — zero paid services, APIs, trials, or dependencies added
- **Scope:** Targeted remediation only — no UI redesign, no feature expansion, migrations `001`–`008` preserved untouched

---

## 1. Summary of Defects Remediated

| # | Blocker / Area | Root Cause | Permanent Fix | Files Touched |
|---|---|---|---|---|
| 1 | **Serverless worker single-connection pool exhaustion** (`DB_POOL_MAX_WORKER=1`: `elapsed 16106ms`, job `succeeded`, log stuck `running`, falsely reported `failed: 1`) | `executeClaimedJob()` retained a checked-out connection while issuing nested `pool.query()` calls and wrote `job_execution_logs` separately outside the job transaction | Rewrote `executeClaimedJob()` to execute on **one single checked-out client** with zero nested `pool.query()` calls. Completion updates `background_jobs` and `job_execution_logs` atomically inside the same `BEGIN ... COMMIT` transaction. Added `committed = true` guard so post-commit errors never report a committed job as failed. Rollback + failure/retry/`lease_lost` logging runs on that same client via `INSERT ... ON CONFLICT (id) DO UPDATE`. | `src/automation/worker.ts`, `src/automation/runner.ts` |
| 2 | **Unbounded / unforwarded automation deadlines** (1500ms budget with 500ms reserve hung `3006ms` under lock contention) | `DEFAULT_DEPS` in `runner.ts` did not forward `budget` to `enqueueMissingDailyJobs` and `claimNextJob`; fixed per-statement timeouts did not guarantee a whole-transaction deadline | Added `DeadlineExceededError`, `JobExecutionOutcome` (`'succeeded' \| 'failed' \| 'lease_lost'`), and `applyTxBudget()` (recalculates transaction-local `statement_timeout` and `lock_timeout`). Forwarded `budget` through `DEFAULT_DEPS` to `enqueue`, `claim`, and `execute`. Updated `enqueueMissingDailyJobs`, `claimNextJob`, and `runExpiryMonitoringTx` membership loop to recalculate remaining time continuously and abort cleanly before starting extra work when insufficient budget remains. Zero uncancelled `Promise.race` calls. | `src/automation/worker.ts`, `src/automation/runner.ts` |
| 3 | **Driver-level `pg.Client` TLS overrides** (`?ssl=false`, `?ssl=0`, `?ssl=true`, `?sslmode=require&ssl=false`, `?uselibpqcompat=true`, duplicate/encoded params like `%73sl=false`) | Passing `connectionString` to `pg.Pool` / `pg.Client` lets `pg-connection-string` silently overwrite explicit `ssl` config | Added `parsePostgresDsn()` in `src/lib/db.ts` and **omitted `connectionString`** from the returned `PoolConfig` so `pg` cannot re-parse query params to override TLS. Rejects insecure TLS parameters (`ssl=false`, `ssl=0`, `sslmode=disable`, `sslmode=no-verify`, `uselibpqcompat=true`, duplicate conflicting keys, and URL-encoded variants like `%73sl=false`) in cloud/remote production environments while preserving Neon `options`, `application_name`, and custom `DATABASE_SSL_CA`. Added `'admin'` role support and switched `bootstrap-db.ts` and `finalize-db.ts` off raw `{ connectionString }` onto `buildPoolConfig('admin', adminUrl)`. | `src/lib/db.ts`, `src/scripts/bootstrap-db.ts`, `src/scripts/finalize-db.ts` |
| 4 | **Backup & restore portability and checksum verification** (`set: pipefail: invalid option name` from CRLF; broken relative checksum paths; missing target emptiness guard) | Shell scripts had CRLF line endings; `backup-db.sh` wrote `./backups/demo.dump` while `restore-db.sh` changed directories before verifying | Added `.gitattributes` enforcing LF for `*.sh`, `Dockerfile*`, `deploy/oci/Caddyfile`, SQL/TS/MD/TOML/YML/JSON and CRLF for `*.ps1`. Normalized `scripts/backup-db.sh`, `scripts/restore-db.sh`, `Dockerfile.web`, and `Dockerfile.worker` to LF (verified `hasCR=False`) and enforced `+x` git mode on `scripts/*.sh`. Updated `backup-db.sh` to use `umask 077`, fail safely if encryption requested without `age`, and record portable filename-only SHA-256 digests (`<hash>  <basename>`). Updated `restore-db.sh` and `restore-db.ps1` to enforce `umask 077` (`0600` temp plaintext removed on exit), require mandatory `.sha256` verification against the exact selected archive (handling spaces, relative, absolute, and relocated paths), verify `DATABASE_URL_ADMIN` DB name matches target, verify `SELECT current_database()`, and refuse non-empty target databases (`0` tables in `public`) unless `ALLOW_NONEMPTY_RESTORE=YES` and non-disposable DBs unless `ALLOW_PRODUCTION_RESTORE=YES`. | `.gitattributes`, `scripts/backup-db.sh`, `scripts/restore-db.sh`, `scripts/restore-db.ps1` |
| 5 | **Narrow financial, dashboard & OCI cutover consistency** | Opening-balance reversals were omitted from `openingBalancesPaise`; UI status filters altered summary totals in `listFeesWithMeta`; `default_transaction_read_only = on` alone is not an absolute write barrier on cutover | Updated `listFeesWithMeta`, `getLiveDashboard`, and `getMonthlyCollectionReport` so reversals of `opening_balance` entries reduce `openingBalancesPaise`. Split `listFeesWithMeta` into filtered `countRes` (pagination) and account-wide `aggRes` (`WHERE fo.gym_id = $1`) so switching Pending/Paid filters never zeroes account-wide Pending. Added `pureActiveMembers` (`effective_status = 'active'`) to `getLiveDashboard` and used `data.pureActiveMembers ?? ...` on `/dashboard`. Upgraded `docs/ORACLE_CLOUD_MIGRATION_RUNBOOK.md` to a 3-layer writer quiesce (disable Netlify app & schedules, `REVOKE INSERT, UPDATE, DELETE` from runtime roles, `default_transaction_read_only = on`, and `pg_terminate_backend`) plus mandatory delta reconciliation before rollback if OCI already accepted writes. | `src/modules/fees/service.ts`, `src/modules/reports/service.ts`, `src/app/dashboard/page.tsx`, `docs/ORACLE_CLOUD_MIGRATION_RUNBOOK.md` |

---

## 2. Verification Results (Exact & Honest)

### Executed Locally & Passed

| Check | Command | Result |
|---|---|---|
| Full dependency audit | `npm audit --json` | **PASS** — `info: 0, low: 0, moderate: 0, high: 0, critical: 0, total: 0` |
| Production dependency audit | `npm audit --omit=dev --json` | **PASS** — `info: 0, low: 0, moderate: 0, high: 0, critical: 0, total: 0` |
| TypeScript typecheck | `npm run typecheck` | **PASS** (exit 0) |
| Unit tests | `npm run test:unit` | **PASS** — **17/17 files, 75/75 tests** (`19.41s`) |
| Standalone / Docker build | `npm run build` | **PASS** — 33/33 routes generated (`Next.js 16.5.3 Turbopack`) |
| Netlify-mode build | `NETLIFY=true npm run build` | **PASS** — 33/33 routes generated (`Next.js 16.5.3 Turbopack`) |
| LF line endings check | Byte scan (`0x0D`) | **PASS** — `backup-db.sh: hasCR=False`, `restore-db.sh: hasCR=False`, `Dockerfile.web: hasCR=False`, `Dockerfile.worker: hasCR=False` |
| Shell syntax check | `bash -n` (in `restore-guard.test.ts`) | **PASS** |
| Restore script guards | `restore-guard.test.ts` (`restore-db.ps1` & `restore-db.sh` with spaces, target mismatch, missing/bad `.sha256`, `backup-db.ps1` encryption fail-safe) | **PASS** (7/7 tests in file) |

*Note on test fixes made during verification:* Typed mock return values as `'succeeded' as const` in `tests/unit/automation-runner.test.ts` and raised the PowerShell subprocess test timeout to `30_000ms` in `tests/unit/restore-guard.test.ts`. No assertions were weakened.

### Regression Tests Added (Unit + Integration)

- **Unit (`tests/unit/db-config.test.ts`, 6 tests):** Verifies `connectionString === undefined` on built configs; checks `pg.Client` `connectionParameters.ssl` for `ssl=true`, `sslmode=*`, `uselibpqcompat=true`; rejects `ssl=false`, `ssl=0`, `sslmode=require&ssl=false`, duplicate keys, `%73sl=false`, `%73slmode=disable`, and `sslmode=disable`; verifies `options`, `application_name`, and custom CA preservation.
- **Unit (`tests/unit/automation-runner.test.ts`, 5 tests):** Verifies live `budget` forwarding to `enqueue`, `claim`, and `execute`; verifies `DeadlineExceededError` stops cleanly with `time_budget`; verifies `failed` / `lease_lost` outcome accounting; verifies cleanup reserve and shutdown stop.
- **Unit (`tests/unit/restore-guard.test.ts`, 7 tests):** Verifies LF line endings, `bash -n`, URL DB parsing, target mismatch rejection, missing/bad `.sha256` rejection (including paths with spaces), `restore-db.sh` under Git Bash, and `backup-db.ps1` encryption fail-safe when `age` is absent.
- **Integration (`tests/integration/db-and-workflows.test.ts`):** Added real PostgreSQL regressions for `DB_POOL_MAX_WORKER=1`, lock-contention deadline cancellation (`< 2200ms` on `1500ms` budget), filtered `paid` fee query preserving account-wide totals, and `opening_balance` reversal reducing `openingBalancesPaise`.

### Blocked Locally (Honest Status — NOT Claimed as Passed)

The following required binaries are **not installed** on this Windows development machine (`Get-Command` returned `False`):
- `psql`: **not installed**
- `pg_dump`: **not installed**
- `pg_restore`: **not installed**
- `docker`: **not installed**
- `age`: **not installed**

Consequently, the following checks **must be executed by the independent reviewer or owner** in an environment with PostgreSQL 16, `age`, and Docker:
1. `npm run test:integration` — specifically the newly added live PostgreSQL 16 assertions for:
   - `DB_POOL_MAX_WORKER=1` execution lifecycle (job `succeeded`, execution log `succeeded`, `failed: 0`),
   - lock contention deadline cancellation (`< 2200ms` on `1500ms` budget + clean rollback + recovery),
   - `listFeesWithMeta` filtered-`paid` preserving account-wide pending/received totals,
   - `opening_balance` reversal reducing `openingBalancesPaise`.
2. Full end-to-end encrypted `backup-db.sh` / `restore-db.sh` (and `.ps1`) drill with `pg_dump`, `pg_restore`, `age`, and `npm run db:verify` on Linux/Docker (including moved/relocated archives and spaces in paths, plus verifying empty-target refusal).
3. `docker build` / `docker compose up` smoke test on Linux/OCI.
4. Re-running Playwright E2E (`npm run test:e2e`) against the remediated commit on live PostgreSQL 16.

*(Prior reviewer verification on baseline `fb3f15f` passed fresh PG 16.16 bootstrap, migrations `001`–`008`, `db:verify`, 13/13 integration tests, 520-member scale regression, and 5 Chromium E2E workflows at 320/360/390/768/1280px; those must be re-run on the new commit to qualify release.)*

---

## 3. Deliverables Produced

- Commit on local branch `main` (not pushed to GitHub)
- `docs/CLOUD_RELEASE_BLOCKER_REPORT.md` (this file)
- Updated `docs/OWNER_FINAL_CHECKLIST.md`
- Sanitized release-candidate archive: `release-archive/GymNiti_Approved_Release_Candidate.zip` (generated via `git archive HEAD`, excluding `.env*` secrets, `node_modules`, `.next`, `.git`, dumps, and prior archives)
