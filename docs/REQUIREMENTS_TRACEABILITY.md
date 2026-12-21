# Requirements Traceability Matrix — FR-01 through FR-32 (Phase 0.1)

| ID | Requirement | Module | Key DB Tables | Phase 0.1 Notes / Explicit Rule Changes | Phase |
|---|---|---|---|---|---|
| **FR-01** | Secure owner login | M1 | `users`, `sessions`, `password_action_tokens`, `login_rate_limits` | Q-01 CLI provisioning + setup/reset tokens; Q-07 async OWASP `scrypt` + bounded concurrency | P1 |
| **FR-02** | Separate workspace for each customer gym | M1 | `gyms`, `users` | `sgm_app` (`NOBYPASSRLS`) + `FORCE RLS` default-deny + `set_config(..., true)` | P1 |
| **FR-03** | Set gym name, logo, contact details and plans | M1 | `gyms`, `membership_plans` | Magic-byte image validation (PNG/JPEG/WEBP ≤ 256 KB, no SVG) | P1–P2 |
| **FR-04** | Prevent unauthorized access to another gym's data | M1 | All tenant tables | Same-gym composite FKs on ALL refs (including users/sessions/audit/payments/follow-ups) + RLS | P1 |
| **FR-05** | Register a member with name, phone, plan and start date | M2 | `members`, `memberships`, `fee_obligations` | Q-05 `phone_e164` normalization (`+91` Indian / explicit international) | P2 |
| **FR-06** | Edit, search and view member profiles | M2 | `members` | Case-insensitive name/phone search; mobile-first UI | P2 |
| **FR-07** | Create and assign membership plans with duration and price | M2 | `membership_plans`, `memberships` | Supports zero-price plans (`price_paise = 0`) | P2 |
| **FR-08** | Calculate expiry automatically; last valid day is inclusive | M2 | `memberships` | Inclusive `start_date` and `end_date`; `EXCLUDE` overlap guard (`btree_gist`) | P2 |
| **FR-09** | Identify active, expiring and expired memberships | M2 | `memberships` | Dynamic read-time computation adds `scheduled` and `completed` states | P2/P4 |
| **FR-10** | Keep membership and renewal history | M2 | `memberships` | `previous_membership_id` chain + `UNIQUE (gym_id, previous_membership_id)` | P2/P3 |
| **FR-11** | Import and export CSV records (Excel-compatible); validate duplicates | M2 | `members`, `memberships`, `fee_obligations`, `payment_records` | Q-02 optional opening balances + dry-run preview + owner confirmation; formula escape | P2 |
| **FR-12** | Record membership fees and outstanding balances | M3 | `fee_obligations`, `payment_records` | Append-only ledger authoritative; `BIGINT` paise serialized as JSON strings | P3 |
| **FR-13** | Manually record an owner-confirmed payment | M3 | `payment_records`, `fee_obligations`, `audit_logs` | Audited `reversal` entries (`amount_paise < 0`); never silent deletion | P3 |
| **FR-14** | Support paid, partially paid and unpaid statuses | M3 | `fee_obligations` | Zero-price plans default to `paid` (`0 / 0`) | P3 |
| **FR-15** | Renew membership after authorized confirmation that fees are satisfied | M3 | `memberships`, `fee_obligations`, `payment_records`, `follow_up_tasks` | **Proposed scope clarification (Q-03, pending PO):** deferred-fee exception with confirmation + audit note; independent `renewal_idempotency_key`; early renewal creates `scheduled` period | P3 |
| **FR-16** | Keep payment and renewal history | M3 | `payment_records`, `memberships`, `audit_logs` | Immutable ledger + linked renewal chain + composite FKs | P3 |
| **FR-17** | Automatically identify approaching expiries | M4 | `memberships`, `background_jobs` | Fenced native job queue (`lease_token` + `fence_token`) | P4 |
| **FR-18** | Prepare personalized reminder text | M4 | `follow_up_tasks` | Deterministic templates; no AI | P4 |
| **FR-19** | Open WhatsApp with a pre-filled message; owner sends manually | M4 | `follow_up_tasks` | Uses `phone_e164` digits stripped of `+` | P4 |
| **FR-20** | Maintain follow-up records without claiming unverified delivery | M4 | `follow_up_tasks` | `whatsapp_opened` status only; never `delivered` | P4 |
| **FR-21** | Cancel pending tasks when that membership is renewed | M4 | `follow_up_tasks` | Cancels old-period tasks on early `scheduled` renewal too | P3/P4 |
| **FR-22** | Let the owner record follow-up outcomes | M4 | `follow_up_tasks`, `audit_logs` | Outcome enum + note + same-gym `completed_by_user_id` FK | P4 |
| **FR-23** | Show total members and active members | M5 | `members`, `memberships` | Dynamic active = `active` + `expiring` (excludes `scheduled`) | P5 |
| **FR-24** | Show upcoming and expired memberships | M5 | `memberships` | Excludes `completed` periods with successor from expired count | P5 |
| **FR-25** | Display recorded collections and outstanding fees | M5 | `payment_records`, `fee_obligations` | Excludes `opening_balance` (and its reversals) from collections | P5 |
| **FR-26** | Show pending follow-up tasks | M5 | `follow_up_tasks` | Excludes cancelled/completed; includes `is_catchup` indicator | P5 |
| **FR-27** | Filter records by date and status | M5 | `memberships`, `fee_obligations`, `follow_up_tasks` | Supports `scheduled` & `completed` filters | P5 |
| **FR-28** | Automatically generate daily gym summaries | M6 | `daily_business_summaries`, `background_jobs` | Honest `capture_mode` (`scheduled_snapshot` / `delayed_catchup` / `reconstructed`) | P5 |
| **FR-29** | Generate monthly collection reports | M6 | `payment_records` | Strictly excludes `opening_balance` imports & their reversals | P5 |
| **FR-30** | Display membership renewal reports | M6 | `memberships`, `fee_obligations` | Early (`scheduled`/active) vs. expired renewals | P5 |
| **FR-31** | Export business reports to CSV | M6 | `daily_business_summaries`, `payment_records`, `memberships` | UTF-8 BOM + formula escaping | P5 |
| **FR-32** | Retain previous reports | M6 | `daily_business_summaries`, `payment_records`, `memberships` | Historical snapshots never masquerade as live/reconstructed | P5 |

**Coverage:** 32 / 32 mapped. **Q-03** is explicitly flagged as a proposed scope clarification to `FR-15` pending final product-owner sign-off.
