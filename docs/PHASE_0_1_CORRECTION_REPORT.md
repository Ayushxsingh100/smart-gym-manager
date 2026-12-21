# Phase 0.1 — Independent Architecture Audit Correction Report

- **Date:** 2026-12-21
- **Prior Verdict:** CONDITIONAL PASS (84/100)
- **Current Status:** Corrections applied across Phase 0 documentation — **STOPPED, awaiting independent reviewer and product-owner approval before Phase 1**
- **Code / Dependencies / Tests Executed:** **NONE** (no application code written, no packages installed, no SQL executed, no tests run, no deployments)

---

## 1. Every Reviewer Issue and Its Resolution

| # | Reviewer Issue | Resolution Applied |
|---|---|---|
| 1 | Unresolved decisions Q-01–Q-07 | Adopted all 7 reviewer-recommended decisions (marked pending final PO sign-off; Q-03 explicitly flagged as proposed FR-15 scope clarification; Q-06 hosting remains pending with two checkpoints). |
| 2 | Early renewal invalidated active membership | Added `scheduled` and `completed` lifecycle states. Early renewal keeps current membership valid through `end_date`, creates future `scheduled` period starting `end_date + 1`, cancels obsolete old-period reminders, blocks stacking beyond one scheduled period in V1 (`409 Conflict`). |
| 3 | Reliance on potentially stale stored status | Membership effectiveness is computed dynamically at read time using **both inclusive `start_date` and inclusive `end_date`** plus successor existence. |
| 4 | Overlapping periods & duplicate renewals | Added `btree_gist` `EXCLUDE USING gist (gym_id =, member_id =, daterange(start_date, end_date, '[]') &&)`, `UNIQUE (gym_id, previous_membership_id)`, and independent `renewal_idempotency_key`. |
| 5 | Cross-gym / inconsistent foreign keys | Enforced same-gym composite FKs on `sessions.user_id`, `memberships.renewed_by_user_id`, `payment_records.recorded_by_user_id`, `follow_up_tasks.completed_by_user_id`, `audit_logs.actor_user_id`, `password_action_tokens.user_id`, and `payment_records` → `fee_obligations(gym_id, id, membership_id, member_id)`. |
| 6 | Authoritative payment ledger & reversals | Declared append-only `payment_records` authoritative (`manual_payment`, `opening_balance`, `reversal`). Added audited negative `reversal` entries with unique `reverses_payment_id` and mandatory reason. No silent deletion. |
| 7 | Opening balances inflating collections | CSV-imported opening paid amounts use `entry_type = 'opening_balance'` and are **strictly excluded** from daily/monthly new collections (along with reversals of opening balances). |
| 8 | Standalone authority only via feature flag | Added DB constraints `chk_v1_standalone_only`, `chk_v1_fee_standalone_authority`, and `chk_v1_payment_standalone_authority`. |
| 9 | `BIGINT` JSON precision risk | Standardized on decimal integer strings (e.g., `"150000"`) for all `*_paise` JSON API inputs/outputs. |
| 10 | Missing zero-price plan handling | `price_paise = 0` creates `fee_obligations` with `amount_due_paise = 0`, `amount_paid_paise = 0`, `status = 'paid'`. |
| 11 | RLS & pooled connection leakage | Defined least-privilege PostgreSQL roles (`sgm_migrator`, `sgm_app` with `NOBYPASSRLS`, `sgm_auth`, `sgm_provision`, `sgm_worker`), `FORCE ROW LEVEL SECURITY` default-deny policies, and transaction-local `set_config('app.current_gym_id', $1, true)` on the same client connection. |
| 12 | Auth, CSRF, image, backups, privacy gaps | Added single-use setup/reset token flow, async OWASP `scrypt` with bounded concurrency, DB-backed rate limits, `__Host-` secure cookies, Origin/CSRF check, magic-byte image validation (no SVG), encrypted backups, redaction, no credential sharing, privacy/retention note. |
| 13 | Stale worker overwrite risk | Added `lease_token UUID` + monotonic `fence_token BIGINT` fencing on job claim, heartbeat, and completion inside the same DB transaction (`LeaseLostError` rollback on `rowCount = 0`). |
| 14 | Ambiguous historical vs. reconstructed reports | Added `capture_mode` (`scheduled_snapshot`, `delayed_catchup`, `reconstructed`) + `generated_at` to `daily_business_summaries`. |
| 15 | Dev vs. deployment zero-cost conflation | Separated confirmed ₹0 local development from unverified ₹0 public deployment with an early feasibility checkpoint (end of Phase 1) and final pre-deploy release gate (post-Phase 5). |

