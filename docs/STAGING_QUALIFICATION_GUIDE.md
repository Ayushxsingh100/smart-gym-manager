# GymNiti V1 — Cloud Staging Qualification Guide (`release/gymniti-v1`)

> **Strictly ₹0 | Synthetic Data Only | Zero RLS Weakening**
>
> This guide covers the cloud staging qualification of branch **`release/gymniti-v1`** on **Neon Free** + **Netlify Free** using synthetic test gyms only. Do **not** enter payment details, subscribe to paid plans, upload real customer records, or commit credentials.

---

## 1. Pre-Flight Guarantees (Do Not Relax)

- **RLS & least-privilege roles stay strict:** All 6 roles (`sgm_definer`, `sgm_migrator`, `sgm_app`, `sgm_auth`, `sgm_worker`, `sgm_provision`) must remain `NOSUPERUSER` and `NOBYPASSRLS`. `sgm_definer` must remain `NOLOGIN` with `CREATE` revoked on `public`.
- **No privileged URLs in Netlify:** Never set `DATABASE_URL_ADMIN` or `DATABASE_URL_MIGRATOR` in Netlify.
- **TLS stays fail-closed:** Keep `?sslmode=require` on Neon DSNs. Never add `ssl=false`, `ssl=0`, `sslmode=disable`, or `uselibpqcompat=true`.
- **Synthetic data only:** Use only fake test gyms (e.g., `Staging Synthetic Gym A` / `B`) and test emails (`@example.com` / `@test.local`).
- **SmartDukaan stays disabled:** Keep `INTEGRATION_ENABLED=false`.

---

## 2. Neon Free Setup & Managed-DB Permission Verification

1. Create a **Neon Free** project (**PostgreSQL 16**, closest region e.g. `ap-southeast-1`, no credit card).
2. Save **both** connection strings locally in your password manager (never in Git):
   - **Direct URL** (no `-pooler`): operator commands only (`db:bootstrap`, `db:migrate`, `db:finalize`, `db:verify`, `backup-db`, `restore-db`).
   - **Pooled URL** (with `-pooler`): runtime URLs for Netlify (`app`, `auth`, `provision`, `worker`).
3. Run bootstrap, migrations `001`–`008`, finalize, and verify against the **DIRECT** URL (follow [NEON_SETUP_GUIDE.md](NEON_SETUP_GUIDE.md)):
   ```powershell
   npm run db:bootstrap
   npm run db:migrate
   npm run db:finalize
   npm run db:verify
   ```
   - Confirm `[verify-db] ALL CHECKS PASSED`:
     - All 8 migrations applied (`001`–`008`) and all 16 tables present.
     - `FORCE RLS` enabled on all 13 tenant tables.
     - `v_memberships_effective` has `security_invoker=true`.
     - All 6 roles are `NOSUPERUSER`, `NOBYPASSRLS`; `sgm_definer` is `NOLOGIN` without `public` `CREATE`.
     - `sgm_provision` has `SELECT (gym_id, user_id, revoked_at)` on `sessions` and **denied** `token_hash`.
     - All 5 `SECURITY DEFINER` functions owned by `sgm_definer`, `EXECUTE` revoked from `PUBLIC`.
   - **If Neon `neondb_owner` blocks any step** (e.g., `CREATEROLE` or `ALTER FUNCTION ... OWNER TO sgm_definer`): **stop and report the exact PostgreSQL error code/message** — do **not** bypass RLS or grant `BYPASSRLS` / `SUPERUSER`.

4. Provision two synthetic staging gyms (using the **DIRECT** `sgm_provision` URL via `cli:provision`) and verify cross-gym isolation in the live app.

---

## 3. Netlify Free Setup (Branch: `release/gymniti-v1`)

