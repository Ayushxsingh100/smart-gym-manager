# Product Specification — Smart Gym Manager

- **Version:** 1.1 (Phase 0.1 — Incorporates Independent Architecture Audit Corrections)
- **Status:** Conditional Pass (84/100) — Corrections applied, awaiting reviewer & product-owner approval
- **Source:** Master Product Specification V1.0 + Independent Architecture Audit Feedback

---

## 1. Product Vision & Commercial Objective

Smart Gym Manager is an independent, lightweight, commercial gym management and automation web application designed for local gym owners in India.

### Product Goals
- Work smoothly on smartphones, tablets, and ordinary computers (mobile-first responsive web UI).
- Require zero specialized hardware.
- Operate completely independently of SmartDukaan.
- Solve practical daily gym operations: member register, fee tracking, expiry monitoring, renewal follow-ups, and reporting.
- Maintain a **strictly ₹0 development budget**.
- Remain architecturally compatible with future SmartDukaan integration.

---

## 2. Functional Requirements (6 Modules, 32 Requirements)

### Module 1: Authentication and Gym Setup
- **FR-01:** Secure owner login (with operator CLI provisioning and single-use setup/reset tokens in V1).
- **FR-02:** Separate workspace for each customer gym.
- **FR-03:** Set gym name, logo, contact details, and plans.
- **FR-04:** Prevent unauthorized access to another gym's data.

### Module 2: Member Management
- **FR-05:** Register a member with name, phone, plan, and start date.
- **FR-06:** Edit, search, and view member profiles.
- **FR-07:** Create and assign membership plans with duration and price (including zero-price plans).
- **FR-08:** Calculate expiry automatically; the last valid day is inclusive.
- **FR-09:** Identify scheduled, active, expiring, expired, and completed memberships.
- **FR-10:** Keep membership and renewal history.
- **FR-11:** Import and export CSV records (Excel-compatible); validate duplicates; support optional opening balances with dry-run preview and explicit owner confirmation.

### Module 3: Fee Tracking
- **FR-12:** Record membership fees and outstanding balances.
- **FR-13:** Manually record an owner-confirmed payment (and audited reversals for mistakes—never silent deletion).
- **FR-14:** Support paid, partially paid, and unpaid statuses.
- **FR-15:** Renew membership after authorized confirmation that fees are satisfied. *(Proposed approved-scope clarification — Q-03: defaults to full fee satisfaction, allows owner-authorized deferred-fee exception with mandatory confirmation, audit note, and accurate outstanding balance. Pending final product-owner sign-off.)*
- **FR-16:** Keep payment and renewal history.

### Module 4: Reminder Management
- **FR-17:** Automatically identify approaching expiries.
- **FR-18:** Prepare personalized reminder text.
- **FR-19:** Open WhatsApp with a pre-filled message; the owner sends it manually.
- **FR-20:** Maintain follow-up records without claiming unverified delivery.
- **FR-21:** Cancel pending tasks when that membership is renewed (including early renewal creating a scheduled future period).
- **FR-22:** Let the owner record follow-up outcomes.

### Module 5: Owner Dashboard
- **FR-23:** Show total members and active members.
- **FR-24:** Show upcoming and expired memberships.
- **FR-25:** Display recorded collections (excluding imported opening balances) and outstanding fees.
- **FR-26:** Show pending follow-up tasks.
- **FR-27:** Filter records by date and status.

### Module 6: Reports
- **FR-28:** Automatically generate daily gym summaries (distinguishing live, scheduled snapshot, and delayed/reconstructed reports).
- **FR-29:** Generate monthly collection reports (excluding imported opening balances).
- **FR-30:** Display membership renewal reports.
- **FR-31:** Export business reports to CSV.
- **FR-32:** Retain previous reports.

---

## 3. Core Business Rules (Phase 0.1 Revised)

### 3.1 Inclusive Period & Expiry Calculation (FR-08)
```
end_date = start_date + (duration_days - 1)
```
- Reference example: A **30-day** membership starting on **21 December** remains valid through **19 January** inclusively.
- Both `start_date` and `end_date` are inclusive (`daterange(start_date, end_date, '[]')`).
- Timezone reference defaults to `Asia/Kolkata` (IST, UTC+05:30).

### 3.2 Effective Membership Lifecycle Classification (FR-09)
Membership effectiveness is **always computed dynamically** from `business_date`, inclusive `start_date`, inclusive `end_date`, and presence of a successor renewal—never trusting a potentially stale stored status alone:

| Effective Status | Rule |
|---|---|
| `scheduled` | `business_date < start_date` |
| `active` | `start_date <= business_date <= end_date` AND `(end_date - business_date) > expiring_window_days` |
| `expiring` | `start_date <= business_date <= end_date` AND `(end_date - business_date) <= expiring_window_days` |
| `expired` | `business_date > end_date` AND no successor renewal period exists |
| `completed` | `business_date > end_date` AND a successor renewal period exists (historical completed period; excluded from expired counts) |

- Default `expiring_window_days = 7` (matching D-7 reminder).
- Dashboard `active_members` = `active` + `expiring` (excludes `scheduled`, `expired`, `completed`).
- Overlapping membership periods for the same member are strictly prohibited in V1.

