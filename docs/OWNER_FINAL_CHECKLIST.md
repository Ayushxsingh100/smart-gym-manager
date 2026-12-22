# Smart Gym Manager V1.0 — Revised Owner Final Checklist (Strictly ₹0)

> **External API Keys Required:** **NONE.** No paid APIs, AI keys, payment gateway keys, SMS keys, WhatsApp API keys, or SmartDukaan credentials are required for V1.0.  
> **Hosting Policy:** Paid hosting is **NOT** part of the approved ₹0 plan. Any future paid hosting requires separate explicit product-owner approval.

---

## 1. Required Local Setup (Mandatory, ₹0)
- **MAN-A1:** Install PostgreSQL 16 locally (`winget install --id PostgreSQL.PostgreSQL.16 --source winget` in Admin PowerShell, or https://www.postgresql.org/download/windows/).
- **MAN-A2:** Create isolated dev and test databases:
  ```powershell
  psql -U postgres -c "CREATE DATABASE smart_gym_manager;"
  psql -U postgres -c "CREATE DATABASE smart_gym_manager_test;"
  ```
- **MAN-A3:** Copy `.env.example` → `.env` and `.env.test.example` → `.env.test`. Replace placeholder passwords (`CHANGE_ME`). Keep `INTEGRATION_ENABLED=false`.
- **MAN-A4:** Bootstrap roles & run migrations `001`–`005` on **both** dev and test DBs (see `docs/DATABASE_BOOTSTRAP.md`):
  ```powershell
  npm run db:bootstrap
  npm run db:migrate
  ```
  Verify `npm run env:check` reports `Status: OK`.

## 2. Required Verification (Mandatory Before Pilot, ₹0)
- **MAN-B1:** Run `npm run test:integration` (automatically loads `.env.test` and refuses non-`_test` DBs). Verify all tests pass including `D-7`/`D-2`/`D0`/`D+3`/`D+5` automation (`sgm_worker` INSERT grant), chained `daily_business_summary`, and failed-login rate limiting (`blocked_until::timestamptz`).
- **MAN-B2:** Run Playwright E2E suite (optional install: `npm install -D @playwright/test && npx playwright install chromium`), start app + `worker-main.ts`, and run `npm run test:e2e`.
- **MAN-B3:** Run disposable `pg_dump` / `pg_restore` drill per `docs/BACKUP_AND_RESTORE.md`.

## 3. Optional Zero-Cost Hosting Qualification (₹0 Only — Currently Unresolved)
- No single verified ₹0 always-on, commercial-TOS-compliant, backup-capable public host exists today (see `docs/DEPLOYMENT_FEASIBILITY.md`).
- Keep Smart Gym Manager running locally during zero-cost pilot/testing unless an eligible ₹0 commercial host is verified.

## 4. Commercial Release Approval
- Review residual `npm audit` findings (`next@15.5.31` mod + transitive `postcss` high; dev-only `vitest@3.2.7` / `tinypool` crit).
- Complete DPDP Act 2023 privacy/retention review for customer records.
- Obtain independent reviewer & product-owner final approval before commercial launch.
