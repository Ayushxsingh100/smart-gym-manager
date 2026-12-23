# Smart Gym Manager V1.0 — Consolidated Owner Final Checklist (Strictly ₹0)

> **External API Keys Required:** **NONE.** No paid APIs, AI keys, payment gateways, SMS/WhatsApp APIs, or SmartDukaan credentials are required.  
> **Zero-Cost Policy:** No paid hosting is approved. Do not enter payment card details or enable automatic billing.

---

## 1. Automatic vs. Manual Steps
- **Automatic (already implemented & committed in this repo):** All 32 FRs, 6 modules, 4 native workflows, migrations `001`–`007`, `db:bootstrap`, `db:migrate`, `env:check`, `cli:provision`, `demo:seed`, unit tests, integration tests, self-contained Playwright E2E suite, `next build`, and security upgrades.
- **Manual (owner intervention genuinely required on Windows):** Installing PostgreSQL 16 (admin UAC), setting local passwords in `.env`/`.env.test`, running the local verification commands, and final release approval.

## 2. Step-by-Step Windows Checklist (₹0)
1. **Install PostgreSQL 16** (Admin PowerShell):
   ```powershell
   winget install --id PostgreSQL.PostgreSQL.16 --source winget
   ```
   Verify: `psql --version` outputs `16.x`.
2. **Create isolated dev & test databases:**
   ```powershell
   psql -U postgres -c "CREATE DATABASE smart_gym_manager;"
   psql -U postgres -c "CREATE DATABASE smart_gym_manager_test;"
   ```
3. **Create `.env` and `.env.test` from templates:**
   ```powershell
   Copy-Item .env.example .env
   Copy-Item .env.test.example .env.test
   ```
   Fill in strong random local passwords (`CHANGE_ME` placeholders) and keep `INTEGRATION_ENABLED=false`.
4. **Bootstrap roles & run migrations `001`–`007` (dev & test):**
   Follow `docs/DATABASE_BOOTSTRAP.md` (`npm run db:bootstrap` then `npm run db:migrate`, once with `.env`, once with `$env:SGM_ENV_FILE=".env.test"`).
5. **Verify env & run tests:**
   ```powershell
   npm run env:check
   npm run test:unit
   npm run test:integration
   ```
6. **Run Playwright E2E (optional browser binary download if missing):**
   ```powershell
   npx playwright install chromium
   npm run test:e2e
   ```
7. **Run backup & disposable restore drill:** Follow `docs/BACKUP_AND_RESTORE.md` (uses operator-only privileged connection, NOT `sgm_migrator`).
8. **Start locally for pilot demo / phone LAN test:**
   ```powershell
   npm run demo:seed -- --confirm-demo
   npm run dev
   # Second terminal:
   npx tsx src/worker-main.ts
   ```
   Open `http://localhost:3000` (or `http://<your-pc-lan-ip>:3000` on same Wi-Fi for phone check).
9. **Commercial Launch Approvals (Not Yet Completed):**
   - Review `docs/DEPLOYMENT_FEASIBILITY.md` (no verified ₹0 always-on commercial-TOS-compliant public host exists today).
   - Complete DPDP Act 2023 privacy/retention review.
   - Final independent reviewer & product-owner sign-off.
