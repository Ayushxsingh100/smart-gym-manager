# Phase 0 Architecture & Documentation Report — Smart Gym Manager

- **Date:** 2026-12-21
- **Phase:** Phase 0 Only — Product Architecture and Documentation
- **Status:** Complete — **STOPPED, awaiting independent reviewer and product-owner approval**
- **Implementation / Testing / Live Integration Status:** **NOT STARTED** (zero application code written, zero tests executed, zero live SmartDukaan integration verified)

---

## 1. Files Created (12 / 12 Required Documents)

1. `README.md` — Project overview, principles, operating modes, documentation index, stop condition.
2. `docs/PRODUCT_SPEC.md` — Master vision, FR-01–FR-32, business rules, approved changes A–E, exclusions, backlog.
3. `docs/ARCHITECTURE.md` — Modular monolith design, diagram, target repo layout, standalone/integrated modes, REST API boundaries, ADRs.
4. `docs/DATABASE_DESIGN.md` — PostgreSQL schema, ER diagram, composite tenant FKs, UUIDv7, integer minor-unit currency, job tables, audit/mapping tables.
5. `docs/AUTOMATION_DESIGN.md` — Native TypeScript + PostgreSQL persistent job queue (no n8n), `FOR UPDATE SKIP LOCKED`, retries, catch-up, all 4 workflows.
6. `docs/INTEGRATION_CONTRACT.md` — SmartDukaan Connect stub adapter boundary, verified vs. unverified capabilities, ownership matrix, pre-activation gate.
7. `docs/SECURITY_MODEL.md` — Auth, sessions, tenant isolation, RLS, input/CSV/WhatsApp safety, backups, security risk register.
8. `docs/ZERO_COST_AUDIT.md` — Runtime/dev dependency SPDX license and ₹0 cost audit, prohibited paid tools, pending hosting qualification.
9. `docs/TEST_STRATEGY.md` — Unit, integration, tenant-isolation, job-recovery, E2E test plan, and critical domain test cases.
10. `docs/DEVELOPMENT_ROADMAP.md` — Phased delivery roadmap from Phase 1 through V1 hardening and post-V1 gates.
11. `docs/REQUIREMENTS_TRACEABILITY.md` — Individual mapping of all 32 requirements (`FR-01`–`FR-32`).
12. `docs/PHASE_0_REPORT.md` — This executive Phase 0 summary report.

---

## 2. Key Architectural Decisions & Justification

- **Modular Monolith (Next.js App Router + TypeScript + PostgreSQL):** Minimizes operational complexity and keeps development cost at ₹0 while providing ACID transactions across renewals, fees, task cancellations, and audit logs.
- **No n8n — Native Persistent Background Jobs (Change D):** Automation runs via a TypeScript worker polling PostgreSQL (`background_jobs` + `job_execution_logs`) using `SELECT ... FOR UPDATE SKIP LOCKED`, leases, exponential backoff retries, deterministic idempotency keys, restart recovery, and missed-job catch-up.
- **Exact Minor-Unit Money (`BIGINT *_paise`):** Eliminates floating-point rounding bugs in partial payments and monthly totals.
- **Pure Calendar `DATE` + `Asia/Kolkata`:** Prevents UTC off-by-one bugs on inclusive expiry dates (`end_date = start_date + duration_days - 1`; Dec 21 + 30 days = Jan 19 inclusive).
- **Stable UUIDs (`UUIDv7` recommended):** Collision-free, non-enumerable, and compatible with future `integration_entity_mappings`.
- **Single Authoritative Financial Ledger (Change A):** Standalone mode owns `payment_records` (`authority_source = 'gym_manager'`). Future integrated mode assigns financial authority to SmartDukaan (`chk_v1_standalone_only` + `INTEGRATION_ENABLED=false` hard-disable integrated mode in V1).
- **Manual WhatsApp Deep Links Only:** Zero API cost, zero bot ban risk, honest status tracking (`whatsapp_opened`, never fake `"delivered"`).

---

## 3. Mapping of All 32 Functional Requirements

All 32 original requirements (`FR-01`–`FR-32`) across all 6 modules are individually mapped to database tables, API/UI boundaries, workflows, test cases, and phases in [REQUIREMENTS_TRACEABILITY.md](REQUIREMENTS_TRACEABILITY.md).

- **Module 1 (Auth & Gym Setup):** `FR-01`–`FR-04` → Phase 1
- **Module 2 (Member Management):** `FR-05`–`FR-11` → Phase 2
- **Module 3 (Fee Tracking):** `FR-12`–`FR-16` → Phase 3
- **Module 4 (Reminder Management):** `FR-17`–`FR-22` → Phase 4
- **Module 5 (Owner Dashboard):** `FR-23`–`FR-27` → Phase 5
- **Module 6 (Reports):** `FR-28`–`FR-32` → Phase 5

