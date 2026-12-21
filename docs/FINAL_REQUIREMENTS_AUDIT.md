# Final Requirements Audit — FR-01 through FR-32

> **Classification Key:**
> - **Implemented and verified:** Code exists AND verified by executed tests/build (pure unit logic or static checks).
> - **Implemented but unverified:** Code, API, DB queries, and UI exist AND compile cleanly in `tsc` + `next build`, **but live PostgreSQL integration tests could not run** because PostgreSQL is not installed locally on this Windows machine.

| ID | Requirement | Status | Primary Evidence |
|---|---|---|---|
| **FR-01** | Secure owner login | Implemented but unverified (crypto/CSRF unit-verified) | `src/modules/auth/*`, `/api/v1/auth/*`, `/login`, `/setup-password`, `/reset-password` |
| **FR-02** | Separate workspace per gym | Implemented but unverified (DB/RLS unrun) | `001_initial_schema.sql`, `002_roles_and_rls.sql`, `withTenantTx()` |
| **FR-03** | Gym name, logo, contact details & plans | Implemented but unverified (image check unit-verified) | `/api/v1/gym`, `/api/v1/gym/logo`, `/api/v1/plans`, `/setup`, `/plans` |
| **FR-04** | Prevent cross-gym access | Implemented but unverified (DB/RLS unrun) | Composite FKs, `FORCE RLS`, `sgm_app NOBYPASSRLS`, session-derived `gymId` |
| **FR-05** | Register member (name, phone, plan, start date) | Implemented but unverified (phone/date unit-verified) | `src/modules/members/service.ts`, `/api/v1/members`, `/members` |
| **FR-06** | Edit, search & view member profiles | Implemented but unverified | `/api/v1/members`, `/api/v1/members/[memberId]`, `/members` |
| **FR-07** | Create & assign plans (duration & price) | Implemented but unverified | `src/modules/plans/service.ts`, `/api/v1/plans`, `/plans` |
| **FR-08** | Automatic inclusive expiry calculation | Implemented and verified (unit) / DB unverified | `src/lib/dates.ts`, `tests/unit/dates.test.ts` (Dec 21 + 30d = Jan 19) |
| **FR-09** | Identify active, expiring, expired (+ scheduled/completed) | Implemented and verified (unit) / DB unverified | `computeEffectiveMembershipStatus()`, `v_memberships_effective` |
| **FR-10** | Keep membership & renewal history | Implemented but unverified | `memberships` `previous_membership_id` chain, `getMemberProfile()` |
| **FR-11** | CSV import/export (Excel-compatible, dup check, opening balances) | Implemented and verified (unit) / DB unverified | `src/lib/csv.ts`, `buildCsvPreviewFromRows()`, `tests/unit/csv.test.ts`, `/api/v1/members/import/*`, `/export` |
| **FR-12** | Record fees & outstanding balances | Implemented but unverified (money math unit-verified) | `src/modules/fees/service.ts`, `/api/v1/fees`, `/fees` |
| **FR-13** | Manually record owner-confirmed payment (+ audited reversal) | Implemented but unverified | `/api/v1/fees/[feeId]/payments`, `/api/v1/payments/[paymentId]/reverse` |
| **FR-14** | Paid, partially paid & unpaid statuses | Implemented and verified (unit) / DB unverified | `computeFeeStatus()`, `tests/unit/money.test.ts` |
| **FR-15** | Renew membership after fee confirmation (+ deferred exception) | Implemented but unverified | `renewMembership()`, `/api/v1/memberships/[membershipId]/renew` |
| **FR-16** | Keep payment & renewal history | Implemented but unverified | Append-only `payment_records` trigger, `getMemberProfile()` |
| **FR-17** | Automatically identify approaching expiries | Implemented but unverified (milestone unit-verified) | `src/automation/worker.ts`, `src/automation/reminders.ts` |
| **FR-18** | Prepare personalized reminder text | Implemented and verified (unit) | `buildReminderMessage()`, `tests/unit/automation.test.ts` |
| **FR-19** | Open WhatsApp pre-filled; owner sends manually | Implemented and verified (URL unit-verified) / DB unverified | `buildWhatsAppDeepLink()`, `/api/v1/follow-ups/[followUpId]/open-whatsapp`, `/follow-ups` |
| **FR-20** | Follow-up records without unverified delivery claims | Implemented but unverified | `whatsapp_opened` only (never `delivered`) |
| **FR-21** | Cancel pending tasks on renewal | Implemented but unverified | Executed atomically inside `renewMembership()` |
| **FR-22** | Record follow-up outcomes | Implemented but unverified | `/api/v1/follow-ups/[followUpId]/outcome`, `/follow-ups` |
| **FR-23** | Dashboard: total & active members | Implemented but unverified | `getLiveDashboard()`, `/dashboard` |
| **FR-24** | Dashboard: upcoming & expired memberships | Implemented but unverified | `getLiveDashboard()`, `/dashboard` |
| **FR-25** | Dashboard: recorded collections & outstanding fees | Implemented but unverified | `getLiveDashboard()` (excludes opening balances from collections) |
| **FR-26** | Dashboard: pending follow-up tasks | Implemented but unverified | `getLiveDashboard()`, `/dashboard` |
| **FR-27** | Filter records by date & status | Implemented but unverified | Query params on `/dashboard`, `/members`, `/fees`, `/follow-ups` |
| **FR-28** | Automatic daily gym summaries | Implemented but unverified (capture_mode unit-verified) | `runDailySummaryTx()`, `/api/v1/reports/daily`, `/reports` |
| **FR-29** | Monthly collection reports | Implemented but unverified | `getMonthlyCollectionReport()`, `/api/v1/reports/monthly-collections` |
| **FR-30** | Membership renewal reports | Implemented but unverified | `getRenewalReport()`, `/api/v1/reports/renewals` |
| **FR-31** | Export business reports to CSV | Implemented but unverified (CSV escape unit-verified) | `/api/v1/reports/export` |
| **FR-32** | Retain previous reports | Implemented but unverified | `daily_business_summaries` retained permanently per `(gym_id, report_date)` |

## Four Automation Workflows Status
- **Workflow 1 (Expiry Monitoring):** Implemented in `src/automation/worker.ts` (fenced leases, IST 08:00 catch-up) — **DB execution unverified**.
- **Workflow 2 (Renewal Follow-ups, Q-04 catch-up):** Implemented in `src/automation/reminders.ts` & `worker.ts` — **Pure logic unit-verified; DB execution unverified**.
- **Workflow 3 (Membership Renewal, scheduled future period):** Implemented in `src/modules/fees/service.ts` — **DB execution unverified**.
- **Workflow 4 (Daily Business Summary, honest `capture_mode`):** Implemented in `src/automation/worker.ts` — **`capture_mode` unit-verified; DB execution unverified**.
