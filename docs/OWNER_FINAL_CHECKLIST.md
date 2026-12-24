# GymNiti V1 — Consolidated Owner Final Checklist (Strictly ₹0)

> **External API Keys Required:** **NONE.**  
> **Hosting Policy:** Paid hosting is NOT part of the approved ₹0 plan.

## Required Local Setup & Verification (₹0)
1. **Install PostgreSQL 16** (Admin PowerShell): `winget install --id PostgreSQL.PostgreSQL.16 --source winget`
2. **Create isolated DBs:** `smart_gym_manager` and `smart_gym_manager_test` (and a disposable `smart_gym_manager_restore_test` for the restore drill).
3. **Configure `.env` & `.env.test`** from `.env.example` / `.env.test.example` (keep `INTEGRATION_ENABLED=false`). Do **not** append `ssl=false`, `ssl=0`, `sslmode=disable`, or `uselibpqcompat=true` to cloud/production DSNs — GymNiti parses DSNs explicitly and fails closed if insecure TLS parameters appear.
4. **Run bootstrap → migrate (`001`–`008`) → finalize → verify** on both dev & test DBs (`docs/DATABASE_BOOTSTRAP.md`):
   ```powershell
   npm run db:bootstrap
   npm run db:migrate
   npm run db:finalize
   npm run db:verify
   ```
5. **Run verification:**
   ```powershell
   npm run env:check
   npm run test:unit
   npm run test:integration
   npx playwright install chromium
   npm run test:e2e
   ```
   *(Note: `npm run test:e2e` loads `.env.test` before starting Next.js and supplies `DATABASE_URL_APP`, `DATABASE_URL_AUTH`, and `DATABASE_URL_PROVISION` strictly server-side while blanking `ADMIN`, `MIGRATOR`, and `WORKER`. Integration tests now include `DB_POOL_MAX_WORKER=1`, lock-contention deadline cancellation, filtered-fee account-wide totals, and `opening_balance` reversal regressions.)*
6. **Run full-fidelity encrypted backup & restore drill** (do **not** use `--no-owner --no-privileges`; see `docs/BACKUP_AND_RESTORE.md`):
   - Set `BACKUP_REQUIRE_ENCRYPTION=true` and `BACKUP_AGE_RECIPIENT=<age-public-key>` (scripts fail safely if `age` is unavailable).
   - Confirm `.sha256` sidecar uses filename-only format (`<sha256>  <basename>`) and verify restore rejects missing/corrupted `.sha256`, mismatched `DATABASE_URL_ADMIN` vs target database, non-empty target DBs (unless `ALLOW_NONEMPTY_RESTORE=YES`), and non-disposable DB names (unless `ALLOW_PRODUCTION_RESTORE=YES`).
   - Run `npm run db:verify` against the restored database.
   - Test Linux shell scripts (`scripts/backup-db.sh`, `scripts/restore-db.sh`) inside Docker/Linux CI to confirm LF line endings, `+x` permissions, and `0600` temp plaintext handling (`umask 077`).
7. **Start locally:** `npm run dev` and (second terminal) `npx tsx src/worker-main.ts`.

## OCI Cutover Safeguard Reminder
- Before running the cutover dump, apply the **3-layer writer quiesce** documented in `docs/ORACLE_CLOUD_MIGRATION_RUNBOOK.md` (disable Netlify app/schedules, `REVOKE INSERT, UPDATE, DELETE` from runtime roles, `default_transaction_read_only = on`, and `pg_terminate_backend`).
- If rolling back **after** OCI has accepted writes, perform delta reconciliation before re-enabling Neon writers.

## Separate Commercial Qualification
- Free commercial hosting remains unresolved (`docs/DEPLOYMENT_FEASIBILITY.md`).
- DPDP Act 2023 privacy/retention review & final owner/reviewer sign-off before live customer launch.