---

## 4. Proposed Database Schema Summary

14 tables across PostgreSQL (detailed DDL in [DATABASE_DESIGN.md](DATABASE_DESIGN.md)):
- **Auth & Tenant:** `gyms`, `users`, `sessions`
- **Core Gym Domain:** `membership_plans`, `members`, `memberships`
- **Financials:** `fee_obligations`, `payment_records`
- **Reminders & Reporting:** `follow_up_tasks`, `daily_business_summaries`
- **Automation:** `background_jobs`, `job_execution_logs`
- **Audit & Future Integration:** `audit_logs`, `integration_entity_mappings`

Key safeguards: `UNIQUE (gym_id, id)` composite foreign keys across tenant tables, `chk_v1_standalone_only` on `gyms`, `UNIQUE (gym_id, idempotency_key)` on `payment_records`, `UNIQUE (gym_id, membership_id, milestone)` on `follow_up_tasks`, and `UNIQUE (gym_id, report_date)` on `daily_business_summaries`.

---

## 5. Four Automation Workflow Designs

Detailed in [AUTOMATION_DESIGN.md](AUTOMATION_DESIGN.md):
1. **Workflow 1 — Expiry Monitoring:** Daily 08:00 `Asia/Kolkata`. Updates membership statuses (`active`/`expiring`/`expired`), ignores `superseded`, triggers WF-2 task creation, chains WF-4.
2. **Workflow 2 — Renewal Follow-ups:** Proposed V1 default milestones `D-7`, `D-2`, `D0`, `D+3` (`whatsapp_manual` draft) and `D+5` (`phone_call` task). Skips renewed/superseded memberships; prevents duplicates via DB unique constraint.
3. **Workflow 3 — Membership Renewal:** Triggered by authorized owner confirmation (no payment gateway). Early renewal starts `current.end_date + 1 day`; expired renewal starts on owner-approved date. Atomically supersedes old membership, inserts new membership/fee, cancels pending follow-ups (FR-21), and logs audit record.
4. **Workflow 4 — Daily Business Summary:** Daily 08:00 `Asia/Kolkata` chained after WF-1. Saves persistent snapshot (counts, previous day's collections, outstanding fees, pending follow-ups) into `daily_business_summaries`.

---

## 6. Standalone & Integrated Mode Architecture

- **Standalone Mode (V1 Active):** Completely independent of SmartDukaan. Owns memberships, manually confirmed fee records, reminders, and standalone reports.
- **Integrated Mode (Future — Disabled in V1):** `SmartDukaanConnectAdapter` stubbed behind a TypeScript port interface. SmartDukaan will own confirmed financial records and authoritative financial reporting; Gym Manager will manage reminders and operational follow-ups. Blocked in V1 by `INTEGRATION_ENABLED=false` and DB constraint `chk_v1_standalone_only`.

---

## 7. Verified vs. Unverified SmartDukaan Integration Capabilities

- **Independently source-verified by this agent:** **NONE** (SmartDukaan repository is not present in this workspace).
- **Product-owner reported (NOT independently source-verified):**
  - Phase 6 features: gym setup/members, plans/pricing, automatic expiry, renewal, history, billing/payments, renewal reminder tasks, membership reports, attendance, pause/cancel, trainer appointments.
  - Endpoints: `GET /api/v1/memberships`, `POST /api/v1/membership-charges`.
  - Events: `membership.changed`, `payment.confirmed`, `sale.completed`.
  - Platform capabilities: Application Hub, SDK, Permissions, Merchant consent, Integration gateway.
- **Explicitly unverified / unknown:** Request/response payloads, auth schemes, webhook signatures, event schemas, rate limits, full sync APIs, and WhatsApp follow-up workflows (reported as not verified as implemented).

---

## 8. Dependency License & Cost Audit Summary

Detailed in [ZERO_COST_AUDIT.md](ZERO_COST_AUDIT.md). All proposed runtime/dev libraries (`next`, `react`, `tailwindcss`, `typescript`, `pg`, `zod`, `lucide-react`, `vitest`, `@playwright/test`, `eslint`, `tsx`, `prettier`, PostgreSQL) use permissive, commercially compatible licenses (MIT / Apache-2.0 / ISC / PostgreSQL License) at **₹0 development cost**. No GPL/AGPL runtime dependencies, no paid APIs, no n8n.  
**Pending:** Transitive npm lockfile license scan (Phase 1) and free public hosting / always-on 08:00 IST scheduling qualification (post-V1/pre-deploy).

---

## 9. Security Risks & Mitigation Strategies

Top risks tracked in [SECURITY_MODEL.md](SECURITY_MODEL.md):
- **SEC-01 (Critical):** Cross-tenant leak → Session-derived `gym_id`, composite FKs, RLS defense-in-depth, negative IDOR tests.
- **SEC-02 (High):** Brute-force login → Argon2id/`scrypt`, rate limits, lockout, generic errors.
- **SEC-03 (High):** Double-recorded payment → `idempotency_key`, `FOR UPDATE` lock, `CHECK` constraints.
- **SEC-04 (High):** XSS via SVG logo → Allowlist PNG/JPEG/WEBP only (≤ 256 KB), CSP.
- **SEC-05 (Medium):** CSV formula injection → Escape leading `=`, `+`, `-`, `@`, `\t`, `\r`.
- **SEC-06 (High):** Session hijack → `HttpOnly`, `Secure`, `SameSite=Lax`, hashed DB tokens.
- **SEC-07 (High):** Duplicate financial ledger → `chk_v1_standalone_only`, `INTEGRATION_ENABLED=false`.
- **SEC-09 (High):** Data loss on free-tier DB → Daily `pg_dump` + tested restore drill before onboarding paying gyms.

---

## 10. Scope Exclusions (V1)

Strictly excluded: payment gateway, POS integration, GST billing/accounting, automated payment receipts, inventory management, screenshot OCR, automated WhatsApp sending, unofficial WhatsApp bots, paid SMS, AI chatbots, local AI models, paid AI APIs, n8n, native Android/iOS apps, biometric attendance, configurable workflow builders, enterprise features, and all future backlog items (QR attendance, trainers, classes, freeze/upgrade, self-service portal, multi-branch, referrals, LoyaltyApp).

---

## 11. Outstanding Questions & Explicit Assumptions

### Open Questions for Product Owner / Reviewer
- **Q-01 (Account Provisioning):** How are new gym owner accounts created in V1—open self-signup, invite-only, or manual operator CLI provisioning?
- **Q-02 (CSV Import Scope):** Should FR-11 CSV import create members + current active/expired memberships + opening unpaid/paid balances in one upload, or members + plans + start date only?
- **Q-03 (Renewal Fee Rule):** For FR-15 ("fees are satisfied"), must the fee be 100% paid before renewal, or can an owner explicitly confirm renewal with `partially_paid`/`unpaid` status (deferred fee)?
- **Q-04 (Missed Reminder Catch-up):** If the worker is offline on `D-2` and recovers on `D-1`, should it generate a catch-up `D-2` task or skip strictly to `D0`?
- **Q-05 (Indian Phone Format):** Should `phone_normalized` enforce 10-digit Indian mobile numbers prefixed with `91` (`91XXXXXXXXXX`) for `wa.me` links?
- **Q-06 (Public Hosting Target):** Which free-tier host/DB (if any) will be evaluated later for always-on 08:00 IST scheduling and automated backups?
- **Q-07 (Password Hashing):** Confirm preference for zero-native-dependency `node:crypto` `scrypt` vs. `argon2` native package (for Windows/Linux portability).

### Key Assumptions Made
- **A-01:** Each gym in V1 has a single `owner` role (no staff/trainer RBAC accounts needed in V1).
- **A-02:** `active_members` on the dashboard includes `expiring` members (`today <= end_date`), avoiding double-counting.
- **A-03:** Default expiring window is `7 days` (matching the `D-7` reminder milestone).
- **A-04:** Gym logo ≤ 256 KB stored directly in PostgreSQL `BYTEA` to avoid mandatory paid object storage in V1.
- **A-05:** Currency is `INR` stored in integer paise (`BIGINT`).
- **A-06:** Default gym timezone is `Asia/Kolkata`.

---

## 12. Phase 1 Acceptance Criteria (Gate to Start Coding)

Before authorizing Phase 1, reviewers must confirm:
1. All 12 Phase 0 documentation files are approved as accurate and complete.
2. Open questions **Q-01 through Q-05** and **Q-07** are answered by the product owner (Q-06 may remain pending until pre-deploy).
3. Approval of the modular monolith + PostgreSQL native job queue architecture (no n8n).
4. Approval of the `chk_v1_standalone_only` guard keeping integrated mode disabled in V1.
5. Explicit go-ahead from **both** the independent reviewer and the product owner.

---

## Stop Condition

**Phase 0 is complete. Execution stopped.** No Phase 1 code, package installations, migrations, tests, or deployments will proceed until explicit approval is granted.
