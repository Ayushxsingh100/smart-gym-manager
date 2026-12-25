# GymNiti V1 — Complete First-Step-to-Last-Step Owner Guide

> **Budget:** Strictly **₹0** (no credit card required for Neon Free or Netlify Free)  
> **GitHub Staging Branch:** `https://github.com/Ayushxsingh100/smart-gym-manager/tree/release/gymniti-v1` (commit `b04e480`)  
> **Rule:** Never paste passwords, tokens, or full database URLs into chat, emails, screenshots, or GitHub.

This single document lists **every remaining task you need to do**, in exact order, from creating your free cloud accounts all the way to launching with your first real paying gym.

---

## Before You Start (Checklist)

- [ ] A **password manager** (Bitwarden Free, KeePass, or your browser's encrypted manager) open to save passwords & URLs safely.
- [ ] A **GitHub account** with access to `Ayushxsingh100/smart-gym-manager`.
- [ ] **Windows PowerShell** open inside `E:\Gym Owner Project`.
- [ ] **Zero real customer data** during staging (use fake names, emails like `owner-a@example.com`, and fake phone numbers like `9800000001`).
- [ ] **SmartDukaan stays off:** keep `INTEGRATION_ENABLED=false` everywhere.

---

## Part 1 — Create Your Free Neon Database (PostgreSQL 16)

1. Go to **https://neon.tech** and click **Sign up** (Free plan — do **not** enter a credit card).
2. Click **Create project**:
   - **Project name:** `gymniti-staging`
   - **PostgreSQL version:** **16**
   - **Region:** Closest to India (for example **Singapore `ap-southeast-1`**)
3. After creation, click **Connect** (or **Connection Details**).
4. Copy **TWO** connection strings into your password manager:
   - **DIRECT connection URL** (turn **OFF** "Connection pooling" — host does **NOT** contain `-pooler`).
   - **POOLED connection URL** (turn **ON** "Connection pooling" — host **DOES** contain `-pooler`).
5. Make sure both URLs end with `?sslmode=require` (never add `ssl=false`, `ssl=0`, `sslmode=disable`, or `uselibpqcompat=true`).
6. Write down the two hostnames separately:
   - `<DIRECT_HOST>` (example: `ep-abc-123.ap-southeast-1.aws.neon.tech`)
   - `<POOLED_HOST>` (example: `ep-abc-123-pooler.ap-southeast-1.aws.neon.tech`)

---

## Part 2 — Generate 5 Database Passwords & Initialize Neon

Open **Windows PowerShell** and run:

```powershell
cd "E:\Gym Owner Project"
1..5 | ForEach-Object { node -e "console.log(require('crypto').randomBytes(24).toString('base64url'))" }
```

Copy the **5 printed passwords** into your password manager and label them:
- `<PW_1>` → `sgm_migrator`
- `<PW_2>` → `sgm_app`
- `<PW_3>` → `sgm_auth`
- `<PW_4>` → `sgm_worker`
- `<PW_5>` → `sgm_provision`

Now set these variables in **this PowerShell window only** (replace the `<...>` placeholders with your real values — keep the quotes!):

```powershell
$env:DATABASE_URL_ADMIN="postgresql://neondb_owner:<NEON_OWNER_PW>@<DIRECT_HOST>/neondb?sslmode=require"
$env:SGM_MIGRATOR_PASSWORD="<PW_1>"
$env:SGM_APP_PASSWORD="<PW_2>"
$env:SGM_AUTH_PASSWORD="<PW_3>"
$env:SGM_WORKER_PASSWORD="<PW_4>"
$env:SGM_PROVISION_PASSWORD="<PW_5>"
$env:DATABASE_URL_MIGRATOR="postgresql://sgm_migrator:<PW_1>@<DIRECT_HOST>/neondb?sslmode=require"
$env:DATABASE_URL_PROVISION="postgresql://sgm_provision:<PW_5>@<DIRECT_HOST>/neondb?sslmode=require"
```

Run the 4 setup & verification commands in order:

```powershell
npm run db:bootstrap
npm run db:migrate
npm run db:finalize
npm run db:verify
```

**What success looks like:**
- `db:bootstrap`: creates/verifies all 6 roles (`sgm_definer`, `sgm_migrator`, `sgm_app`, `sgm_auth`, `sgm_worker`, `sgm_provision`) and `btree_gist`.
- `db:migrate`: applies `001` through `008`.
- `db:finalize`: prints `[finalize] OK` (confirms `sgm_definer` has no `CREATE` privilege on `public`).
- `db:verify`: ends with **`[verify-db] ALL CHECKS PASSED`**. *(Note: if it says `Ledger summary skipped (role ... lacks cross-tenant read/bypass under FORCE RLS)`, that is normal and safe for non-superuser verification — all 8 security checks still ran and passed.)*

**If ANY command fails:** **STOP.** Do **not** grant `BYPASSRLS` or `SUPERUSER` or edit SQL. Copy the exact error message (removing any passwords/URLs) and share it for review.

*Keep this PowerShell window open — you will use it again in Part 4!*

---

## Part 3 — Deploy GymNiti to Netlify Free

1. Go to **https://app.netlify.com** and sign up with GitHub (**Free** plan — do **not** enter a credit card).
2. Click **Add new site** → **Import an existing project** → **GitHub**.
3. Select repository **`Ayushxsingh100/smart-gym-manager`**.
4. In **Branch to deploy**, choose **`release/gymniti-v1`**.
   - Build command (`npm run build`), publish dir (`.next`), and functions dir (`netlify/functions`) load automatically from `netlify.toml`.
5. Scroll to **Environment variables** → **Add environment variables** (use Neon's **POOLED** `-pooler` hostname for all 4 DB URLs!):

   | Key | Value |
   |---|---|
   | `APP_BASE_URL` | `https://YOUR-SITE-NAME.netlify.app` *(you can update this right after first deploy once Netlify assigns the exact URL)* |
   | `INTEGRATION_ENABLED` | `false` |
   | `DATABASE_URL_APP` | `postgresql://sgm_app:<PW_2>@<POOLED_HOST>/neondb?sslmode=require` |
   | `DATABASE_URL_AUTH` | `postgresql://sgm_auth:<PW_3>@<POOLED_HOST>/neondb?sslmode=require` |
   | `DATABASE_URL_PROVISION` | `postgresql://sgm_provision:<PW_5>@<POOLED_HOST>/neondb?sslmode=require` |
   | `DATABASE_URL_WORKER` | `postgresql://sgm_worker:<PW_4>@<POOLED_HOST>/neondb?sslmode=require` |
   | `SCRYPT_N` | `32768` |
   | `SCRYPT_R` | `8` |
   | `SCRYPT_P` | `3` |
   | `SCRYPT_MAX_CONCURRENCY` | `2` |
   | `SESSION_TTL_HOURS` | `168` |

   > **CRITICAL:** **NEVER** add `DATABASE_URL_ADMIN`, `DATABASE_URL_MIGRATOR`, or any `NEXT_PUBLIC_DATABASE_*` variable to Netlify!

6. Click **Deploy site** and wait for the build to turn **Published**.
7. Copy your live site URL (e.g., `https://gymniti-staging-xyz.netlify.app`).
8. If it differs from the `APP_BASE_URL` you typed in step 5:
   - Go to **Site configuration → Environment variables**, update `APP_BASE_URL` to the exact live `https://...netlify.app` URL (no trailing slash).
   - Trigger **Deploys → Trigger deploy → Clear cache and deploy site** *(remember: each production deploy uses 15 of 300 monthly free credits — keep redeploys infrequent!)*.

---

## Part 4 — Create Two Synthetic Staging Gyms

Go back to the **same PowerShell window** from Part 2 (where `$env:DATABASE_URL_PROVISION` points to Neon's **DIRECT** host) and run:

```powershell
$env:APP_BASE_URL="https://YOUR-SITE-NAME.netlify.app"

npm run cli:provision -- create-gym --gym "Staging Synthetic Gym A" --owner "Test Owner A" --email "owner-a@example.com"
npm run cli:provision -- create-gym --gym "Staging Synthetic Gym B" --owner "Test Owner B" --email "owner-b@example.com"
```

1. Save both printed **Gym IDs** (`<GYM_A_ID>`, `<GYM_B_ID>`) in your password manager.
2. Open the **first setup URL** in your browser → set a strong synthetic password for `owner-a@example.com`.
3. Open the **second setup URL** in your browser → set a different strong synthetic password for `owner-b@example.com`.
4. **Test single-use security:** refresh the first setup URL → it must be rejected (cannot be reused).

---

## Part 5 — Check Health, Security Headers & Cold-Start Speed

Run in PowerShell (replace `YOUR-SITE-NAME`):

```powershell
$r = Invoke-WebRequest -Uri "https://YOUR-SITE-NAME.netlify.app/api/v1/health" -UseBasicParsing
$r.StatusCode
$r.Content
$r.Headers["Strict-Transport-Security"]
$r.Headers["X-Content-Type-Options"]
$r.Headers["X-Frame-Options"]
```

**Verify:**
- Status code: **`200`**
- JSON contains: `"service":"gymniti"`, `"status":"ok"`, `"database":"ok"`, `"operating_mode":"standalone"`, `"integration_enabled":false`
- Headers present: `Strict-Transport-Security`, `nosniff`, `DENY`

**Cold-start check:**
1. Leave the site and Neon untouched for **at least 6 minutes** (so Neon scales to zero).
2. Re-run the exact PowerShell `Invoke-WebRequest` command above.
3. Record the `latency_ms` value from `$r.Content`.
   - If it succeeds with `200`, record `latency_ms`.
   - If it returns `503` / `"database":"error"` because Neon took longer than `5000ms` to wake up, save that exact result so we can tune `connectionTimeoutMillis` if needed.

---

## Part 6 — Test the Full App & Cross-Gym Security (Phone + Desktop)

Using **ONLY synthetic data**, test on your **desktop browser** AND on your **smartphone** (or browser mobile view at `360px` / `390px` width):

- [ ] **Wrong password test:** Go to `/login`, type `owner-a@example.com` + wrong password → shows invalid login error (HTTP `401`, **NOT** a `500` server error).
- [ ] **Valid login:** Log in to **Staging Synthetic Gym A** → lands on `/dashboard`.
- [ ] **Gym settings:** Go to **Settings**, set gym name/phone → saves cleanly.
- [ ] **Create plan:** Go to **Plans** → create `Monthly`, `30` days, `1500` → appears on rack.
- [ ] **Add member + partial fee:** Go to **Members** → add `Rahul Test`, fake phone `9800000001`, plan `Monthly`, paid now `500` → balance shows `₹1,000` pending.
- [ ] **CSV import:** Open **Members → `...` → Add from list**, paste:
  ```csv
  name,phone,plan,start_date,opening_paid
  CSV Test One,9800000002,Monthly,2026-12-20,700
  ```
  Click **Check** → preview shows `CSV Test One` → click **Add 1** → appears in Members list. Confirm **opening balance** is kept separate from **new collections** on Reports.
- [ ] **Full payment + Undo payment:** Open `Rahul Test` → collect remaining `₹1,000` → confirm **Paid** → click **Undo**, enter reason `Test reversal`, confirm undone & pending balance restored.
- [ ] **Early deferred renewal:** On `Rahul Test`, enter `500`, enable pay-later/deferred option, add note `Balance next week`, renew → confirm **Next plan** (`scheduled`) appears without cancelling current plan.
- [ ] **Reminders (WhatsApp click-to-chat):** Check `/follow-ups` works cleanly (once automation creates tasks in Part 7, click **Send on WhatsApp** — verify `wa.me/91...` opens with pre-filled text, do **not** send to any real number — and save an outcome).
- [ ] **Reports & CSV export:** Open **Reports** → verify totals match → download CSV export → opens cleanly in Excel/Sheets.
- [ ] **Mobile layout check:** Verify **zero sideways scrolling** on Home, Members, Member Detail, Fees, Reminders, Plans, Reports, and Settings. Bottom nav never hides buttons.
- [ ] **Cross-gym isolation test (CRITICAL):**
  1. In an **Incognito/private** window, log into **Gym B**, add a synthetic member `Gym B Secret`, and copy its member UUID from the URL `/members/<GYM_B_MEMBER_ID>`.
  2. Back in **Gym A's** browser tab, navigate to `https://YOUR-SITE-NAME.netlify.app/api/v1/members/<GYM_B_MEMBER_ID>`.
  3. **Must return HTTP `404` / not found** — Gym A must NEVER see Gym B's data.
- [ ] **Password reset & session revocation:**
  1. Run in PowerShell:
     ```powershell
     npm run cli:provision -- reset-password --gym-id "<GYM_A_ID>" --email "owner-a@example.com"
     ```
  2. Open the printed `/reset-password?token=...` link in another tab and set a new password.
  3. Refresh your original **Gym A** tab → must be logged out (`401` / redirected to `/login`).
  4. Log in with the **new** password → succeeds.
- [ ] **Logout:** Click **Log out** → go to `/dashboard` → must redirect to `/login`.

---

## Part 7 — Verify Scheduled Daily Automation

Netlify automatically runs two scheduled functions every day:
- **`daily-automation`:** `02:30 UTC` (**08:00 AM IST**) — evaluates expiries, creates reminders & daily summaries (`25s` budget, `4s` cleanup reserve).
- **`automation-catchup`:** `06:30 UTC` (**12:00 PM IST**) — drains missed or retried jobs.

After **08:00 AM IST** (or **12:00 PM IST**), check:
1. **Netlify Dashboard → Logs → Functions** → confirm `daily-automation` / `automation-catchup` logged `netlify_daily_automation_completed` with `failed: 0`. *(Note: Netlify Free keeps logs for **1 day only** — check the same day!)*
2. **Database check** (in Neon Console → **SQL Editor**, which runs as `neondb_owner`):
   ```sql
   SELECT job_type, business_date, status, attempts, last_error, updated_at
   FROM background_jobs
   ORDER BY created_at DESC
   LIMIT 20;

   SELECT job_id, outcome, started_at, finished_at
   FROM job_execution_logs
   ORDER BY started_at DESC
   LIMIT 20;
   ```
   **Pass criteria:**
   - Every job has `status = 'succeeded'` (no `retry_scheduled` / `failed`).
   - Matching `job_execution_logs` rows have `outcome = 'succeeded'` (never stuck `'running'`).
   - Re-running or the 12:00 PM catch-up creates **zero duplicate** `follow_up_tasks`.

---

## Part 8 — Run the Encrypted Backup & Restore Drill

You need **PostgreSQL 16 client tools** (`pg_dump`, `pg_restore`, `psql`) and **`age`** installed locally (or inside a Linux/WSL/Docker environment).

### Option A — Windows PowerShell (Free tools)
1. Install PostgreSQL 16 client tools (if not installed — requires Admin approval):
   ```powershell
   winget install --id PostgreSQL.PostgreSQL.16 --source winget
   ```
2. Install `age` encryption tool (free, open source):
   ```powershell
   winget install --id FiloSottile.age --source winget
   ```
3. Restart PowerShell so `pg_dump`, `pg_restore`, `psql`, and `age` are on `PATH`.
4. Generate your **backup encryption keypair** (store `gymniti-backup.key` **offline** in a safe place — **NEVER** upload it to GitHub or Netlify!):
   ```powershell
   age-keygen -o "$HOME\gymniti-backup.key"
   ```
   Note the public key printed (starts with `age1...`).
5. Create an encrypted backup from Neon **DIRECT** URL:
   ```powershell
   $env:DATABASE_URL_ADMIN="postgresql://neondb_owner:<NEON_OWNER_PW>@<DIRECT_HOST>/neondb?sslmode=require"
   $env:BACKUP_REQUIRE_ENCRYPTION="true"
   $env:BACKUP_AGE_RECIPIENT="age1..."
   .\scripts\backup-db.ps1 -OutDir ".\backups" -RetainDays 30
   ```
6. **Test moving to a folder with spaces** and restoring into a **disposable** database named `smart_gym_manager_restore_test`:
   - Create an empty DB named `smart_gym_manager_restore_test` (either a **temporary Neon branch** or local PostgreSQL 16).
   - Move the `.dump.age` and `.dump.age.sha256` files into a folder like `.\test restore folder`.
   - Restore:
     ```powershell
     $env:DATABASE_URL_ADMIN="postgresql://<USER>:<PW>@<HOST>/smart_gym_manager_restore_test?sslmode=require"
     $env:BACKUP_AGE_IDENTITY="$HOME\gymniti-backup.key"
     .\scripts\restore-db.ps1 -DumpFile ".\test restore folder\gymniti_<STAMP>.dump.age" -TargetDb "smart_gym_manager_restore_test"
     ```
   - Verify the restored database:
     ```powershell
     npm run db:verify
     ```
     Must print **`[verify-db] ALL CHECKS PASSED`**.
   - **Test safety guards (optional but recommended):** confirm `restore-db.ps1` refuses a mismatched target DB name, a corrupted `.sha256`, and a non-empty database!
7. **Also run Linux/Docker verification if you have Docker or WSL:**
   - Test `scripts/backup-db.sh` and `scripts/restore-db.sh` (verifies LF endings, `+x` permissions, and `0600` temp plaintext cleanup).
   - Run `docker compose up --build` locally to confirm the zero-lock-in Docker/Oracle Cloud images build and start cleanly.
   - Run `npm run test:integration` and `npm run test:e2e` against a **local disposable** `smart_gym_manager_test` database (never against production/real data!).

*(Delete your temporary `smart_gym_manager_restore_test` DB/branch and unencrypted scratch files when done. Keep only the encrypted `.dump.age` + `.sha256` off-host.)*

---

## Part 9 — Check Free-Tier Usage & Final Review Sign-Off

1. **Neon Console → Usage:** confirm CU-hours, storage, and egress are well within Free limits.
2. **Netlify Console → Billing / Usage:** confirm free credits remain high (no paid add-ons enabled, no credit card attached).
3. **Send your staging results (no secrets!) for final independent sign-off:**
   - Output of `npm run db:verify`
   - Output of `/api/v1/health` (warm & cold-start `latency_ms`)
   - Confirmation of full owner UI flow + cross-gym `404` check + password reset revocation
   - Confirmation of scheduled `daily-automation` & `automation-catchup` `succeeded` rows
   - Confirmation of encrypted backup + restore + `db:verify` on the restored DB

---

## Part 10 — Merge `release/gymniti-v1` → `main` & Tag `v1.0.0` (After Approval)

Only **after** Part 9 passes independent sign-off:

```powershell
cd "E:\Gym Owner Project"
git checkout main
git merge --ff-only release/gymniti-v1
git tag -a v1.0.0 -m "GymNiti V1.0.0 — cloud staging qualified"
git push origin main --tags
```

*(Or merge via a GitHub Pull Request on `release/gymniti-v1` → `main`, then pull and tag.)*

---

## Part 11 — Onboard Your First Real Gym

1. **Legal / privacy check:** Confirm simple owner agreement covering member contact/fee storage and backup handling (DPDP Act 2023 review recommended before wide commercial rollout).
2. **Scope check:** Confirm the gym does **not** need payment gateways, POS, GST billing, inventory, automated WhatsApp bots, or biometric attendance.
3. **Clean production database:** Either create a **brand-new clean Neon project** for real customers (recommended so zero synthetic data remains!) and repeat **Parts 2 & 3** on it, or delete all synthetic staging gyms before adding real members.
4. **Provision the real gym owner** (using production `APP_BASE_URL` and direct `DATABASE_URL_PROVISION`):
   ```powershell
   npm run cli:provision -- create-gym --gym "<Real Gym Name>" --owner "<Owner Name>" --email "<owner@realgym.com>"
   ```
   Send the printed single-use **24-hour setup link** privately to the owner (never post it publicly).
5. **15-minute owner onboarding walkthrough:**
   - Set gym name/logo/contact in **Settings**.
   - Create their real membership plans in **Plans**.
   - Preview & import their existing member CSV (**Members → `...` → Add from list**), confirming old opening balances separately from new collections.
   - Demo: add 1 member → partial payment → remaining payment → undo payment → early renewal → manual WhatsApp reminder + log outcome → CSV report export.
6. **Next-day check:** Verify the first `08:00 AM IST` automation run succeeded and created their daily summary + pending reminders.

---

## Part 12 — Ongoing Maintenance & Future Scaling (₹0 → Production)

- **Weekly:** Check Neon & Netlify usage dashboards and verify scheduled automation jobs succeeded.
- **Regular encrypted backups:** Run `scripts/backup-db.ps1` (or `.sh` via cron) with `BACKUP_REQUIRE_ENCRYPTION=true` and store `.dump.age` + `.sha256` in a separate safe location (e.g., encrypted cloud drive or offline USB). *Neon Free only keeps short PITR history.*
- **Owner forgot password:** Run:
  ```powershell
  npm run cli:provision -- reset-password --gym-id "<GYM_UUID>" --email "<owner@gym.com>"
  ```
  Send the single-use **1-hour link** privately out-of-band.
- **When you outgrow Neon Free / Netlify Free:** Migrate cleanly with **zero app rewrite** using [ORACLE_CLOUD_MIGRATION_RUNBOOK.md](ORACLE_CLOUD_MIGRATION_RUNBOOK.md) (Docker + self-managed PostgreSQL 16 + Caddy TLS).

---

## Quick Troubleshooting Reference

| Problem | Safe Fix |
|---|---|
| `db:bootstrap` fails on Neon with permission error | **Stop** — copy the exact PostgreSQL error code/message (redact passwords). Never grant `BYPASSRLS` or `SUPERUSER`. |
| `db:verify` prints `sgm_definer still has CREATE on schema public` | Re-run `npm run db:finalize` with `DATABASE_URL_ADMIN`. |
| `db:verify` prints `Ledger summary skipped ...` | Normal under non-superuser `FORCE RLS` — check all 8 security checks passed and `[verify-db] ALL CHECKS PASSED` printed. |
| Netlify `/api/v1/health` returns `503` / `database: "error"` | Confirm Netlify env vars use **POOLED** `-pooler` URL with `?sslmode=require`, correct password, and **no** `ssl=false`/`uselibpqcompat=true`. |
| Cold-start health check times out right at `5000ms` | Neon Free took >5s waking from sleep; record the timing and share it so we can tune serverless `connectionTimeoutMillis` safely. |
| Scheduled function didn't create reminders | Check `background_jobs` table (`status`, `last_error`) and confirm the gym has members at D-7, D-2, D0, D+3, or D+5 relative to IST date. |
| Restore script refuses to run | Check: (1) DB name in `DATABASE_URL_ADMIN` matches `-TargetDb`, (2) target DB name ends with `_test` or `_restore`, (3) `.sha256` file sits beside `.dump.age`, (4) target DB is empty. |
