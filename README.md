# Smart Gym Manager

**Independent, lightweight, mobile-first commercial gym management and automation application for local gym owners in India.**

> **Project Status:** Phase 0 Complete — Architecture & Documentation Only.  
> **Application Code:** Not started.  
> **Current Gate:** Awaiting independent reviewer and product-owner approval before proceeding to Phase 1.

---

## Overview

Smart Gym Manager helps independent local gym owners replace paper registers with a simple, reliable web application that works on smartphones, tablets, and ordinary computers without specialized hardware.

### Core Problems Solved
- Membership registration, plan assignment, and automatic inclusive expiry calculation.
- Manual fee tracking (paid, partially paid, unpaid) and owner-confirmed payment records.
- Proactive renewal follow-ups via pre-filled WhatsApp deep links (owner sends manually).
- Daily owner dashboard and retained CSV-exportable business reports.
- Persistent native automation for expiry monitoring, follow-up scheduling, renewals, and daily summaries.

### Key Architectural Principles
1. **Standalone First:** Fully functional without SmartDukaan, payment gateways, or POS hardware.
2. **Strictly ₹0 Development Budget:** Open-source, commercially compatible dependencies only; no paid APIs, AI models, messaging gateways, or automation SaaS.
3. **No n8n:** Automation runs natively in TypeScript backed by PostgreSQL persistent jobs.
4. **No Duplicate Authoritative Ledgers:** In standalone mode, Smart Gym Manager owns fee records. In future integrated mode (disabled in V1), SmartDukaan becomes the authoritative financial source.
5. **Future-Ready Boundary:** Includes an optional `SmartDukaanConnectAdapter` interface kept disabled in V1 (`INTEGRATION_ENABLED=false`).
6. **Honest Verification Status:** SmartDukaan capabilities documented here are product-owner reported and have **not** been independently source-verified.

---

## Planned Technology Stack (Subject to Phase 1 Setup)

| Layer | Technology | Rationale |
|---|---|---|
| Frontend | Next.js (App Router), TypeScript, Tailwind CSS | Mobile-first responsive UI, single-repo simplicity, MIT license |
| Backend | TypeScript (Next.js Route Handlers + Worker Process) | Shared domain types, clear REST boundaries, no extra runtime |
| Database | PostgreSQL | ACID transactions, `BIGINT` money math, `FOR UPDATE SKIP LOCKED` jobs, RLS support |
| Automation | Native TypeScript + PostgreSQL persistent job queue | Zero extra infrastructure (no n8n/Redis required for V1) |
| Version Control | Git (separate repository from SmartDukaan) | Strict repository isolation |

---

## Operating Modes

- **Standalone Mode (V1 Active):** Gym Manager owns gyms, members, plans, memberships, manually confirmed fee records, reminders, and standalone reports.
- **Integrated Mode (V1 Disabled):** Future optional connection to SmartDukaan via SmartDukaan Connect. Requires source inspection, contract testing, migration/reconciliation, and explicit product-owner approval before activation.

---

## Phase 0 Documentation Index

| Document | Purpose |
|---|---|
| [PRODUCT_SPEC.md](docs/PRODUCT_SPEC.md) | Consolidated product vision, FR-01–FR-32, workflows, exclusions, backlog |
| [ARCHITECTURE.md](docs/ARCHITECTURE.md) | System architecture, standalone vs. integrated modes, ADRs |
| [DATABASE_DESIGN.md](docs/DATABASE_DESIGN.md) | PostgreSQL schema, stable IDs, money/date rules, constraints, indexes |
| [AUTOMATION_DESIGN.md](docs/AUTOMATION_DESIGN.md) | Four workflows, persistent job queue, retries, idempotency, recovery |
| [INTEGRATION_CONTRACT.md](docs/INTEGRATION_CONTRACT.md) | SmartDukaan Connect adapter boundary, reported vs. unverified status |
| [SECURITY_MODEL.md](docs/SECURITY_MODEL.md) | Auth, sessions, tenant isolation, validation, backups, threat mitigations |
| [ZERO_COST_AUDIT.md](docs/ZERO_COST_AUDIT.md) | Dependency license & cost audit, infrastructure verification gaps |
| [TEST_STRATEGY.md](docs/TEST_STRATEGY.md) | Unit, integration, tenant-isolation, job-recovery, and E2E test plan |
| [DEVELOPMENT_ROADMAP.md](docs/DEVELOPMENT_ROADMAP.md) | Phased implementation plan from Phase 1 to V1 launch readiness |
| [REQUIREMENTS_TRACEABILITY.md](docs/REQUIREMENTS_TRACEABILITY.md) | Full FR-01 through FR-32 mapping to modules, schema, APIs, jobs, tests |
| [PHASE_0_REPORT.md](docs/PHASE_0_REPORT.md) | Executive Phase 0 summary, open questions, assumptions, Phase 1 gate |

---

## Repository Isolation

This repository (`e:\Gym Owner Project`) is strictly separate from SmartDukaan. SmartDukaan source code is not present in this workspace and must not be modified.

## Stop Condition

No Phase 1 implementation work should begin until an independent reviewer and the product owner approve this Phase 0 documentation package.