### 3.3 Early Renewal & Scheduled Future Membership (Workflow 3)
- **Early renewal** (`business_date <= current.end_date`):
  - **Existing membership remains valid** until its `end_date` (NOT invalidated early).
  - **New membership starts** on `current.end_date + 1 day` with stored status `scheduled` until its `start_date`.
  - **Obsolete reminders** (`pending`, `whatsapp_opened`) on the current membership are cancelled (`cancelled_renewed`).
  - **Duplicate guard:** Independent `renewal_idempotency_key` + `UNIQUE (gym_id, previous_membership_id)` prevents repeated renewal clicks from creating duplicate future periods.
  - **Existing scheduled period rule:** If a member already has a `scheduled` future membership in V1, reject further stacking renewals with `409 Conflict` displaying the existing scheduled dates.
- **Expired renewal** (`business_date > current.end_date`):
  - Uses `owner_approved_start_date` (defaults to `today_ist`, must be `> current.end_date` to avoid overlap).
- **Zero-price plan:** Creates `fee_obligations` with `amount_due_paise = 0`, `amount_paid_paise = 0`, `status = 'paid'`.

### 3.4 Financial, Opening Balance & Reversal Rules
- All amounts stored in exact `BIGINT` minor units (paise for `INR`). Serialized as **decimal strings** in JSON responses to prevent JS floating-point precision loss.
- **`payment_records` is the single authoritative append-only payment ledger.**
  - `manual_payment` (`amount_paise > 0`): counts toward daily/monthly collections.
  - `opening_balance` (`amount_paise > 0`): CSV-imported historical paid amount; reduces outstanding balance, **strictly excluded** from new daily/monthly collections.
  - `reversal` (`amount_paise < 0`, references original `reverses_payment_id` once): audited correction for mistaken manual entries; never silently delete historical payment rows.
- Fee status values: `unpaid` (`paid = 0 AND due > 0`), `partially_paid` (`0 < paid < due`), `paid` (`paid = due`, including `due = 0`).

### 3.5 Reminder Follow-up Schedule & Catch-up (Q-04)
- Proposed V1 default milestones: `D-7`, `D-2`, `D0`, `D+3` (`whatsapp_manual`), `D+5` (`phone_call`).
- **Missed milestone catch-up:** Recover **only the latest relevant missed milestone** that has not already been created or superseded by a newer milestone. Never flood the owner with stale milestones.
- Delivery honesty (FR-20): System never marks WhatsApp messages as "delivered" or "read".

### 3.6 Phone Normalization (Q-05)
- Valid 10-digit Indian mobile numbers (starting `6–9`, with optional `0`, `91`, or `+91` prefix) normalize to `+91XXXXXXXXXX`.
- Explicitly provided international numbers (`+<country><digits>`, E.164 length 8–15 digits) are preserved without blindly prefixing `91`.
- Ambiguous or invalid input is rejected.
- `wa.me` links use normalized digits only (leading `+` stripped).

### 3.7 CSV Import/Export (Q-02, FR-11, FR-31)
- Import supports members, membership details (plan, start date), and optional opening balances (`opening_paid`).
- **Mandatory workflow:** Upload → dry-run preview & validation (duplicates, phone normalization, plan match, date/amount checks) → explicit owner confirmation → transactional commit.
- Export: UTF-8 with BOM + formula-injection escaping (`=`, `+`, `-`, `@`, `\t`, `\r`).

---

## 4. Approved Architectural Changes (A–E) & Pending Product Decisions

| Decision | Status | Summary |
|---|---|---|
| Changes A–E | Approved | Single financial authority, optional adapter, stable IDs, no n8n, strictly ₹0 dev budget |
| Q-01 | Reviewer recommended (pending PO) | Operator CLI provisioning + single-use setup/reset tokens |
| Q-02 | Reviewer recommended (pending PO) | CSV import with optional opening balances + mandatory dry-run preview; excluded from collections |
| Q-03 | Proposed scope change to FR-15 (pending PO) | Default full fee satisfaction; owner-authorized deferred-fee exception with confirmation + audit note |
| Q-04 | Reviewer recommended (pending PO) | Catch up only latest relevant missed milestone |
| Q-05 | Reviewer recommended (pending PO) | Indian mobile → `+91`; preserve explicit international; reject invalid |
| Q-06 | Pending | Public hosting selection pending; early feasibility checkpoint + final pre-deploy gate |
| Q-07 | Reviewer recommended (pending PO) | Async `node:crypto` `scrypt`, OWASP params (not `N=16384,r=8,p=1`), bounded concurrency |

---

## 5. Explicit V1 Exclusions & Future Backlog
- **V1 Exclusions:** Payment gateway, POS, GST billing/accounting, automated receipts, inventory, screenshot OCR, automated WhatsApp sending, unofficial bots, paid SMS, AI chatbots, local AI models, paid AI APIs, n8n, native mobile apps, biometric attendance, configurable workflow builders, enterprise features.
- **Future Backlog (not approved for V1):** QR attendance, inactive member follow-ups, retention analytics, trainers, personal training, group classes, freeze/upgrade, self-service portal, multi-branch, referrals, LoyaltyApp.
