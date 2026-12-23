# GymNiti

<p align="left">
  <img src="public/logo/gymniti-mark.svg" alt="GymNiti logo" width="48" height="48" />
</p>

**Simple, independent, mobile-first commercial gym management and automation application for local gym owners in India.**

- **Brand:** GymNiti *(previously Smart Gym Manager)*
- **Stack:** Next.js App Router, TypeScript, PostgreSQL 15+ (`FORCE RLS`), native persistent background jobs
- **Expenditure:** **₹0** (no payment gateways, POS, paid APIs, AI models, n8n, or unauthorized hosting)
- **Integration Boundary:** Standalone V1 (`INTEGRATION_ENABLED=false` enforced in code and DB)

---

## Local Setup Instructions (PostgreSQL 16)

1. **Install dependencies:**
   ```powershell
   npm install
   ```
2. **Create isolated databases** (`smart_gym_manager` and `smart_gym_manager_test`), copy `.env.example` → `.env` and `.env.test.example` → `.env.test`, and set local passwords.
3. **Bootstrap, migrate (`001`–`008`), and finalize:**
   ```powershell
   npm run db:bootstrap
   npm run db:migrate
   npm run db:finalize
   ```
4. **Provision your first gym & owner (Q-01 CLI):**
   ```powershell
   npm run cli:provision -- create-gym --gym "Iron Hub" --owner "Rahul" --email "owner@ironhub.in"
   ```
   Open the printed single-use `/setup-password?token=...` URL to set the owner password.
5. **Run web app and background worker** (two terminals):
   ```powershell
   npm run dev
   npx tsx src/worker-main.ts
   ```
6. **Verify locally:**
   ```powershell
   npm run env:check
   npm run typecheck
   npm run test:unit
   npm run build
   npm run test:integration
   npm run test:e2e
   ```

## UI & Brand Assets
- Logo assets: `public/logo/` (`gymniti-mark.svg`, `gymniti-mark-on-dark.svg`, `gymniti-mark-one-colour.svg`, `gymniti-app-icon.svg`, `gymniti-app-icon.png`, `gymniti-mark.png`)
- App icons: `src/app/icon.svg`, `src/app/apple-icon.png`
- Shared stylesheet: `src/app/globals.css`
- Reusable components: `src/components/AppShell.tsx`, `src/components/GymNitiIcons.tsx`, `src/components/GymNitiPlates.tsx`, `src/components/Sheets.tsx`

## Key Documentation
- [Database Bootstrap](docs/DATABASE_BOOTSTRAP.md)
- [Backup & Restore](docs/BACKUP_AND_RESTORE.md)
- [Final Release Qualification](docs/FINAL_RELEASE_QUALIFICATION.md)
- [Owner Final Checklist](docs/OWNER_FINAL_CHECKLIST.md)
- [Test Execution Report](docs/TEST_EXECUTION_REPORT.md)
