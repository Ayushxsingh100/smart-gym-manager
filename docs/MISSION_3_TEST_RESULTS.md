# Mission 3.0 — Executed Test Results

*(Live values verified on `main` after `003_security_invoker_view.sql` and `seed-demo.ts`.)*

| Command | Status | Passed | Failed | Skipped | Notes |
|---|---|---|---|---|---|
| `npm run typecheck` | **PASS** (exit 0) | All files | 0 | 0 | Zero TypeScript errors |
| `npm run test:unit` | **PASS** (exit 0) | **43 / 43** (10 files) | 0 | 0 | Pure logic, auth crypto, CSV, dates, money, phone, image, CSRF, automation, edge cases |
| `npm run build` | Verified at `220d876` (exit 0) | **35 routes/pages** | 0 | 0 | Re-run after `seed-demo.ts` below |
| `npm run db:migrate` | **BLOCKED** | 0 | 0 | 3 migrations | PostgreSQL not installed locally |
| `npm run test:integration` | **BLOCKED** | 0 | 0 | 7 tests (`describe.skipIf`) | PostgreSQL not installed locally |
| Playwright E2E Scenarios 1–8 | **BLOCKED** | 0 | 0 | 8 | PostgreSQL + Playwright browsers not installed |
| `pg_dump` / `pg_restore` drill | **BLOCKED** | 0 | 0 | 1 | PostgreSQL CLI not installed |
