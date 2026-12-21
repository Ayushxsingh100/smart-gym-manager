# System Architecture — Smart Gym Manager (Phase 0.1)

## 1. Architectural Style

Smart Gym Manager uses a **modular monolith** in TypeScript (Next.js App Router + companion worker process) backed by a single **PostgreSQL 15+** database.

- **No n8n, no Redis, no microservices, no paid APIs.**
- Single-database ACID transactions cover renewals, payments, reversals, task cancellations, and audit entries.
- Domain modules: `auth`, `gyms`, `members`, `plans`, `memberships`, `fees`, `reminders`, `dashboard`, `reports`, `audit`, `automation`, `integration`.

---

## 2. High-Level System Diagram

```mermaid
flowchart TB
    Owner["Gym Owner\n(Mobile / Tablet / Desktop)"]
    Web["Next.js App Router\n(Mobile-First UI + /api/v1/*)"]
    Auth["Auth & Session Layer\n(Async scrypt + __Host- HttpOnly Cookie\n+ Origin/CSRF + Rate Limit)"]
    Domain["Domain Services (TypeScript)\nmembers | plans | memberships | fees | reminders | reports"]
    Worker["Native Worker Process\n(Fenced Leases + Catch-up + IST Scheduler)"]
    DB[("PostgreSQL 15+\nLeast-Privilege Roles + RLS\n+ btree_gist Exclusion\n+ Persistent Job Queue")]
    WA["WhatsApp App / Web\n(wa.me Deep Link — Manual Send)"]
    Adapter["SmartDukaanConnectAdapter\n(Disabled in V1)"]

    Owner -->|"HTTPS"| Web
    Web --> Auth --> Domain
    Domain -->|"sgm_app (NOBYPASSRLS)\nSET LOCAL app.current_gym_id"| DB
    Worker -->|"sgm_worker\nFenced FOR UPDATE SKIP LOCKED"| DB
    Web -.->|"wa.me link"| Owner
    Owner -.->|"Manual send"| WA
    Domain -.->|"Port interface"| Adapter
```

---

## 3. Target Repository Layout (Phase 1+ Only — Not Created Yet)

```text
smart-gym-manager/
├── src/
│   ├── app/                    # Next.js App Router pages & /api/v1/* route handlers
│   ├── modules/
│   │   ├── auth/               # Login, logout, setup/reset tokens, async scrypt, sessions
│   │   ├── gyms/               # Gym settings, magic-byte validated logo upload
│   │   ├── members/            # CRUD, search, CSV dry-run preview & commit, export
│   │   ├── plans/              # Membership plans (duration_days, price_paise >= 0)
│   │   ├── memberships/        # Effective status, scheduled early renewal, overlap guards
│   │   ├── fees/               # Obligations, append-only payments, opening balances, reversals
│   │   ├── reminders/          # Follow-up queue, templates, wa.me links, outcomes
│   │   ├── dashboard/          # Live KPIs & filters
│   │   ├── reports/            # Daily snapshots (honest capture_mode), monthly, renewals, CSV
│   │   └── audit/              # Append-only audit log writer with redaction
│   ├── automation/
│   │   ├── scheduler.ts        # Asia/Kolkata 08:00 scheduling & catch-up
│   │   ├── worker.ts           # Fenced lease runner, backoff retries, graceful shutdown
│   │   └── workflows/          # expiry-monitoring, renewal-followups, daily-summary
│   ├── integration/
│   │   ├── types.ts            # Port interfaces & operating-mode guard
│   │   ├── standalone.ts       # Active V1 adapter
│   │   └── smartdukaan.ts      # Disabled stub (INTEGRATION_ENABLED=false)
│   ├── lib/
│   │   ├── db.ts               # Role-separated pools + withTenantTx() helper
│   │   ├── money.ts            # BIGINT paise helpers + stringified JSON serialization
│   │   ├── dates.ts            # Pure Asia/Kolkata calendar date & inclusive period helpers
│   │   ├── phone.ts            # Indian +91 & explicit international normalization
│   │   ├── image-check.ts      # Magic-byte header validation & safe dimension check
│   │   ├── csv.ts              # Safe CSV parsing/export with formula escaping
│   │   └── validation.ts       # Zod schemas
│   ├── scripts/
│   │   └── provision-gym.ts    # Operator CLI: create gym, owner, setup/reset tokens
│   └── worker-main.ts          # Worker entry point
├── db/
│   └── migrations/             # Forward-only SQL migrations (run via sgm_migrator)
├── tests/                      # Unit, DB/RLS integration, fencing, E2E
└── docs/                       # Phase 0 & Phase 0.1 documentation
```

---

## 4. Operating Modes & Authoritative Boundaries

- **Standalone Mode (V1 Only Active Mode):**
  - Enforced by `INTEGRATION_ENABLED=false` **AND** PostgreSQL constraints/triggers (`chk_v1_standalone_only` on `gyms`, `authority_source = 'gym_manager'` checks on financial tables).
  - Smart Gym Manager owns gyms, members, plans, memberships, fee obligations, append-only payment records, reminders, and reports.
- **Integrated Mode (Future Only — Disabled in V1):**
  - SmartDukaan will own confirmed financial records and authoritative financial reporting.
  - Smart Gym Manager will own operational reminders and follow-up outcomes.
  - Requires source inspection, contract tests, ID mapping, and reconciliation before activation.

---

## 5. JSON Serialization Boundary for `BIGINT` Currency

JavaScript `number` loses precision above `2^53 - 1`. Every REST API endpoint serializes monetary fields (`*_paise`) as **decimal integer strings**:
```json
{
  "amount_due_paise": "150000",
  "amount_paid_paise": "50000",
  "outstanding_paise": "100000",
  "currency_code": "INR"
}
```
Input payloads accept decimal integer strings (validated by `zod`: `/^(0|[1-9][0-9]*)$/` for dues/payments, signed integer only in internal reversal logic).

---

## 6. REST API Boundary Updates (Phase 0.1)

- `POST /api/v1/auth/setup-password` — Complete initial setup using single-use operator token.
- `POST /api/v1/auth/reset-password` — Complete operator-assisted reset using single-use token (revokes all sessions).
- `POST /api/v1/members/import/preview` — Dry-run CSV validation, duplicate report, opening-balance summary (zero DB writes).
- `POST /api/v1/members/import/commit` — Explicit owner confirmation executing previewed import atomically.
- `POST /api/v1/memberships/:id/renew` — Requires independent `renewal_idempotency_key`; creates `scheduled` period on early renewal; blocks if a future `scheduled` period already exists.
- `POST /api/v1/payments/:paymentId/reverse` — Creates audited `reversal` ledger entry (`amount_paise < 0`, `reverses_payment_id`); never deletes original payment row.
- `GET /api/v1/reports/daily` — Returns `capture_mode` (`scheduled_snapshot` | `delayed_catchup` | `reconstructed`) and `generated_at` alongside metrics.
