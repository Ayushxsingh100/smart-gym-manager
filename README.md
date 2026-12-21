# Smart Gym Manager

**Independent, lightweight, mobile-first commercial gym management and automation application for local gym owners in India.**

> **Project Status:** V1 codebase implemented locally (overnight autonomous session complete). `tsc --noEmit`: 0 errors | Unit tests: 38/38 passed | `next build`: 34/34 routes built.  
> **Verification Gap:** Live PostgreSQL migrations, DB/RLS integration tests, Playwright E2E, and backup/restore drills are **NOT yet executed** because PostgreSQL is not installed on this machine.  
> **Not Production-Ready Yet:** See [OVERNIGHT_FINAL_REPORT.md](docs/OVERNIGHT_FINAL_REPORT.md) and [SECURITY_AUDIT.md](docs/SECURITY_AUDIT.md).

---

## Local Setup Instructions (Once PostgreSQL 15+ Is Installed)

1. **Install dependencies** (already installed in this repo):
   ```powershell
   npm install
   ```
2. **Create a local PostgreSQL 15+ database** (`smart_gym_manager`) and copy `.env.example` to `.env`, replacing the placeholder passwords for `DATABASE_URL_MIGRATOR`, `DATABASE_URL_APP`, `DATABASE_URL_AUTH`, `DATABASE_URL_WORKER`, and `DATABASE_URL_PROVISION`.
3. **Run forward-only SQL migrations:**
   ```powershell
   npm run db:migrate
   ```
   *(Applies `001_initial_schema.sql` and `002_roles_and_rls.sql`, then set passwords for roles `sgm_app`, `sgm_auth`, `sgm_worker`, and `sgm_provision`.)*
4. **Provision your first gym & owner (Q-01 CLI):**
   ```powershell
   npm run cli:provision -- create-gym --gym "Iron Hub" --owner "Rahul" --email "owner@ironhub.in"
   ```
   Open the printed single-use `/setup-password?token=...` URL to set the owner password.
5. **Run the web app and native background worker** (two terminals):
   ```powershell
   npm run dev
   npx tsx src/worker-main.ts
   ```
6. **Verify locally:**
   ```powershell
   npm run typecheck
   npm run test:unit
   npm run build
   ```

---

## Architecture & Scope Summary
- **Stack:** Next.js 15.5 (App Router), TypeScript, Tailwind CSS 4, PostgreSQL 15+ (`btree_gist`, `FORCE RLS`), native persistent background jobs (no n8n).
- **Standalone V1:** Zero payment gateways, zero POS, zero paid APIs, zero AI models, zero live SmartDukaan integration (`INTEGRATION_ENABLED=false` + DB guard `chk_v1_standalone_only`).
- **Manual WhatsApp:** Prepares personalized `https://wa.me/<digits>?text=...` links; owner presses Send manually; system never fakes delivery status.
- **Zero-Cost Development:** All 16 direct deps use permissive licenses (MIT / Apache-2.0 / ISC). Public commercial deployment research is in [DEPLOYMENT_FEASIBILITY.md](docs/DEPLOYMENT_FEASIBILITY.md).

## Key Documentation
- [OVERNIGHT_FINAL_REPORT.md](docs/OVERNIGHT_FINAL_REPORT.md) — Executive morning handover (all 20 required sections)
- [OVERNIGHT_PROGRESS.md](docs/OVERNIGHT_PROGRESS.md) — Stage-by-stage progress tracker
- [FINAL_REQUIREMENTS_AUDIT.md](docs/FINAL_REQUIREMENTS_AUDIT.md) — FR-01–FR-32 status audit
- [TEST_EXECUTION_REPORT.md](docs/TEST_EXECUTION_REPORT.md) — Actual executed test results & blockers
- [SECURITY_AUDIT.md](docs/SECURITY_AUDIT.md) — Static security review, `npm audit`, license findings
- [DEPLOYMENT_FEASIBILITY.md](docs/DEPLOYMENT_FEASIBILITY.md) — Official-doc zero-cost hosting research
- [DATABASE_DESIGN.md](docs/DATABASE_DESIGN.md) | [AUTOMATION_DESIGN.md](docs/AUTOMATION_DESIGN.md) | [SECURITY_MODEL.md](docs/SECURITY_MODEL.md)
