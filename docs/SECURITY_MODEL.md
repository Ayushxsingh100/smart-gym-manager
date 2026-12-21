# Security Model — Smart Gym Manager (Phase 0.1)

> **Certification Status:** Production security certification is **PENDING**.

---

## 1. Least-Privilege PostgreSQL Role Separation

| Role | Privileges | Purpose | Can Bypass RLS? |
|---|---|---|---|
| `sgm_migrator` | DDL owner (tables, indexes, policies, extensions) | Migrations only; never used at runtime | N/A (owner) |
| `sgm_app` | `NOSUPERUSER`, `NOBYPASSRLS`, `NOCREATEDB`, `NOCREATEROLE`; CRUD on tenant tables | Runtime web app queries | **NO** |
| `sgm_auth` (or narrow `SECURITY DEFINER` fns) | Minimal execute/read strictly for pre-tenant email login, session token hash lookup, setup/reset token verification | Pre-authentication lookups only | Controlled fn only |
| `sgm_provision` | Insert/update gyms, users, `password_action_tokens`, audit logs | Operator CLI provisioning & resets | Controlled |
| `sgm_worker` | CRUD on `background_jobs` / `job_execution_logs` + tenant processing via explicit per-gym `SET LOCAL app.current_gym_id` | Background worker | **NO** (per-gym tx) |

### Pooled Connection Tenant-Context Safety
Every tenant-scoped query runs inside `withTenantTx(gymId, async (client) => { ... })`:
1. Acquire a single client from the pool.
2. Execute `BEGIN`.
3. Execute `SELECT set_config('app.current_gym_id', $1, true)` (**transaction-local**, `is_local = true`).
4. Run all queries on that **same client connection**.
5. Execute `COMMIT` (or `ROLLBACK` on error), automatically clearing `app.current_gym_id` before returning the connection to the pool.
- Default-deny RLS policies (`FORCE ROW LEVEL SECURITY`) return **zero rows** if `app.current_gym_id` is ever unset or blank.

---

## 2. Authentication, Provisioning, Reset & Password Hashing (Q-01, Q-07)

- **Provisioning (Q-01):** Manual operator CLI (`provision-gym.ts`) creates the gym + owner user (`password_hash = NULL`) and emits a **single-use, expiring** (e.g., 24h) `initial_setup` token (32 random bytes; only SHA-256 hash stored in `password_action_tokens`). Never store or log plaintext passwords or raw tokens.
- **Operator-assisted password reset:** Operator runs CLI to issue a single-use `operator_reset` token (short TTL, e.g., 1h). Completing reset sets the new `password_hash`, marks the token `used_at = NOW()`, and **revokes all active sessions** for that user.
- **Password hashing (Q-07):**
  - **Asynchronous** `node:crypto` `scrypt` (never `scryptSync`, so the event loop is never blocked).
  - **OWASP-aligned parameters** — do **NOT** default to `N=16384, r=8, p=1`. Calibrate against available host memory/hardware (e.g., `N=131072, r=8, p=1` [~128 MiB], `N=65536, r=8, p=2` [~64 MiB], or `N=32768, r=8, p=3` [~32 MiB]).
  - **Versioned hash string:** `scrypt$v=1$N=<N>,r=<r>,p=<p>$<salt_b64>$<hash_b64>`.
  - **Random salt:** ≥ 16 bytes per user via `crypto.randomBytes(16)`.
  - **Constant-time check:** `crypto.timingSafeEqual`.
  - **Bounded concurrency:** Semaphore capping simultaneous `scrypt` hashes (e.g., max 2–4 in flight) to prevent memory/CPU exhaustion DoS during login bursts.
- **No credential sharing:** Never encourage owners to share owner logins; staff accounts are deferred to post-V1 RBAC.

---

## 3. Sessions, Cookies & CSRF Protection

- **Opaque tokens:** 32 random bytes (`base64url`); store only SHA-256 `token_hash` in `sessions`.
- **Cookie flags:** `HttpOnly`, `Secure` (production HTTPS), `SameSite=Lax`, `Path=/`, `__Host-sgm_session` name in production.
- **Expiration & revocation:** Idle/absolute TTL (e.g., 7 days sliding / 14 days absolute). Logout and password reset immediately set `revoked_at = NOW()`.
- **CSRF protection:** `SameSite=Lax` cookies **plus** strict `Origin`/`Host` header verification on all state-changing routes (`POST`, `PATCH`, `DELETE`) and JSON-only `Content-Type` enforcement (no form-encoded mutations).

