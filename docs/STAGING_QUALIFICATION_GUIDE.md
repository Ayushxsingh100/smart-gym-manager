# GymNiti V1 — Cloud Staging Qualification Guide (`release/gymniti-v1`)

> **Strictly ₹0 | Synthetic Data Only | Zero RLS Weakening**
>
> Complete copy-paste walkthrough for qualifying branch **`release/gymniti-v1`** on **Neon Free** + **Netlify Free** using synthetic gyms only. Do **not** enter payment details, subscribe to paid plans, upload real customer records, or commit credentials.

---

## 1. Non-Negotiable Rules

- **All 6 DB roles stay least-privilege:** `sgm_definer` (`NOLOGIN`, no `CREATE` on `public`), `sgm_migrator`, `sgm_app`, `sgm_auth`, `sgm_worker`, `sgm_provision` — all `NOSUPERUSER` and `NOBYPASSRLS`.
- **Never expose admin/migrator credentials to Netlify:** never set `DATABASE_URL_ADMIN` or `DATABASE_URL_MIGRATOR` in Netlify.
- **TLS stays fail-closed:** keep `?sslmode=require` on Neon DSNs. Never add `ssl=false`, `ssl=0`, `sslmode=disable`, or `uselibpqcompat=true`.
- **Synthetic data only** and **`INTEGRATION_ENABLED=false`**.

---

## 2. Step-by-Step: Neon Free Setup & Permission Verification (PowerShell)

1. Go to https://neon.tech → Sign up (**Free** plan, no credit card).
2. Create project → **PostgreSQL 16** → region closest to India (e.g., **Singapore `ap-southeast-1`**).
3. Copy **both** connection strings into your password manager (never into Git):
   - **DIRECT URL** (host has **no** `-pooler`): operator commands only (`db:bootstrap`, `db:migrate`, `db:finalize`, `db:verify`, backups).
   - **POOLED URL** (host **includes** `-pooler`): runtime URLs for Netlify (`app`, `auth`, `provision`, `worker`).
4. In PowerShell inside `E:\Gym Owner Project`, generate 5 strong passwords and save them in your password manager:
   ```powershell
   1..5 | ForEach-Object { node -e "console.log(require('crypto').randomBytes(24).toString('base64url'))" }
   ```
5. Export the **DIRECT** URL and the 5 passwords for this terminal session only (do not commit):
   ```powershell
   $env:DATABASE_URL_ADMIN="postgresql://neondb_owner:<PW>@<DIRECT_HOST>/neondb?sslmode=require"
   $env:SGM_MIGRATOR_PASSWORD="<PW_1>"
   $env:SGM_APP_PASSWORD="<PW_2>"
   $env:SGM_AUTH_PASSWORD="<PW_3>"
   $env:SGM_WORKER_PASSWORD="<PW_4>"
   $env:SGM_PROVISION_PASSWORD="<PW_5>"
   $env:DATABASE_URL_MIGRATOR="postgresql://sgm_migrator:<PW_1>@<DIRECT_HOST>/neondb?sslmode=require"
   $env:DATABASE_URL_PROVISION="postgresql://sgm_provision:<PW_5>@<DIRECT_HOST>/neondb?sslmode=require"
   ```
6. Run bootstrap → migrate (`001`–`008`) → finalize → verify:
   ```powershell
   npm run db:bootstrap
   npm run db:migrate
   npm run db:finalize
   npm run db:verify
   ```
   **Expected final line:** `[verify-db] ALL CHECKS PASSED`
   - Verifies 8 migrations (`001`–`008`), 16 tables, `FORCE RLS` on 13 tenant tables, `security_invoker=true`, all 6 roles `NOSUPERUSER NOBYPASSRLS`, `sgm_definer` `NOLOGIN` without `public` `CREATE`, `sgm_provision` denied `sessions.token_hash`, and all 5 `SECURITY DEFINER` functions owned by `sgm_definer` with `PUBLIC EXECUTE` revoked.
   - **If Neon rejects any step:** **STOP and copy the exact PostgreSQL error code/message** — do **not** bypass RLS or grant `BYPASSRLS` / `SUPERUSER`.

---

## 3. Step-by-Step: Netlify Free Deploy (`release/gymniti-v1`)

1. Go to https://app.netlify.com → Sign up (**Free** plan, no credit card).
2. **Add new site → Import an existing project → GitHub** → choose `Ayushxsingh100/smart-gym-manager`.
3. Set branch to deploy: **`release/gymniti-v1`** (build settings auto-load from [netlify.toml](../netlify.toml)).
4. Under **Site configuration → Environment variables**, add (using Neon **POOLED** `-pooler` host and `?sslmode=require`):
   - `APP_BASE_URL` = `https://<your-site>.netlify.app` *(update after first deploy if name differs)*
   - `INTEGRATION_ENABLED` = `false`
   - `DATABASE_URL_APP` = `postgresql://sgm_app:<PW_2>@<POOLED_HOST>/neondb?sslmode=require`
   - `DATABASE_URL_AUTH` = `postgresql://sgm_auth:<PW_3>@<POOLED_HOST>/neondb?sslmode=require`
   - `DATABASE_URL_PROVISION` = `postgresql://sgm_provision:<PW_5>@<POOLED_HOST>/neondb?sslmode=require`
   - `DATABASE_URL_WORKER` = `postgresql://sgm_worker:<PW_4>@<POOLED_HOST>/neondb?sslmode=require`
   - `SCRYPT_N` = `32768`, `SCRYPT_R` = `8`, `SCRYPT_P` = `3`, `SCRYPT_MAX_CONCURRENCY` = `2`
   - `SESSION_TTL_HOURS` = `168`
   - **NEVER** add `DATABASE_URL_ADMIN`, `DATABASE_URL_MIGRATOR`, or `NEXT_PUBLIC_*` DB vars!
