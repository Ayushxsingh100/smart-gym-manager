# Owner Manual Action Master Checklist

*Every remaining manual/admin task consolidated into one ordered checklist.*

---

## Category A — Required to Run Locally (Mandatory, ₹0)

### A-1. Install PostgreSQL 16 (Admin Permission Required)
- **Priority:** P0 (Release Blocker)
- **Official source:** https://www.postgresql.org/download/windows/ or Windows `winget`
- **Action (Administrator PowerShell):**
  ```powershell
  winget install --id PostgreSQL.PostgreSQL.16 --source winget
  ```
- **Input needed:** Choose a local `postgres` superuser password during setup (port `5432`).
- **Verify:** `psql --version` outputs PostgreSQL `16.x`.
- **Unblocks:** Migrations, live app startup, worker startup, all DB integration & E2E tests.
- **Cost:** **₹0** (PostgreSQL License).

### A-2. Create Isolated Dev & Test Databases + Configure `.env`
- **Priority:** P0 (Release Blocker)
- **Action:**
  ```powershell
  psql -U postgres -c "CREATE DATABASE smart_gym_manager;"
  psql -U postgres -c "CREATE DATABASE smart_gym_manager_test;"
  Copy-Item .env.example .env
  ```
  Edit `.env` locally with real random passwords for `DATABASE_URL_MIGRATOR`, `DATABASE_URL_APP`, `DATABASE_URL_AUTH`, `DATABASE_URL_WORKER`, and `DATABASE_URL_PROVISION`.
- **Verify:** `npm run env:check` reports `Status: OK`.
- **Cost:** **₹0**.

### A-3. Run Migrations `001`–`003` & Assign Role Passwords
- **Priority:** P0 (Release Blocker)
- **Action:**
  ```powershell
  npm run db:migrate
  ```
  Then in `psql -U postgres -d smart_gym_manager`:
  ```sql
  ALTER ROLE sgm_app WITH PASSWORD '<your_app_pw>';
  ALTER ROLE sgm_auth WITH PASSWORD '<your_auth_pw>';
  ALTER ROLE sgm_worker WITH PASSWORD '<your_worker_pw>';
  ALTER ROLE sgm_provision WITH PASSWORD '<your_prov_pw>';
  ```
- **Verify:** `\dt` lists all 16 tables; `\d+ v_memberships_effective` confirms `security_invoker=true`.
- **Cost:** **₹0**.

---

## Category B — Required to Execute Remaining Tests (Mandatory Before Pilot, ₹0)

### B-1. Run Live DB Integration Tests
- **Priority:** P0
- **Action:** Point `.env` (or test env vars) at `smart_gym_manager_test`, run migrations, then execute:
  ```powershell
  npm run test:integration
  ```
- **Expected result:** All 7 PostgreSQL integration tests pass (RLS default-deny, pooled isolation, concurrent payments, reversals, early `scheduled` renewal, opening-balance exclusion, standalone DB guard, fenced job lease).
- **Cost:** **₹0**.

### B-2. Execute Backup & Disposable Restore Drill
- **Priority:** P1
- **Action:** Follow exact commands in `docs/BACKUP_AND_RESTORE.md`.
- **Cost:** **₹0**.

### B-3. Seed Synthetic Demo & Run Manual/Browser E2E Check
- **Priority:** P1
- **Action:**
  ```powershell
  npm run demo:seed -- --confirm-demo
  npm run dev
  # Second terminal:
  npx tsx src/worker-main.ts
  ```
  Open the printed `/setup-password?token=...` URL, log in, walk through `docs/PRODUCT_DEMO_SCRIPT.md` on mobile (`360px`) & desktop.
- **Cost:** **₹0**.

---

## Category C — Required for Optional Public Hosting (Pending Decision)
- **Priority:** P1 (Blocker for public SaaS launch, NOT for local pilot)
- **Action:** Review `docs/DEPLOYMENT_FEASIBILITY.md`. Approve either:
  - Non-commercial staging/pilot on Neon Free (`btree_gist` + RLS, no real customer PII), OR
  - Modest commercial VPS/managed PostgreSQL (~₹400–₹1,000/month INR) with always-on worker, automated encrypted backups, and commercial TOS compliance.
- **Cost:** ₹0 (staging) or owner-approved paid budget (commercial production).

---

## Category D — Required for Commercial Launch
- **Priority:** P1
- Evaluate `next@16` and `vitest@5` major upgrades for the remaining `npm audit` advisories.
- Complete DPDP Act 2023 privacy/retention review for Indian customer contact records.
- Obtain final independent reviewer and product-owner sign-off after Category A & B pass.
- (Do NOT deploy publicly until Categories A–D are approved.)