1. Connect GitHub repository `Ayushxsingh100/smart-gym-manager` to a new **Netlify Free** site (no credit card).
2. Set production/staging branch to **`release/gymniti-v1`**.
3. Build settings auto-load from [netlify.toml](../netlify.toml) (`npm run build`, `.next`, `netlify/functions`, `NODE_VERSION=22`, `NETLIFY=true`, `INTEGRATION_ENABLED=false`).
4. Set server-side env vars (never `NEXT_PUBLIC_`, using Neon **POOLED** `-pooler` URLs with `?sslmode=require`):
   - `APP_BASE_URL=https://<your-staging-site>.netlify.app`
   - `INTEGRATION_ENABLED=false`
   - `DATABASE_URL_APP` (`sgm_app`)
   - `DATABASE_URL_AUTH` (`sgm_auth`)
   - `DATABASE_URL_PROVISION` (`sgm_provision`)
   - `DATABASE_URL_WORKER` (`sgm_worker`)
   - `SCRYPT_N=32768`, `SCRYPT_R=8`, `SCRYPT_P=3`, `SCRYPT_MAX_CONCURRENCY=2`
   - `SESSION_TTL_HOURS=168`

*(Optional: keep Netlify deploys minimal — each production deploy uses 15 of 300 monthly credits; rollbacks and preview deploys cost 0 credits.)*

---

## 4. Cloud Qualification Checklist (Execute & Record Evidence)

| Check | How to Verify | Pass Criteria |
|---|---|---|
| **Health & Headers** | `GET https://<site>/api/v1/health` | HTTP `200`, `database: "ok"`, `operating_mode: "standalone"`, `integration_enabled: false`; HSTS, `nosniff`, `DENY` present |
| **Managed DB Permissions** | `npm run db:verify` on Neon direct URL | `[verify-db] ALL CHECKS PASSED` (no `BYPASSRLS`, no `token_hash` leak, no `sgm_definer` `CREATE`) |
| **Cross-Tenant Isolation** | Log into Synthetic Gym A, request Gym B member ID (`GET` / `PATCH`) | HTTP `404` on both; Gym B record unchanged |
| **Cold-Start & Connection Acquisition** | Call `/api/v1/health` and scheduled worker after Neon scales to zero (idle > 5 min) | Connects cleanly within serverless `connectionTimeoutMillis` (`5000ms`), **or** records exact timeout latency if Neon cold-start exceeds 5s so `DB` cold-start tuning can be reviewed |
| **Scheduled Automation** | Observe `daily-automation` (`02:30 UTC` / `08:00 AM IST`) and `automation-catchup` (`06:30 UTC` / `12:00 PM IST`); query `background_jobs` and `job_execution_logs` | Jobs transition to `succeeded`, matching `job_execution_logs` row is `succeeded` (never stuck `running`), `follow_up_tasks` created without duplicates, completion well inside `25s` (`4s` cleanup reserve) |
| **Encrypted Backup & Restore Drill** | Using **DIRECT** `DATABASE_URL_ADMIN`, run `scripts/backup-db.sh` (or `.ps1`) with `BACKUP_REQUIRE_ENCRYPTION=true` and `BACKUP_AGE_RECIPIENT=age1...`; move `.age` + `.sha256` to a folder with spaces; restore into a **disposable** Neon branch or local PG DB named `*_restore_test` via `scripts/restore-db.sh` (or `.ps1`); run `npm run db:verify` | Backup fails safely if `age` missing; checksum passes after moving; restore refuses mismatched/non-empty targets; restored DB passes `npm run db:verify` with identical ledger totals |
| **Full Owner UI Smoke Flow** | Setup password → invalid login (401, not 500) → valid login → plan → member → CSV import preview/commit → partial + full payment → undo payment → early deferred renewal → manual `wa.me` reminder + outcome → reports CSV export → password reset (old session revoked) → logout | All steps succeed cleanly on mobile (`360px`/`390px`) and desktop (`1280px`) with zero horizontal overflow |

---

## 5. Free-Tier Safety Checks After Staging Qualification

- **Neon Console → Usage:** confirm CU-hours, storage, and egress are well within Free limits (100 CU-hr/mo, 0.5–1 GB storage depending on current plan, check Neon console).
- **Netlify Console → Usage:** confirm monthly credits used stay minimal.
- **No real data left behind:** before closing staging or onboarding any pilot gym, wipe synthetic test gyms or create a clean production database.
