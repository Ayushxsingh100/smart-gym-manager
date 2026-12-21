# Phase 1 Implementation & Verification Report — Smart Gym Manager

- **Date:** 2026-12-22
- **Phase:** Phase 1 — Foundation, Auth, RLS Migrations & Gym Setup
- **Status:** Implemented locally — **STOPPED, awaiting independent review & PostgreSQL integration test execution**
- **Budget Used:** **₹0** (all dependencies free/open-source; no paid APIs, hosting, or services)

---

## 1. Environment Check

- **OS:** Windows (`e:\Gym Owner Project`, separate Git repository initialized on branch `main`)
- **Node.js:** `v24.14.0`
- **npm:** `11.18.0`
- **Git:** `2.53.0.windows.2`
- **Local PostgreSQL (`psql` / service):** **NOT installed** on this machine
- **Docker:** **NOT installed** on this machine
- **SmartDukaan repository:** Not present and **not modified**

---

## 2. Files Implemented in Phase 1

### Repository & Config
- `.gitignore`, `.env.example`, `package.json`, `package-lock.json`, `tsconfig.json`, `next.config.ts`, `postcss.config.mjs`, `vitest.config.ts`

### Database Migrations (Written — **NOT YET executed against live PostgreSQL**)
- `db/migrations/001_initial_schema.sql` — `btree_gist`, all 16 tables, composite same-gym FKs, `EXCLUDE` overlap guard, `UNIQUE (gym_id, previous_membership_id)`, `UNIQUE (gym_id, renewal_idempotency_key)`, standalone DB checks (`chk_v1_standalone_only`, `chk_v1_fee_standalone_authority`, `chk_v1_payment_standalone_authority`), append-only `payment_records` trigger, `v_memberships_effective` view.
- `db/migrations/002_roles_and_rls.sql` — 4 least-privilege runtime roles (`sgm_app` `NOBYPASSRLS`, `sgm_auth`, `sgm_worker`, `sgm_provision`), `current_gym_id()` fail-closed helper, `FORCE ROW LEVEL SECURITY` default-deny policies across all 13 tenant tables, narrow `SECURITY DEFINER` auth lookup functions.

### Core Libraries & Integration Boundary
- `src/lib/dates.ts` — Pure calendar date math, inclusive expiry (`2026-12-21` + 30d = `2027-01-19`), `Asia/Kolkata` timezone business date, dynamic effective lifecycle (`scheduled` / `active` / `expiring` / `expired` / `completed`), early renewal helper.
- `src/lib/money.ts` — Exact `BIGINT` paise helpers, safe decimal-string JSON serialization, rupee-to-paise parsing without floats, INR formatting, fee status computation (including zero-price plans).
- `src/lib/phone.ts` — Q-05 normalization (`+91` Indian mobile, explicit international E.164 preserved, ambiguous rejected, `wa.me` link builder).
- `src/lib/image-check.ts` — Magic-byte validation for PNG/JPEG/WEBP ≤ 256 KB, SVG/HTML rejection, Content-Type mismatch rejection.
- `src/lib/validation.ts` — Zod schemas for login, setup/reset password, and gym update.
- `src/lib/db.ts` — Role-separated PostgreSQL pools + `withTenantTx()` using transaction-local `set_config('app.current_gym_id', $1, true)`.
- `src/integration/types.ts`, `src/integration/standalone.ts`, `src/integration/smartdukaan.ts` — Standalone active adapter + disabled SmartDukaan stub (`INTEGRATION_ENABLED=false`).

### Authentication, Operator CLI & Gym Setup (FR-01–FR-04)
- `src/modules/auth/password.ts` — Async `node:crypto` `scrypt` (default `N=32768, r=8, p=3`, explicitly rejects weak `N=16384, r=8, p=1`), versioned hash string, ≥16-byte random salt, `timingSafeEqual`, bounded concurrency semaphore.
- `src/modules/auth/tokens.ts`, `src/modules/auth/csrf.ts`, `src/modules/auth/session.ts`, `src/modules/auth/rate-limit.ts`
- `src/scripts/migrate.ts` — Forward-only migration runner.
- `src/scripts/provision-gym.ts` — Operator CLI for creating gyms + single-use `initial_setup` tokens and issuing `operator_reset` tokens (Q-01; stores SHA-256 hash only).
- API Routes: `/api/v1/health`, `/api/v1/auth/login`, `/api/v1/auth/logout`, `/api/v1/auth/me`, `/api/v1/auth/setup-password`, `/api/v1/auth/reset-password`, `/api/v1/gym`, `/api/v1/gym/logo`.
- Mobile-First UI Pages: `/`, `/login`, `/setup-password`, `/reset-password`, `/setup`.

### Tests Implemented & Executed
- `tests/unit/dates.test.ts` (7 tests)
- `tests/unit/money.test.ts` (4 tests)
- `tests/unit/phone.test.ts` (4 tests)
- `tests/unit/image-check.test.ts` (5 tests)
- `tests/unit/password.test.ts` (3 tests)
- `tests/unit/integration.test.ts` (2 tests)
- `tests/unit/csrf.test.ts` (4 tests)

