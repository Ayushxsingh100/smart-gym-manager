# Smart Gym Manager V1.0 — Single Authoritative Owner Final Checklist

> **External API Keys Required:** **NONE.** No paid APIs, AI keys, payment gateway keys, SMS keys, WhatsApp API keys, or SmartDukaan credentials are needed for V1.0.

---

## Category A — Required Local Software & Environment Setup
- **MAN-A1 (Mandatory, ₹0, Release Blocker):** Install **PostgreSQL 16** on Windows.
  - **Why:** Required for migrations, RLS, `btree_gist` overlap exclusion, native background worker, integration/E2E tests, and backup drills.
  - **Official source:** https://www.postgresql.org/download/windows/ or Administrator PowerShell:
    ```powershell
    winget install --id PostgreSQL.PostgreSQL.16 --source winget
    ```
  - **Verify:** `psql --version` shows `16.x`.
  - **Unblocks:** `MAN-B1`, `MAN-B2`, `MAN-D1`–`MAN-D4`.

## Category B — Required Database & Account Configuration
- **MAN-B1 (Mandatory, ₹0, Release Blocker):** Create isolated development & test databases.
  - **Instructions:**
    ```powershell
    psql -U postgres -c "CREATE DATABASE smart_gym_manager;"
    psql -U postgres -c "CREATE DATABASE smart_gym_manager_test;"
    ```
  - **Verify:** `psql -U postgres -l` lists both databases.
- **MAN-B2 (Mandatory after `MAN-C1`, ₹0, Release Blocker):** Run migrations `001`–`004` and set runtime role passwords.
  - **Instructions:**
    ```powershell
    npm run db:migrate
    ```
    Then in `psql -U postgres -d smart_gym_manager` (and repeat for `_test` if needed):
    ```sql
    ALTER ROLE sgm_app WITH PASSWORD '<strong_local_app_pw>';
    ALTER ROLE sgm_auth WITH PASSWORD '<strong_local_auth_pw>';
    ALTER ROLE sgm_worker WITH PASSWORD '<strong_local_worker_pw>';
    ALTER ROLE sgm_provision WITH PASSWORD '<strong_local_prov_pw>';
    ```
  - **Verify:** `\dt` lists 16 tables; `\d+ v_memberships_effective` confirms `security_invoker=true`; `\df worker_*` lists `worker_list_gyms_for_scheduling` and `worker_cleanup_expired_sessions`.

## Category C — Required Environment Variables (Zero External API Keys)
- **MAN-C1 (Mandatory, ₹0, Release Blocker):** Copy `.env.example` → `.env` and replace placeholder passwords for `DATABASE_URL_MIGRATOR`, `DATABASE_URL_APP`, `DATABASE_URL_AUTH`, `DATABASE_URL_WORKER`, and `DATABASE_URL_PROVISION`. Keep `INTEGRATION_ENABLED=false`.
  - **Verify:** `npm run env:check` prints `Status: OK` (never prints secret values).

## Category D — Remaining Test Execution Prerequisites
- **MAN-D1 (Mandatory, ₹0):** Run live PostgreSQL integration tests against `smart_gym_manager_test`:
  ```powershell
  npm run test:integration
  ```
- **MAN-D2 (Mandatory, ₹0):** Seed synthetic demo gym, run app + worker, verify browser UI on mobile (`360px`) & desktop:
  ```powershell
  npm run demo:seed -- --confirm-demo
  npm run dev
  # Second terminal:
  npx tsx src/worker-main.ts
  ```
- **MAN-D3 (Mandatory, ₹0):** Execute disposable `pg_dump` / `pg_restore` drill per `docs/BACKUP_AND_RESTORE.md`.
- **MAN-D4 (Optional):** Capture final mobile/desktop screenshots with Playwright/browser after `MAN-D2`.

## Category E — Optional External Hosting Account Setup
- **MAN-E1 (Optional for local pilot; Mandatory for public SaaS):** Review `docs/DEPLOYMENT_FEASIBILITY.md`.
  - Note: No single verified ₹0 always-on, commercial-TOS-compliant, backup-capable public host exists (Vercel Hobby forbids commercial use; Render Free Postgres expires after 30d; Supabase Free pauses in 7d with 0-day backups).
  - Choose either non-commercial staging on Neon Free (no real customer PII) OR owner-approved paid VPS/managed DB (~₹400–₹1,000/month INR).

## Category F — Final Deployment & Commercial Release Approval
- **MAN-F1 (Mandatory before commercial launch):** Evaluate `next@16` and `vitest@5` major upgrades for the remaining `npm audit` advisories (`next` mod + transitive `postcss` high; dev-only `vitest`/`tinypool` crit).
- **MAN-F2 (Mandatory before commercial launch):** Complete DPDP Act 2023 privacy/retention review for real customer records.
- **MAN-F3 (Mandatory):** Obtain final independent reviewer and product-owner sign-off.