---

## 4. Safe Login Rate Limiting
- DB-backed `login_rate_limits` table (survives restarts/multiple workers) keying hashed IP + hashed email.
- Per-email temporary lockout (`locked_until`) after repeated failures (e.g., 5 failures → 15-minute cooldown).
- Generic login failure response (`"Invalid email or password"`) prevents account enumeration.

---

## 5. Input, Image, SQL, CSV & Financial Security

- **Parameterized SQL exclusively** (`$1`, `$2`). Zero interpolated user strings.
- **Actual image content validation (logo upload ≤ 256 KB):** Do **not** trust the client `Content-Type` header. Validate magic bytes (`PNG: 89 50 4E 47 0D 0A 1A 0A`, `JPEG: FF D8 FF`, `WEBP: RIFF....WEBP`), reject SVG/HTML/unknown headers, verify image dimensions within safe bounds, and serve with `X-Content-Type-Options: nosniff`.
- **CSV safety:** Dry-run preview before import commit; escape leading `=`, `+`, `-`, `@`, `\t`, `\r` on export.
- **WhatsApp deep link safety:** Strict `phone_e164` normalization (Q-05); strip `+` for `wa.me/<digits>`; `encodeURIComponent()` on `message_text`.
- **Financial immutability:** Append-only `payment_records` (`manual_payment`, `opening_balance`, `reversal`); never delete historical payment rows; `chk_v1_payment_standalone_authority` enforces standalone authority at DB level.
- **Sensitive data redaction:** Never log passwords, session tokens, setup/reset tokens, full phone lists, or raw CSV bodies in app logs or `audit_logs`.

---

## 6. Backups, Privacy & Data Retention

- **Secure backups:** Daily logical backups (`pg_dump --format=custom`) encrypted at rest (e.g., `age`/`gpg` or host-level encryption) with restricted read permissions; never store plaintext backups in public buckets or Git.
- **Restore verification:** Pre-launch and quarterly restore drill into an isolated scratch DB.
- **Privacy & data retention:**
  - Collect only operational fields required by gym owners (name, phone, plan, payment history, follow-up notes). No Aadhaar/PAN/biometrics/payment card data.
  - Provide owner-requested member archival (`is_archived`) and gym export (`CSV`) so gyms retain control of their data.
  - Define retention policy before commercial launch (default: retain active/historical records while gym account is active; securely purge backups/data per owner offboarding request and applicable Indian data-protection law, e.g., DPDP Act 2023 obligations — legal review pending before commercial launch).

---

## 7. Security Threat Matrix

| ID | Threat | Severity | Mitigation |
|---|---|---|---|
| **SEC-01** | Cross-tenant leak / pooled connection leak | Critical | `sgm_app` (`NOBYPASSRLS`), `FORCE RLS` default-deny, `set_config(..., true)` tx-local, composite FKs |
| **SEC-02** | Brute-force / credential stuffing | High | Async OWASP `scrypt` + bounded concurrency, DB rate limits, lockout, generic errors |
| **SEC-03** | Double-counted payment / renewal | High | Independent `renewal_idempotency_key` + payment `idempotency_key` + `FOR UPDATE` + `EXCLUDE` overlap guard |
| **SEC-04** | Malicious image / stored XSS | High | Magic-byte + format check (no SVG), `nosniff`, React escaping, CSP |
| **SEC-05** | CSV formula injection | Medium | Prefix `=`, `+`, `-`, `@`, `\t`, `\r` with `'` on export |
| **SEC-06** | Session hijack / CSRF | High | `__Host-` `HttpOnly` `Secure` `SameSite=Lax`, hashed tokens, Origin/Host check |
| **SEC-07** | Duplicate authoritative ledger | High | DB checks `chk_v1_standalone_only`, `chk_v1_fee_standalone_authority`, `chk_v1_payment_standalone_authority` |
| **SEC-08** | Sensitive data in logs / backups | High | Redaction rules; encrypted restricted backups; no plaintext tokens/passwords |
| **SEC-09** | Payment history tampering | High | Append-only `payment_records`, audited `reversal` entries only, no silent deletion |
| **SEC-10** | Event-loop DoS via `scrypt` burst | Medium | Async `scrypt` + bounded concurrency semaphore |
