# Security & Reliability Audit — Smart Gym Manager (Stage I)

> **Date:** 2026-12-22  
> **Scope:** Static code review + dependency audit + license audit.  
> **Notice:** This is an internal engineering audit—**NOT** a third-party penetration test or production security certification.

---

## 1. Control-by-Control Audit

| Control | Status | Evidence / Notes |
|---|---|---|
| Authentication & password hashing | Implemented (Unit verified) | Async `node:crypto` `scrypt` (`N=32768, r=8, p=3`), rejects weak `N=16384,r=8,p=1`, random 16-byte salt, `timingSafeEqual`, bounded concurrency semaphore (`src/modules/auth/password.ts`). |
| Provisioning & password reset | Implemented (DB unverified) | Operator CLI `provision-gym.ts` creates SHA-256 hashed single-use expiring tokens; reset revokes all active sessions. Never logs plaintext passwords or raw tokens. |
| Sessions & cookies | Implemented (DB unverified) | 32-byte random opaque token, SHA-256 hash stored in DB, `HttpOnly`, `Secure` (prod), `SameSite=Lax`, `__Host-` prefix in prod (`src/modules/auth/session.ts`). |
| CSRF protection | Implemented (Unit verified) | `verifyCsrfOrigin()` enforces Origin/Host match on all mutations + JSON Content-Type check (`src/modules/auth/csrf.ts`, `src/lib/api-guard.ts`). |
| Tenant isolation (RLS + composite FKs) | Implemented (DB unverified) | `sgm_app` (`NOBYPASSRLS`), `FORCE RLS` default-deny policies, `withTenantTx()` using transaction-local `set_config('app.current_gym_id', $1, true)`, composite same-gym FKs in `001_initial_schema.sql` & `002_roles_and_rls.sql`. |
| SQL injection prevention | Verified statically | 100% parameterized queries (`$1`, `$2`, ...); zero string interpolation of user input. |
| XSS & file upload safety | Implemented (Unit verified) | React escaping, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, magic-byte image validation (PNG/JPEG/WEBP ≤ 256 KB, rejects SVG/HTML & MIME mismatch). |
| CSV formula-injection prevention | Implemented (Unit verified) | `escapeCsvCell()` prefixes leading `=`, `+`, `-`, `@`, `\t`, `\r` with `'`. |
| Financial integrity & reversals | Implemented (DB unverified) | `BIGINT` paise serialized as JSON strings; append-only `payment_records` trigger blocks `UPDATE`/`DELETE`; exact full reversal only; blocks reversing a reversal; `opening_balance` excluded from collections. |
| Race conditions & automation fencing | Implemented (DB unverified) | `FOR UPDATE` row locks on fees/renewals; `EXCLUDE USING gist` overlap guard; `renewal_idempotency_key`; fenced `lease_token` + `fence_token` on `background_jobs`. |
| Rate limiting | Implemented (DB unverified) | DB-backed `login_rate_limits` + per-user `failed_login_count` / `locked_until`. |
| Hardcoded secrets / `.env` committed | Clean | `.env` gitignored; `.env.example` contains placeholders only. |
| Payment gateway / POS / live SmartDukaan | Absent (Compliant) | Zero payment/POS code; `INTEGRATION_ENABLED=false`; `chk_v1_standalone_only` DB guard; SmartDukaan stub throws `IntegrationDisabledError`. |
| Unofficial WhatsApp automation | Absent (Compliant) | Manual `https://wa.me/<digits>?text=...` links only; status never claims delivery (`whatsapp_opened` only). |

---

## 2. Dependency Security Audit (`npm audit`)

- **`npm audit --omit=dev` (runtime only):** `3` advisories (`1` moderate, `2` high, `0` critical)
  - `next@15.5.31` (moderate, via `postcss`) — fix requires semver major `next@16.5.3`.
  - `postcss` (high, transitive inside `next`) — **mitigated in practice** because app does not compile untrusted user CSS.
  - `zod@3.25.76` (high, `GHSA-mrhx-c7xc-m3w5`: memory exhaustion on oversized constrained collections) — fix requires semver major `zod@4.6.7`. Request body sizes and string lengths are bounded; schedule planned Zod v4 migration before commercial launch.
- **`npm audit` (including dev deps):** `6` total (`2` moderate, `2` high, `2` critical)
  - `vitest@3.2.7` (critical, dev-only), `tinypool` (critical, dev-only), `@vitest/mocker` (moderate, dev-only) — fix requires semver major `vitest@5.1.2`. Never bundled in production runtime.
- **No blind `npm audit fix --force` was executed**, preserving build/API stability.

---

## 3. Dependency License Summary (`package-lock.json`, 221 entries)
- Permissive licenses: `MIT` (167), `Apache-2.0` (17), `MPL-2.0` (12), `ISC` (6), `0BSD` (2), `CC-BY-4.0` (1), `BlueOak-1.0.0` (1), `BSD-3-Clause` (1).
- **GPL / AGPL / SSPL / BUSL:** `0`.
- **Optional transitive `LGPL-3.0-or-later`:** 14 `@img/sharp-*` packages pulled optionally by `next` (dynamically linked libvips; unused by `/api/v1/gym/logo`). Verify compliance if distributing compiled binaries/containers commercially.

---

## 4. Backup & Restore Procedure (Disposable DB Drill Pending Postgres)

```bash
# Daily encrypted backup (recommended cron on Linux host)
pg_dump --format=custom "$DATABASE_URL_MIGRATOR" > sgm_$(date +%F).dump
# Encrypt with age/gpg before storing off-host (never commit to Git)

# Restore verification drill into a disposable database
createdb sgm_restore_test
pg_restore --clean --if-exists -d sgm_restore_test sgm_YYYY-MM-DD.dump
```
*Restore drill was **NOT** executed during this session because PostgreSQL is not installed locally.*
