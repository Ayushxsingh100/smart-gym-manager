# Test Strategy — Smart Gym Manager (Phase 0.1)

> **Status:** Planning document only. **No tests have been implemented or executed.**

---

## 1. Testing Pyramid & Tooling
- **Unit (`vitest`):** Inclusive date/period math, `phone_e164` normalization, `BIGINT` paise formatting & string JSON serialization, CSV escaping, WhatsApp URL encoding, latest-missed milestone selection, async `scrypt` versioned hash/concurrency cap, image magic-byte validation.
- **Integration (`vitest` + PostgreSQL 15+ with `btree_gist` & `sgm_app` role):** Composite FKs, `EXCLUDE` overlap guard, RLS default-deny & pooled connection leak test, payment reversals & opening-balance exclusion, renewal idempotency, fenced job leases.
- **E2E (`@playwright/test`):** Mobile-first `360×800` and desktop `1280×720` owner journeys.
- **Security & Restore Drills:** Cross-tenant IDOR, CSRF Origin check, login rate limit/lockout, encrypted `pg_dump` → scratch restore.

---

## 2. Phase 0.1 Added Acceptance Test Cases

### 2.1 Scheduled Membership Lifecycle & Overlap Guards
- Early renewal on `2027-01-10` for `M1` (`2026-12-21` to `2027-01-19`):
  - `M1` remains effectively `active`/`expiring` through `2027-01-19` inclusive.
  - `M2` starts `2027-01-20`, ends `2027-02-18`, effective status = `scheduled`.
  - On `2027-01-20`, `M1` becomes `completed` (NOT `expired`) and `M2` becomes `active` dynamically even before the morning worker runs.
  - Obsolete `pending`/`whatsapp_opened` reminders on `M1` are cancelled (`cancelled_renewed`).
- Repeated early renewal request with the **same** `renewal_idempotency_key` returns existing `M2` (zero duplicate future period).
- Repeated early renewal request with a **different** key while `M2` is already `scheduled` returns `409 Conflict` (no stacking beyond one scheduled period in V1).
- Direct SQL insert of an overlapping `daterange(start_date, end_date, '[]')` for the same `(gym_id, member_id)` fails with exclusion violation.
- Direct SQL insert of a second renewal referencing the same `previous_membership_id` fails with unique violation.

### 2.2 Financial Integrity, Opening Balances & Reversals
- **Zero-price plan (`price_paise = 0`):** Creates `fee_obligations` with `amount_due_paise = 0`, `amount_paid_paise = 0`, `status = 'paid'`.
- **Opening balance exclusion (Q-02):** CSV import with opening paid amount creates `entry_type = 'opening_balance'`; reduces `outstanding_paise`, **does NOT** appear in daily or monthly new collections.
- **Reversal audit (FR-13/FR-16):** Reversing a mistaken `manual_payment` inserts a negative `entry_type = 'reversal'` linked via `reverses_payment_id` with mandatory reason; original row remains untouched; attempting to reverse the same payment twice fails with unique violation; reversing an `opening_balance` does NOT reduce new collections.
- **Deferred-fee exception (Q-03 / FR-15):** Renewal defaults to requiring full fee; deferred renewal fails without `deferred_fee_approved = true` and non-empty `deferred_fee_note`; when approved, records accurate outstanding balance and audit entry.
- **JSON `BIGINT` safety:** API returns `*_paise` as decimal strings (`"150000"`); values exceeding `Number.MAX_SAFE_INTEGER` preserve exact precision.
- **Concurrent payment race:** Two simultaneous ₹1,000 payments on ₹1,500 due → one commits, one rejects cleanly under `FOR UPDATE`.
- **Composite FK integrity:** Inserting a `payment_records` row where `member_id` does not match the `fee_obligations`/`memberships` owner fails at DB level; cross-gym `recorded_by_user_id`, `completed_by_user_id`, `renewed_by_user_id`, `sessions.user_id`, or `audit_logs.actor_user_id` fails at DB level.
- **Standalone authority DB guard:** Attempting to insert `operating_mode = 'integrated'` or `authority_source = 'smartdukaan'` fails at DB level in V1.

### 2.3 RLS, Auth, Image & Security Tests
- **Default-deny RLS:** Querying `members` as `sgm_app` without `app.current_gym_id` returns 0 rows.
- **Pooled connection leak test:** Transaction A sets `app.current_gym_id = gymA` and commits; next transaction on the *same* pooled connection with no context returns 0 rows; Transaction B with `gymB` sees only Gym B rows.
- **Initial setup & reset tokens (Q-01):** Single-use token succeeds once, fails on replay, fails after expiry; reset revokes all active sessions.
- **Async `scrypt` & concurrency (Q-07):** Versioned hash string verified via `timingSafeEqual`; burst of logins respects bounded concurrency semaphore without blocking event loop.
- **CSRF check:** State-changing request with mismatched `Origin` header is rejected (`403`).
- **Image magic-byte check:** Fake `.png` containing SVG/HTML bytes with `Content-Type: image/png` is rejected.
- **Phone normalization (Q-05):** `9876543210` → `+919876543210`; `+447700900123` → preserved; `12345` or ambiguous input → rejected; `wa.me` uses digits only without `+`.

### 2.4 Fenced Background Jobs & Report Honesty
- **Stale worker fencing:** Worker A claims job (`fence_token = 1`, `lease_token = T1`) and stalls past lease expiry. Worker B reclaims (`fence_token = 2`, `lease_token = T2`) and completes. Worker A wakes and attempts completion with `(T1, 1)` → `rowCount = 0`, rolls back transaction, logs `lease_lost`.
- **Latest missed reminder catch-up (Q-04):** Member at `D+1` with zero prior tasks gets **only** the latest missed milestone (marked `is_catchup = true`), never flooded with `D-7` + `D-2` + `D0`.
- **Report honesty:** Scheduled morning run saves `capture_mode = 'scheduled_snapshot'`; late recovery saves `'delayed_catchup'`; retroactive rebuild saves `'reconstructed'`.
