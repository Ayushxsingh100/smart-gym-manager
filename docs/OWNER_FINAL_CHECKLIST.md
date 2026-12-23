# Smart Gym Manager V1 — Consolidated Owner Final Checklist (Strictly ₹0)

> **External API Keys Required:** **NONE.**  
> **Hosting Policy:** Paid hosting is NOT part of the approved ₹0 plan.

## Required Local Setup & Verification (₹0)
1. **Install PostgreSQL 16** (Admin PowerShell): `winget install --id PostgreSQL.PostgreSQL.16 --source winget`
2. **Create isolated DBs:** `smart_gym_manager` and `smart_gym_manager_test`.
3. **Configure `.env` & `.env.test`** from `.env.example` / `.env.test.example` (keep `INTEGRATION_ENABLED=false`).
4. **Run bootstrap → migrate (`001`–`008`) → finalize** on both dev & test DBs (`docs/DATABASE_BOOTSTRAP.md`):
   ```powershell
   npm run db:bootstrap
   npm run db:migrate
   npm run db:finalize
   ```
5. **Run verification:**
   ```powershell
   npm run env:check
   npm run test:unit
   npm run test:integration
   npx playwright install chromium
   npm run test:e2e
   ```
   *(Note: `npm run test:e2e` loads `.env.test` before starting Next.js and supplies `DATABASE_URL_APP`, `DATABASE_URL_AUTH`, and `DATABASE_URL_PROVISION` strictly server-side while blanking `ADMIN`, `MIGRATOR`, and `WORKER`.)*
6. **Run full-fidelity disposable backup & restore drill** (do **not** use `--no-owner --no-privileges`): `docs/BACKUP_AND_RESTORE.md`.
7. **Start locally:** `npm run dev` and (second terminal) `npx tsx src/worker-main.ts`.

## Separate Commercial Qualification
- Free commercial hosting remains unresolved (`docs/DEPLOYMENT_FEASIBILITY.md`).
- DPDP Act 2023 privacy/retention review & final owner/reviewer sign-off before live customer launch.