---

## 3. Actual Verification Results

| Check | Command | Result |
|---|---|---|
| TypeScript check | `npm run typecheck` (`tsc --noEmit`) | **PASS** (0 errors) |
| Unit tests | `npm run test:unit` (`vitest run tests/unit`) | **PASS** — 7 / 7 test files, **29 / 29 tests passed** in 1.96s (async `scrypt` test: 662ms) |
| Production build | `npm run build` (`next build`, Next.js 15.5.31) | **PASS** — exit code 0, all 16 routes/pages built cleanly |
| PostgreSQL migration apply | `npm run db:migrate` | **NOT EXECUTED** (PostgreSQL not installed locally) |
| DB / RLS / composite FK / API integration tests | `npm run test:integration` | **NOT EXECUTED** (no live PostgreSQL instance available) |

---

## 4. Actual Direct Dependency Versions & Transitive License Audit

### Direct Dependencies Installed (All Permissive, ₹0)
- `next`: `15.5.31` (MIT)
- `react`: `19.3.1` (MIT)
- `react-dom`: `19.3.1` (MIT)
- `pg`: `8.23.1` (MIT)
- `zod`: `3.25.76` (MIT)
- `lucide-react`: `0.511.0` (ISC)
- `tailwindcss`: `4.3.5` (MIT)
- `@tailwindcss/postcss`: `4.3.5` (MIT)
- `postcss`: `8.5.35` (MIT)
- `typescript`: `5.9.3` (Apache-2.0)
- `tsx`: `4.23.16` (MIT)
- `vitest`: `3.2.7` (MIT)
- `@types/node`: `22.20.8` (MIT), `@types/pg`: `8.23.1` (MIT), `@types/react`: `19.3.4` (MIT), `@types/react-dom`: `19.3.0` (MIT)

### Transitive `package-lock.json` License Scan (221 entries)
- `MIT`: 167 | `Apache-2.0`: 17 | `MPL-2.0`: 12 | `ISC`: 6 | `0BSD`: 2 | `CC-BY-4.0`: 1 | `BlueOak-1.0.0`: 1 | `BSD-3-Clause`: 1
- **GPL / AGPL / SSPL / BUSL:** **0 packages**
- **Flagged optional transitive packages (`LGPL-3.0-or-later`):** 14 `@img/sharp-*` packages (optionally referenced by `next` for server-side image optimization; dynamically linked libvips, not used by `/api/v1/gym/logo`). Documented for reviewer awareness.

### `npm audit` Findings (Reported Honestly — NOT Ignored)
- Total advisories: **6** (`moderate: 2`, `high: 2`, `critical: 2`)
- High / Critical:
  - `zod`: high (direct dependency)
  - `vitest`: critical (direct **dev** dependency)
  - `tinypool`: critical (transitive **dev** dependency via `vitest`)
  - `postcss`: high (transitive build/dev dependency)
- **Action needed:** Review advisories and apply safe patched versions (without breaking major upgrades blindly) during Phase 1 follow-up / before Phase 2.

---

## 5. Early Zero-Cost Deployment Feasibility Checkpoint (Q-06)

Key technical requirements verified against the Phase 1 implementation that any future ₹0 host **must** satisfy:
1. **PostgreSQL 15+** supporting `btree_gist` extension (for `EXCLUDE USING gist` overlap prevention).
2. Ability to create/use a **`NOBYPASSRLS`** runtime role (`sgm_app`) and **`FORCE ROW LEVEL SECURITY`** (some restricted serverless DB tiers alter superuser/role privileges — must be tested directly on the candidate host!).
3. Node.js runtime with enough RAM for calibrated async `scrypt` (`N=32768, r=8, p=3` requires ~32 MiB per concurrent hash × `SCRYPT_MAX_CONCURRENCY=2` = ~64 MiB peak hashing overhead).
4. Reliable daily **08:00 `Asia/Kolkata`** trigger mechanism (always-on worker or free external cron calling a secret-authenticated endpoint).
5. Encrypted `pg_dump` backup support & commercial-use Terms of Service compatibility.

---

## 6. Remaining Gaps Before Closing Phase 1 Fully

1. Install local PostgreSQL 15+ (e.g., via `winget install PostgreSQL.PostgreSQL.16` or Docker Desktop), run `001_initial_schema.sql` & `002_roles_and_rls.sql`, and execute live integration tests for:
   - Default-deny RLS & pooled connection leak test (`sgm_app`)
   - Cross-gym composite FKs across all tables
   - `btree_gist` overlap exclusion & duplicate successor rejection
   - Standalone DB constraints & `payment_records` immutability trigger
   - End-to-end CLI provisioning → setup-password → login → gym update → logo upload → operator reset (revoking sessions)
2. Triage/patch the 6 `npm audit` findings (`zod`, `vitest`/`tinypool`, `postcss`).
3. Confirm reviewer sign-off on optional `@img/sharp-*` (`LGPL-3.0-or-later`) transitive entries.

---

## Stop Condition

**Stopped after Phase 1.** Do not proceed to Phase 2 until independent review feedback is received and the PostgreSQL integration-test gap is resolved.