5. Click **Deploy site** (note: each production deploy consumes 15 of 300 monthly credits; rollbacks cost 0).

---

## 4. Provision Two Synthetic Staging Gyms

Once you know your Netlify URL, run these in the same PowerShell session (using `DATABASE_URL_PROVISION` pointing at the **DIRECT** URL):
```powershell
$env:APP_BASE_URL="https://<your-site>.netlify.app"

npm run cli:provision -- create-gym --gym "Staging Synthetic Gym A" --owner "Test Owner A" --email "owner-a@example.com"
npm run cli:provision -- create-gym --gym "Staging Synthetic Gym B" --owner "Test Owner B" --email "owner-b@example.com"
```
Save both **Gym IDs** and open the two printed single-use `/setup-password?token=...` links to set synthetic passwords.

*(To test password reset later:)*
```powershell
npm run cli:provision -- reset-password --gym-id "<GYM_A_UUID>" --email "owner-a@example.com"
```

---

## 5. Cloud Qualification Checks (Record Pass/Fail Evidence)

1. **Health & Security Headers** (PowerShell):
   ```powershell
   $r = Invoke-WebRequest -Uri "https://<your-site>.netlify.app/api/v1/health" -UseBasicParsing
   $r.StatusCode; $r.Content
   $r.Headers["Strict-Transport-Security"], $r.Headers["X-Content-Type-Options"], $r.Headers["X-Frame-Options"]
   ```
   Expect HTTP `200`, `{"service":"gymniti","status":"ok","database":"ok",...,"operating_mode":"standalone","integration_enabled":false}`, HSTS, `nosniff`, `DENY`.

2. **Cold-Start / Connection Acquisition:**
   Let Neon sit idle > 5 min (scale-to-zero), then call `/api/v1/health` again and record `latency_ms` (verify whether it connects cleanly inside the `5000ms` serverless `connectionTimeoutMillis`).

3. **Full Synthetic Owner UI Flow & Cross-Tenant Isolation:**
   - Wrong password → HTTP `401` message (never `500`).
   - Log in as **Gym A** → create plan (`Monthly`, 30 days, ₹1,500) → add member → CSV preview/import → partial payment → remaining payment → undo payment with reason → early deferred renewal → manual `wa.me` reminder + outcome → CSV report export → check zero horizontal overflow on phone (`360px`/`390px`) and desktop (`1280px`).
   - Copy a member ID from **Gym B**, request `/api/v1/members/<GYM_B_MEMBER_ID>` while logged into **Gym A** → must return HTTP **`404`**.
   - Test operator password reset link → confirm old session is revoked (`401`).
   - Test logout → `/dashboard` redirects to `/login`.

4. **Scheduled Automation Verification (`08:00 AM IST` / `12:00 PM IST`):**
   After the scheduled window passes (or via Netlify Functions log), check durable DB records with `psql "$env:DATABASE_URL_ADMIN"`:
   ```sql
   SELECT job_type, business_date, status, attempts, last_error
   FROM background_jobs
   ORDER BY created_at DESC LIMIT 20;

   SELECT job_id, outcome, started_at, finished_at
   FROM job_execution_logs
   ORDER BY started_at DESC LIMIT 20;
   ```
   Confirm rows are `succeeded` (never stuck `running`) and `follow_up_tasks` has no duplicates.

5. **Encrypted Backup & Restore Drill** (requires `pg_dump`, `pg_restore`, `psql`, and `age`):
   - Generate an `age` keypair (`age-keygen -o gymniti-backup.key` — keep private key strictly off-host).
   - Run backup with `BACKUP_REQUIRE_ENCRYPTION=true` and `BACKUP_AGE_RECIPIENT=age1...` against the **DIRECT** `DATABASE_URL_ADMIN` ([BACKUP_AND_RESTORE.md](BACKUP_AND_RESTORE.md)).
   - Move the `.dump.age` + `.dump.age.sha256` files into a folder with spaces, restore into a **disposable** DB named `*_restore_test`, and run `npm run db:verify` against the restored DB.

6. **Free-Tier Usage Check:**
   - **Neon Console → Usage:** confirm CU-hours, storage, and egress are well within Free limits.
   - **Netlify Console → Usage:** confirm monthly credit burn stays minimal.

---

## 6. Clean-Up Before Real Pilot

Once staging passes independent review, wipe synthetic gyms (or provision a fresh production database) before entering any real customer data.
