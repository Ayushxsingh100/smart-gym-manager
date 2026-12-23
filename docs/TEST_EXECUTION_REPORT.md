# Test Execution Report — Smart Gym Manager V1 (Updated 2026-12-23)

| Command | Exit Code | Passed | Failed | Skipped | Notes |
|---|---|---|---|---|---|
| `npm audit` | 0 | 0 vulns | 0 | 0 | All critical/high/moderate resolved via `next@16.5.3` & `vitest@5.1.2` |
| `npm audit --omit=dev` | 0 | 0 vulns | 0 | 0 | Zero runtime advisories |
| `npm run typecheck` | 0 | All files | 0 | 0 | Zero TS errors |
| `npm run test:unit` | 0 | **49 / 49** (12 files) | 0 | 0 | Includes `tests/unit/idempotency.test.ts` (4 tests) |
| `npm run build` | 0 | **33 / 33** routes/pages | 0 | 0 | Next.js 16.5.3 (Turbopack) |
| `npm run test:integration` | — | 0 | 0 | Blocked | PostgreSQL not installed locally (ready for PG 16.16 re-run) |
| `npm run test:e2e` | — | 0 | 0 | Blocked | Requires PostgreSQL `_test` DB (`playwright.config.ts` covers 360/390/768/1280px) |
| `pg_dump` / `pg_restore` drill | — | 0 | 0 | Blocked | PostgreSQL CLI not installed locally |