---

## 2. Q-01 through Q-07 Decision Table

| ID | Topic | Adopted Reviewer-Recommended Decision | Status |
|---|---|---|---|
| **Q-01** | Account provisioning | Manual operator CLI provisioning for V1 + single-use expiring `initial_setup` & `operator_reset` tokens (SHA-256 hashed in DB; never store/log plaintext passwords or tokens). | Pending final PO sign-off |
| **Q-02** | CSV import scope | Support members + membership details + optional opening balances. Mandatory dry-run preview → validation → duplicate detection → explicit owner confirmation. Opening balances excluded from new daily/monthly collections. | Pending final PO sign-off |
| **Q-03** | Renewal fee rule (FR-15) | Default to full fee satisfaction. Allow owner-authorized deferred-fee exception with mandatory confirmation, `deferred_fee_note`, audit log, and accurate outstanding balance. **Explicitly flagged as proposed scope change to FR-15.** | Pending final PO sign-off |
| **Q-04** | Missed reminder catch-up | Recover **only the latest relevant missed milestone** (`is_catchup = TRUE`). Never flood owner with stale milestones; never duplicate tasks. | Pending final PO sign-off |
| **Q-05** | Phone normalization | Valid Indian mobile → `+91XXXXXXXXXX`. Preserve explicit international E.164 numbers (do not blindly prefix `91`). Reject ambiguous/invalid input. `wa.me` strips `+`. | Pending final PO sign-off |
| **Q-06** | Public hosting target | Pending. Early zero-cost deployment feasibility checkpoint after Phase 1 + final pre-deployment release gate before onboarding paying gyms. | Pending |
| **Q-07** | Password hashing | Asynchronous `node:crypto` `scrypt` (never `scryptSync`), OWASP-aligned parameters (do **NOT** default to `N=16384, r=8, p=1`), random ≥16-byte salt, versioned hash format, `timingSafeEqual`, bounded concurrency semaphore. Calibrate to target host RAM/CPU in Phase 1. | Pending final PO sign-off |

---

## 3. Revised Membership Lifecycle & Examples

**Five dynamic effective states** (computed from `business_date`, inclusive `start_date`, inclusive `end_date`, `expiring_window_days`, and existence of a successor renewal):
1. `scheduled`: `business_date < start_date`
2. `active`: `start_date <= business_date <= end_date` AND `(end_date - business_date) > expiring_window_days`
3. `expiring`: `start_date <= business_date <= end_date` AND `(end_date - business_date) <= expiring_window_days`
4. `expired`: `business_date > end_date` AND no successor renewal period exists
5. `completed`: `business_date > end_date` AND a successor renewal period exists (excluded from expired count)

**Concrete Early Renewal Walkthrough:**
- `M1`: 30-day plan starting `2026-12-21`, inclusive `end_date = 2027-01-19`.
- On `2027-01-10`, owner confirms early renewal → creates `M2` (`start_date = 2027-01-20`, `end_date = 2027-02-18`, `previous_membership_id = M1.id`).
- On `2027-01-10`–`2027-01-19`:
  - `M1` remains effectively `active` (through `2027-01-12`) then `expiring` (`2027-01-13`–`2027-01-19`).
  - `M2` is effectively `scheduled`.
  - Pending/`whatsapp_opened` reminders on `M1` are `cancelled_renewed`.
  - Attempting a second renewal while `M2` is `scheduled`: same `renewal_idempotency_key` returns `M2` (idempotent); different key returns `409 Conflict` (no stacking in V1).
- On `2027-01-20`:
  - `M1` dynamically becomes `completed` (NOT `expired`).
  - `M2` dynamically becomes `active` even before the 08:00 IST job runs.

**Expired Renewal Example:**
- `M1` ended `2027-01-19` with no successor. On `2027-01-25`, `M1` is `expired`.
- Owner renews with approved start date `2027-01-25` → `M2` runs `2027-01-25` to `2027-02-23` inclusive; `M1` becomes `completed`.

---

## 4. Revised Database Constraints & Complete SQL Summary

