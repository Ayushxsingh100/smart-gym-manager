# Test Execution Report — Smart Gym Manager V1 (Overnight Session)

- **Date:** 2026-12-22
- **Environment:** Windows, Node.js `v24.14.0`, npm `11.18.0`, PostgreSQL **NOT installed**

---

## 1. Executed Checks & Actual Results

| Check | Command | Result | Details |
|---|---|---|---|
| TypeScript static check | `npm run typecheck` | **PASS** | 0 errors (`tsc --noEmit`) |
| Unit tests | `npm run test:unit` | **PASS** | **9 / 9 test files, 38 / 38 tests passed** in 2.39s |
| Production build | `npm run build` | **PASS** | Exit code 0; Next.js 15.5.31 built **34 / 34** static/dynamic routes |
| Dependency audit (runtime) | `npm audit --omit=dev --json` | **WARNINGS** | 3 advisories (1 moderate, 2 high, 0 critical) — see `SECURITY_AUDIT.md` |
| Dependency audit (all) | `npm audit --json` | **WARNINGS** | 6 advisories (2 moderate, 2 high, 2 critical dev-only) |
| Live PostgreSQL migrations | `npm run db:migrate` | **BLOCKED** | Local PostgreSQL not installed (no admin install authorized) |
| DB / RLS / concurrency integration tests | `npm run test:integration` | **BLOCKED** | No live PostgreSQL instance available |
| Playwright E2E Scenarios 1–8 & screenshots | — | **BLOCKED** | Requires live PostgreSQL + Playwright browsers |
| Backup & disposable DB restore drill | `pg_dump` / `pg_restore` | **BLOCKED** | Requires local PostgreSQL CLI tools |

---

## 2. Unit Test Breakdown (38 / 38 Passed)

- `tests/unit/dates.test.ts` — 7 passed (`Dec 21 + 30d = Jan 19`, 1-day, leap year, early renewal, IST boundary, `scheduled`/`active`/`expiring`/`expired`/`completed`, invalid date rejection)
- `tests/unit/money.test.ts` — 4 passed (rupee-to-paise without floats, `BIGINT > MAX_SAFE_INTEGER` string serialization, fee status incl. zero-price plans, INR formatting)
- `tests/unit/phone.test.ts` — 4 passed (Indian `+91`, explicit international E.164 preserved, ambiguous rejected, `wa.me` encoding without `+`)
- `tests/unit/image-check.test.ts` — 5 passed (PNG/JPEG magic bytes, fake SVG-as-PNG rejected, MIME mismatch rejected, >256 KB rejected)
- `tests/unit/password.test.ts` — 3 passed (default `N=32768,r=8,p=3`, rejects weak `16384/8/1`, async versioned hash & verify under bounded concurrency in 939ms)
- `tests/unit/integration.test.ts` — 2 passed (standalone allowed, SmartDukaan stub throws `IntegrationDisabledError`)
- `tests/unit/csrf.test.ts` — 4 passed (GET allowed, missing/mismatched Origin rejected, matching Origin allowed)
- `tests/unit/csv.test.ts` — 4 passed (formula-injection escaping, UTF-8 BOM, quoted CSV parsing, dry-run preview with duplicates/opening balances/overpayment/unknown plan)
- `tests/unit/automation.test.ts` — 5 passed (exact D-7/D-2/D0/D+3/D+5 milestones, Q-04 latest-missed-milestone catch-up, deterministic WhatsApp message, honest `capture_mode`, bounded retry backoff)

---

## 3. Known Test Failures
- **0 failing executed tests.**
- **Blocked (NOT passed, NOT claimed passed):** All live PostgreSQL integration tests, Playwright E2E scenarios 1–8, visual screenshots, and `pg_dump`/`pg_restore` drill.