Full DDL is in `docs/DATABASE_DESIGN.md` (16 tables + `btree_gist` extension):
- New tables: `password_action_tokens`, `login_rate_limits`.
- Key additions: `EXCLUDE USING gist` overlap prevention on `memberships`, `UNIQUE (gym_id, previous_membership_id)`, `UNIQUE (gym_id, renewal_idempotency_key)`, same-gym composite FKs on all user/membership/fee references, `chk_v1_standalone_only`, `chk_v1_fee_standalone_authority`, `chk_v1_payment_standalone_authority`, `entry_type` + `reverses_payment_id` + `UNIQUE (gym_id, reverses_payment_id)` on `payment_records`, `is_catchup` on `follow_up_tasks`, `capture_mode` on `daily_business_summaries`, and `lease_token` + `fence_token` on `background_jobs`.

---

## 5. Revised Financial Ownership & Opening Balance Handling

- **Authoritative payment ledger:** Append-only `payment_records`. `fee_obligations.amount_paid_paise` is a transactionally synchronized cache verified against `SUM(payment_records.amount_paise)`.
- **Three entry types:** `manual_payment` (`> 0`, counts in collections), `opening_balance` (`> 0`, reduces outstanding balance, **excluded from collections**), `reversal` (`< 0`, unique `reverses_payment_id`, mandatory reason, counts in collections **only** when reversing a `manual_payment`).
- **No silent deletion:** Incorrect entries are corrected exclusively via audited `reversal`.
- **Zero-price plans:** `amount_due_paise = 0`, `amount_paid_paise = 0`, `status = 'paid'`.
- **JSON safety:** All `*_paise` fields serialized as decimal strings.

---

## 6. Revised Security Design

- Least-privilege PostgreSQL roles: `sgm_migrator`, `sgm_app` (`NOBYPASSRLS`), `sgm_auth`, `sgm_provision`, `sgm_worker`.
- `FORCE ROW LEVEL SECURITY` default-deny policies + transaction-local `set_config('app.current_gym_id', $1, true)` on the same checked-out client connection.
- Operator CLI provisioning + single-use SHA-256 hashed setup/reset tokens (reset revokes all sessions).
- Async `node:crypto` `scrypt` with OWASP parameters (not `N=16384,r=8,p=1`), versioned hash, `timingSafeEqual`, bounded concurrency.
- `__Host-` `HttpOnly` `Secure` `SameSite=Lax` cookies, Origin/Host CSRF check, DB-backed rate limits.
- Actual image magic-byte validation (PNG/JPEG/WEBP ≤ 256 KB, no SVG), parameterized SQL, sensitive data redaction, encrypted backups, CSV formula-injection escaping, no credential sharing, privacy/retention note.

---

## 7. Revised Background-Job Design

- Retained all 4 original workflows; no n8n.
- Added `lease_token UUID` + monotonic `fence_token BIGINT` fencing on claims, heartbeats, completions, and retries. Stale workers get `rowCount = 0`, roll back, and log `lease_lost`.
- Workflow 2 catches up only the latest relevant missed milestone (`is_catchup = TRUE`).
- Workflow 4 records honest `capture_mode` (`scheduled_snapshot`, `delayed_catchup`, `reconstructed`) + `generated_at`.

---

## 8. Updated Acceptance Tests

Added in `docs/TEST_STRATEGY.md`: scheduled early renewal & dynamic transition, `renewal_idempotency_key` & `409` stacking guard, `EXCLUDE` overlap rejection, duplicate successor rejection, zero-price plan, opening-balance collection exclusion, reversal audit & double-reversal rejection, deferred-fee exception validation, JSON `BIGINT` string serialization, all composite FK checks, standalone DB constraint checks, default-deny RLS & pooled connection leak test, setup/reset tokens, async `scrypt` concurrency cap, CSRF Origin rejection, magic-byte image rejection, phone normalization, stale worker fencing, latest-missed-milestone catch-up, and `capture_mode` honesty.

---

## 9. Changes Made to Each Documentation File

| File | Summary of Changes |
|---|---|
| `docs/PRODUCT_SPEC.md` | Updated to V1.1: Q-01–Q-07 resolutions, `scheduled`/`completed` lifecycle, FR-15 proposed scope clarification, opening balances, reversals, phone normalization, CSV dry-run preview. |
| `docs/ARCHITECTURE.md` | Updated diagram, module layout (`provision-gym.ts`, `phone.ts`, `image-check.ts`), `BIGINT` string JSON boundary, revised API endpoints. |
| `docs/DATABASE_DESIGN.md` | Complete revised 16-table SQL DDL: `btree_gist`, `EXCLUDE` overlap guard, composite FKs, `password_action_tokens`, `login_rate_limits`, append-only `payment_records` (`opening_balance`/`reversal`), `capture_mode`, `lease_token`/`fence_token`, RLS policy pattern. |
| `docs/AUTOMATION_DESIGN.md` | Added fenced lease SQL & `LeaseLostError` rollback, Q-04 latest-missed-milestone algorithm, scheduled early renewal flow, honest report `capture_mode`. |
| `docs/SECURITY_MODEL.md` | Added least-privilege roles, `FORCE RLS` + `set_config(..., true)`, setup/reset tokens, async OWASP `scrypt` + concurrency cap, CSRF, magic-byte check, encrypted backups, privacy/retention. |
| `docs/ZERO_COST_AUDIT.md` | Separated confirmed ₹0 dev from unverified ₹0 public deployment with early feasibility checkpoint & pre-deploy gate. |
| `docs/TEST_STRATEGY.md` | Added all Phase 0.1 acceptance tests (lifecycle, overlaps, ledger, reversals, RLS, fencing, auth, phone, image). |
| `docs/DEVELOPMENT_ROADMAP.md` | Updated Phases 1–5 scope and added early feasibility checkpoint + final pre-deploy release gate. |
| `docs/REQUIREMENTS_TRACEABILITY.md` | Updated FR-01–FR-32 mappings and explicitly flagged Q-03 as proposed scope clarification to FR-15. |
| `docs/PHASE_0_1_CORRECTION_REPORT.md` | Created this report. |

---

## 10. Remaining Risks & Unresolved Decisions

### Remaining Risks
1. SmartDukaan contract remains completely unverified (no repo access).
2. Zero-cost public hosting feasibility (PostgreSQL 15+ `btree_gist`, `NOBYPASSRLS`, 08:00 IST reliability, commercial TOS, backups) is still unverified.
3. Production security certification and DPDP Act 2023 privacy review remain pending before commercial launch.
4. Transitive npm dependency licenses cannot be audited until Phase 1 `npm install`.

### Unresolved Decisions Requiring Final Approval
- Product-owner final sign-off on **Q-01, Q-02, Q-03 (FR-15 scope clarification), Q-04, Q-05, and Q-07**.
- **Q-06** public hosting target (evaluated at end of Phase 1 checkpoint and pre-deploy gate).
- Independent reviewer sign-off on Phase 0.1 corrections before starting Phase 1.

---

## 11. Updated Phase 1 Scope & Acceptance Criteria

**Scope:**
- Separate Git repo, Next.js + TypeScript + Tailwind + PostgreSQL 15+ (`btree_gist`).
- Install required dependencies only; run and commit transitive `package-lock.json` license evidence.
- Forward-only SQL migrations with 5 least-privilege roles, `FORCE RLS`, composite FKs, `EXCLUDE` overlap guard, standalone DB authority checks.
- `lib/dates.ts`, `lib/money.ts` (stringified `BIGINT`), `lib/phone.ts`, `lib/image-check.ts`.
- Operator CLI (`provision-gym.ts`), single-use setup/reset tokens, async OWASP `scrypt` + bounded concurrency, DB rate limits, `__Host-` cookie sessions, Origin/CSRF check.
- Gym setup & validated logo upload (FR-01–FR-04) + `StandaloneFinancialAdapter` + disabled SmartDukaan stub.

**Acceptance Criteria:**
- Auth, setup/reset token, session revocation, CSRF, rate-limit, and async `scrypt` concurrency tests pass.
- Default-deny RLS, pooled connection leak, and cross-gym composite FK negative tests pass.
- `btree_gist` overlap guard, `BIGINT` string serialization, phone normalization, and magic-byte image checks pass.
- Zero unapproved copyleft/paid runtime dependencies in lockfile audit.
- Early zero-cost deployment feasibility checkpoint (Q-06) documented at end of Phase 1.

---

**STOPPED after Phase 0.1.** Awaiting independent reviewer and product-owner approval before starting Phase 1.
