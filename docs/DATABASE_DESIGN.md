# Database Design — Smart Gym Manager (Phase 0.1)

- **Engine:** PostgreSQL 15+ (requires standard bundled extension `btree_gist` for `EXCLUDE` overlap constraints)
- **Primary Keys:** Stable `UUID` (application-generated UUIDv7 recommended)
- **Currency:** Exact `BIGINT` minor units (`*_paise`, `INR`), serialized as decimal strings at JSON boundaries
- **Dates:** `TIMESTAMPTZ` (UTC) for instants; `DATE` for inclusive calendar periods in gym timezone (`Asia/Kolkata`)
- **Authoritative Payment Ledger:** `payment_records` (append-only; supports `manual_payment`, `opening_balance`, and `reversal`). `fee_obligations.amount_paid_paise` is a transaction-synchronized cache enforced by trigger/consistency checks.
- **Standalone Authority:** Enforced at **both** database level (`chk_v1_standalone_only`, trigger verifying `gyms.operating_mode = 'standalone'`) and application level.

---

## 1. Required Extension

```sql
CREATE EXTENSION IF NOT EXISTS btree_gist;
```

---

## 2. Complete Revised Schema SQL

```sql
-- 1. gyms
CREATE TABLE gyms (
    id                   UUID PRIMARY KEY,
    name                 TEXT NOT NULL,
    phone_e164           TEXT,
    email                TEXT,
    address              TEXT,
    logo_mime_type       TEXT CHECK (logo_mime_type IS NULL OR logo_mime_type IN ('image/png', 'image/jpeg', 'image/webp')),
    logo_bytes           BYTEA CHECK (logo_bytes IS NULL OR octet_length(logo_bytes) <= 262144),
    timezone             TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    currency_code        CHAR(3) NOT NULL DEFAULT 'INR',
    expiring_window_days INTEGER NOT NULL DEFAULT 7 CHECK (expiring_window_days BETWEEN 1 AND 30),
    operating_mode       TEXT NOT NULL DEFAULT 'standalone'
                         CHECK (operating_mode IN ('standalone', 'integrated')),
    CONSTRAINT chk_v1_standalone_only CHECK (operating_mode = 'standalone'),
    created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. users
CREATE TABLE users (
    id                 UUID PRIMARY KEY,
    gym_id             UUID NOT NULL REFERENCES gyms(id) ON DELETE RESTRICT,
    email              TEXT NOT NULL,
    full_name          TEXT NOT NULL,
    password_hash      TEXT, -- NULL until owner completes initial setup token
    role               TEXT NOT NULL DEFAULT 'owner' CHECK (role IN ('owner')),
    is_active          BOOLEAN NOT NULL DEFAULT TRUE,
    failed_login_count INTEGER NOT NULL DEFAULT 0,
    locked_until       TIMESTAMPTZ,
    last_login_at      TIMESTAMPTZ,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (gym_id, id),
    UNIQUE (email)
);
CREATE UNIQUE INDEX idx_users_email_lower ON users (lower(email));

-- 3. password_action_tokens (single-use operator-issued setup & reset tokens — Q-01)
CREATE TABLE password_action_tokens (
    id          UUID PRIMARY KEY,
    gym_id      UUID NOT NULL,
    user_id     UUID NOT NULL,
    purpose     TEXT NOT NULL CHECK (purpose IN ('initial_setup', 'operator_reset')),
    token_hash  TEXT NOT NULL UNIQUE, -- SHA-256 of 32-byte random token
    expires_at  TIMESTAMPTZ NOT NULL,
    used_at     TIMESTAMPTZ,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    FOREIGN KEY (gym_id, user_id) REFERENCES users(gym_id, id) ON DELETE CASCADE
);
CREATE INDEX idx_pat_user_purpose ON password_action_tokens (user_id, purpose) WHERE used_at IS NULL;

-- 4. sessions (same-gym composite FK to users)
CREATE TABLE sessions (
    id          UUID PRIMARY KEY,
    gym_id      UUID NOT NULL,
    user_id     UUID NOT NULL,
    token_hash  TEXT NOT NULL UNIQUE, -- SHA-256 of opaque 32-byte random token
    expires_at  TIMESTAMPTZ NOT NULL,
    revoked_at  TIMESTAMPTZ,
    ip_address  TEXT,
    user_agent  TEXT,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    FOREIGN KEY (gym_id, user_id) REFERENCES users(gym_id, id) ON DELETE CASCADE
);
CREATE INDEX idx_sessions_user_active ON sessions (gym_id, user_id) WHERE revoked_at IS NULL;
CREATE INDEX idx_sessions_expires ON sessions (expires_at);

-- 5. membership_plans (allows price_paise = 0 for complimentary/trial plans)
CREATE TABLE membership_plans (
    id            UUID PRIMARY KEY,
    gym_id        UUID NOT NULL REFERENCES gyms(id) ON DELETE RESTRICT,
    name          TEXT NOT NULL,
    duration_days INTEGER NOT NULL CHECK (duration_days BETWEEN 1 AND 3660),
    price_paise   BIGINT NOT NULL CHECK (price_paise >= 0),
    is_active     BOOLEAN NOT NULL DEFAULT TRUE,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (gym_id, id),
    UNIQUE (gym_id, name)
);

-- 6. members (normalized phone_e164 — Q-05)
CREATE TABLE members (
    id               UUID PRIMARY KEY,
    gym_id           UUID NOT NULL REFERENCES gyms(id) ON DELETE RESTRICT,
    member_code      TEXT,
    full_name        TEXT NOT NULL,
    phone_e164       TEXT NOT NULL CHECK (phone_e164 ~ '^\+[1-9][0-9]{7,14}$'),
    phone_display    TEXT NOT NULL,
    notes            TEXT,
    is_archived      BOOLEAN NOT NULL DEFAULT FALSE,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (gym_id, id),
    UNIQUE (gym_id, phone_e164)
);
CREATE INDEX idx_members_gym_name ON members (gym_id, lower(full_name));

-- 7. memberships (scheduled future state, no overlap, independent renewal idempotency)
CREATE TABLE memberships (
    id                      UUID PRIMARY KEY,
    gym_id                  UUID NOT NULL REFERENCES gyms(id) ON DELETE RESTRICT,
    member_id               UUID NOT NULL,
    plan_id                 UUID NOT NULL,
    previous_membership_id  UUID,
    plan_name_snapshot      TEXT NOT NULL,
    duration_days_snapshot  INTEGER NOT NULL CHECK (duration_days_snapshot >= 1),
    start_date              DATE NOT NULL,
    end_date                DATE NOT NULL CHECK (end_date >= start_date),
    -- Stored status is synchronized by workflow/triggers; reads ALWAYS use v_memberships_effective
    status                  TEXT NOT NULL CHECK (status IN ('scheduled', 'active', 'expiring', 'expired', 'completed')),
    renewal_type            TEXT NOT NULL DEFAULT 'initial'
                            CHECK (renewal_type IN ('initial', 'early_renewal', 'expired_renewal', 'csv_import')),
    renewal_idempotency_key TEXT NOT NULL, -- Independent of payment idempotency
    deferred_fee_approved   BOOLEAN NOT NULL DEFAULT FALSE,
    deferred_fee_note       TEXT,
    renewed_by_user_id      UUID,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK ((renewal_type IN ('initial', 'csv_import')) OR (renewed_by_user_id IS NOT NULL)),
    CHECK ((deferred_fee_approved = FALSE) OR (deferred_fee_note IS NOT NULL AND length(trim(deferred_fee_note)) > 0)),
    UNIQUE (gym_id, id),
    UNIQUE (gym_id, id, member_id),
    UNIQUE (gym_id, renewal_idempotency_key),
    -- Prevent duplicate renewal successors for the same prior membership
    UNIQUE (gym_id, previous_membership_id),
    -- Prevent ANY overlapping inclusive membership periods for the same member
    EXCLUDE USING gist (
        gym_id WITH =,
        member_id WITH =,
        daterange(start_date, end_date, '[]') WITH &&
    ),
    FOREIGN KEY (gym_id, member_id) REFERENCES members(gym_id, id) ON DELETE RESTRICT,
    FOREIGN KEY (gym_id, plan_id) REFERENCES membership_plans(gym_id, id) ON DELETE RESTRICT,
    FOREIGN KEY (gym_id, previous_membership_id, member_id) REFERENCES memberships(gym_id, id, member_id) ON DELETE RESTRICT,
    FOREIGN KEY (gym_id, renewed_by_user_id) REFERENCES users(gym_id, id) ON DELETE RESTRICT
);
CREATE INDEX idx_memberships_gym_member_dates ON memberships (gym_id, member_id, start_date DESC, end_date DESC);
CREATE INDEX idx_memberships_gym_dates ON memberships (gym_id, start_date, end_date);

-- 8. fee_obligations (linked strictly to same gym, membership & member)
CREATE TABLE fee_obligations (
    id                UUID PRIMARY KEY,
    gym_id            UUID NOT NULL REFERENCES gyms(id) ON DELETE RESTRICT,
    membership_id     UUID NOT NULL,
    member_id         UUID NOT NULL,
    amount_due_paise  BIGINT NOT NULL CHECK (amount_due_paise >= 0),
    -- Synchronized cache of SUM(payment_records.amount_paise); ledger is authoritative
    amount_paid_paise BIGINT NOT NULL DEFAULT 0 CHECK (amount_paid_paise >= 0),
    status            TEXT NOT NULL CHECK (status IN ('unpaid', 'partially_paid', 'paid')),
    due_date          DATE NOT NULL,
    authority_source  TEXT NOT NULL DEFAULT 'gym_manager'
                      CHECK (authority_source IN ('gym_manager', 'smartdukaan')),
    CONSTRAINT chk_v1_fee_standalone_authority CHECK (authority_source = 'gym_manager'),
    CHECK (amount_paid_paise <= amount_due_paise),
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (gym_id, id),
    UNIQUE (gym_id, membership_id),
    UNIQUE (gym_id, id, membership_id, member_id),
    FOREIGN KEY (gym_id, membership_id, member_id) REFERENCES memberships(gym_id, id, member_id) ON DELETE RESTRICT
);
CREATE INDEX idx_fees_gym_status ON fee_obligations (gym_id, status, due_date);

-- 9. payment_records (append-only authoritative ledger; opening balances & reversals)
CREATE TABLE payment_records (
    id                  UUID PRIMARY KEY,
    gym_id              UUID NOT NULL REFERENCES gyms(id) ON DELETE RESTRICT,
    fee_obligation_id   UUID NOT NULL,
    membership_id       UUID NOT NULL,
    member_id           UUID NOT NULL,
    entry_type          TEXT NOT NULL CHECK (entry_type IN ('manual_payment', 'opening_balance', 'reversal')),
    amount_paise        BIGINT NOT NULL,
    reverses_payment_id UUID,
    reversal_reason     TEXT,
    payment_date        DATE NOT NULL,
    payment_method_note TEXT,
    reference_note      TEXT,
    authority_source    TEXT NOT NULL DEFAULT 'gym_manager'
                        CHECK (authority_source IN ('gym_manager', 'smartdukaan')),
    CONSTRAINT chk_v1_payment_standalone_authority CHECK (authority_source = 'gym_manager'),
    CHECK (
        (entry_type IN ('manual_payment', 'opening_balance') AND amount_paise > 0 AND reverses_payment_id IS NULL)
        OR
        (entry_type = 'reversal' AND amount_paise < 0 AND reverses_payment_id IS NOT NULL AND length(trim(COALESCE(reversal_reason, ''))) > 0)
    ),
    idempotency_key     TEXT NOT NULL,
    recorded_by_user_id UUID NOT NULL,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (gym_id, id),
    UNIQUE (gym_id, id, fee_obligation_id, membership_id, member_id),
    UNIQUE (gym_id, idempotency_key),
    -- Prevent reversing the same payment record more than once
    UNIQUE (gym_id, reverses_payment_id),
    FOREIGN KEY (gym_id, fee_obligation_id, membership_id, member_id)
        REFERENCES fee_obligations(gym_id, id, membership_id, member_id) ON DELETE RESTRICT,
    FOREIGN KEY (gym_id, reverses_payment_id, fee_obligation_id, membership_id, member_id)
        REFERENCES payment_records(gym_id, id, fee_obligation_id, membership_id, member_id) ON DELETE RESTRICT,
    FOREIGN KEY (gym_id, recorded_by_user_id) REFERENCES users(gym_id, id) ON DELETE RESTRICT
);
CREATE INDEX idx_payments_gym_date_type ON payment_records (gym_id, payment_date DESC, entry_type);
CREATE INDEX idx_payments_obligation ON payment_records (gym_id, fee_obligation_id);

-- 10. follow_up_tasks (same-gym composite FKs to membership+member and completing user)
CREATE TABLE follow_up_tasks (
    id                   UUID PRIMARY KEY,
    gym_id               UUID NOT NULL REFERENCES gyms(id) ON DELETE RESTRICT,
    membership_id        UUID NOT NULL,
    member_id            UUID NOT NULL,
    milestone            TEXT NOT NULL CHECK (milestone IN ('D-7', 'D-2', 'D0', 'D+3', 'D+5')),
    channel              TEXT NOT NULL CHECK (channel IN ('whatsapp_manual', 'phone_call')),
    scheduled_for_date   DATE NOT NULL,
    is_catchup           BOOLEAN NOT NULL DEFAULT FALSE,
    status               TEXT NOT NULL DEFAULT 'pending'
                         CHECK (status IN ('pending', 'whatsapp_opened', 'completed', 'cancelled_renewed', 'skipped')),
    message_text         TEXT,
    whatsapp_opened_at   TIMESTAMPTZ,
    outcome              TEXT CHECK (outcome IN (
                             'will_renew', 'renewed', 'callback_requested',
                             'no_response', 'not_interested', 'invalid_number', 'owner_marked_sent'
                         )),
    outcome_note         TEXT,
    completed_by_user_id UUID,
    completed_at         TIMESTAMPTZ,
    cancelled_reason     TEXT,
    created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (gym_id, membership_id, milestone),
    FOREIGN KEY (gym_id, membership_id, member_id) REFERENCES memberships(gym_id, id, member_id) ON DELETE RESTRICT,
    FOREIGN KEY (gym_id, completed_by_user_id) REFERENCES users(gym_id, id) ON DELETE RESTRICT
);
CREATE INDEX idx_follow_ups_gym_status_date ON follow_up_tasks (gym_id, status, scheduled_for_date);

-- 11. daily_business_summaries (honest capture_mode distinguishing snapshot vs catch-up)
CREATE TABLE daily_business_summaries (
    id                         UUID PRIMARY KEY,
    gym_id                     UUID NOT NULL REFERENCES gyms(id) ON DELETE RESTRICT,
    report_date                DATE NOT NULL,
    capture_mode               TEXT NOT NULL
                               CHECK (capture_mode IN ('scheduled_snapshot', 'delayed_catchup', 'reconstructed')),
    total_members              INTEGER NOT NULL,
    active_members             INTEGER NOT NULL, -- active + expiring (excludes scheduled)
    scheduled_members          INTEGER NOT NULL DEFAULT 0,
    expiring_members           INTEGER NOT NULL,
    expired_members            INTEGER NOT NULL, -- excludes completed periods with a successor
    prev_day_collections_paise BIGINT NOT NULL,  -- excludes entry_type = 'opening_balance'
    outstanding_fees_paise     BIGINT NOT NULL,
    pending_follow_ups         INTEGER NOT NULL,
    generated_at               TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (gym_id, report_date)
);
CREATE INDEX idx_daily_summaries_gym_date ON daily_business_summaries (gym_id, report_date DESC);

-- 12. background_jobs (lease fencing tokens)
CREATE TABLE background_jobs (
    id              UUID PRIMARY KEY,
    gym_id          UUID REFERENCES gyms(id) ON DELETE CASCADE,
    job_type        TEXT NOT NULL CHECK (job_type IN ('expiry_monitoring', 'daily_business_summary', 'session_cleanup')),
    business_date   DATE,
    idempotency_key TEXT NOT NULL UNIQUE,
    payload         JSONB NOT NULL DEFAULT '{}'::jsonb,
    status          TEXT NOT NULL DEFAULT 'queued'
                    CHECK (status IN ('queued', 'running', 'succeeded', 'retry_scheduled', 'failed_terminal')),
    attempts        INTEGER NOT NULL DEFAULT 0,
    max_attempts    INTEGER NOT NULL DEFAULT 5,
    run_after       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    locked_by       TEXT,
    lease_token     UUID,
    fence_token     BIGINT NOT NULL DEFAULT 0,
    locked_until    TIMESTAMPTZ,
    last_error      TEXT,
    completed_at    TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_jobs_claimable ON background_jobs (status, run_after)
    WHERE status IN ('queued', 'retry_scheduled');
CREATE INDEX idx_jobs_expired_lease ON background_jobs (locked_until)
    WHERE status = 'running';

-- 13. job_execution_logs
CREATE TABLE job_execution_logs (
    id             UUID PRIMARY KEY,
    job_id         UUID NOT NULL REFERENCES background_jobs(id) ON DELETE CASCADE,
    attempt_number INTEGER NOT NULL,
    fence_token    BIGINT NOT NULL,
    worker_id      TEXT NOT NULL,
    started_at     TIMESTAMPTZ NOT NULL,
    finished_at    TIMESTAMPTZ,
    outcome        TEXT NOT NULL CHECK (outcome IN ('running', 'succeeded', 'failed', 'lease_lost')),
    error_message  TEXT,
    metrics        JSONB NOT NULL DEFAULT '{}'::jsonb
);

-- 14. audit_logs (same-gym actor FK)
CREATE TABLE audit_logs (
    id            UUID PRIMARY KEY,
    gym_id        UUID NOT NULL REFERENCES gyms(id) ON DELETE RESTRICT,
    actor_user_id UUID,
    actor_type    TEXT NOT NULL CHECK (actor_type IN ('owner', 'system_job', 'operator', 'integration')),
    action        TEXT NOT NULL,
    entity_type   TEXT NOT NULL,
    entity_id     UUID,
    metadata      JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK ((actor_type = 'owner' AND actor_user_id IS NOT NULL) OR (actor_type <> 'owner')),
    FOREIGN KEY (gym_id, actor_user_id) REFERENCES users(gym_id, id) ON DELETE RESTRICT
);
CREATE INDEX idx_audit_gym_created ON audit_logs (gym_id, created_at DESC);

-- 15. integration_entity_mappings (future SmartDukaan only; unused in V1)
CREATE TABLE integration_entity_mappings (
    id                 UUID PRIMARY KEY,
    gym_id             UUID NOT NULL REFERENCES gyms(id) ON DELETE RESTRICT,
    provider           TEXT NOT NULL CHECK (provider IN ('smartdukaan')),
    entity_type        TEXT NOT NULL CHECK (entity_type IN ('gym', 'member', 'plan', 'membership', 'payment')),
    local_entity_id    UUID NOT NULL,
    external_entity_id TEXT NOT NULL,
    sync_status        TEXT NOT NULL DEFAULT 'pending_verification',
    last_reconciled_at TIMESTAMPTZ,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (gym_id, provider, entity_type, local_entity_id),
    UNIQUE (gym_id, provider, entity_type, external_entity_id)
);

-- 16. login_rate_limits (DB-backed so rate limits work across restarts/processes)
CREATE TABLE login_rate_limits (
    bucket_key     TEXT PRIMARY KEY, -- e.g. 'ip:<hash>' or 'email:<hash>'
    attempt_count  INTEGER NOT NULL DEFAULT 0,
    window_start   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    blocked_until  TIMESTAMPTZ
);
```

---

## 3. Effective Membership Computation Rule (Read-Time Safety)

All dashboard, reminder, and UI queries compute effectiveness using **inclusive `start_date` and inclusive `end_date`** in the gym's timezone (default `Asia/Kolkata`), plus whether a successor exists (`EXISTS (SELECT 1 FROM memberships s WHERE s.gym_id = m.gym_id AND s.previous_membership_id = m.id)`):
- `d < m.start_date` → `'scheduled'`
- `m.start_date <= d AND d <= m.end_date AND (m.end_date - d) <= g.expiring_window_days` → `'expiring'`
- `m.start_date <= d AND d <= m.end_date` → `'active'`
- `d > m.end_date AND has_successor` → `'completed'`
- `d > m.end_date AND NOT has_successor` → `'expired'`

---

## 4. Row-Level Security (RLS) Default-Deny Pattern

```sql
ALTER TABLE members ENABLE ROW LEVEL SECURITY;
ALTER TABLE members FORCE ROW LEVEL SECURITY;

CREATE POLICY members_tenant_isolation ON members
    USING (gym_id = NULLIF(current_setting('app.current_gym_id', true), '')::uuid)
    WITH CHECK (gym_id = NULLIF(current_setting('app.current_gym_id', true), '')::uuid);
```
*(Apply identical default-deny policies across all tenant-scoped tables: `gyms` (`id = ...`), `users`, `password_action_tokens`, `sessions`, `membership_plans`, `members`, `memberships`, `fee_obligations`, `payment_records`, `follow_up_tasks`, `daily_business_summaries`, `audit_logs`, `integration_entity_mappings`.)*
- When `app.current_gym_id` is unset or empty, `NULLIF(...)` evaluates to `NULL`, denying **all rows** (fail-closed default-deny).

---

## 5. Immutability & Standalone Triggers
- Prevent `DELETE` or `UPDATE` of financial history rows on `payment_records` (corrections must use `entry_type = 'reversal'`).
- Synchronize/verify `fee_obligations.amount_paid_paise = COALESCE((SELECT SUM(amount_paise) FROM payment_records WHERE fee_obligation_id = NEW.fee_obligation_id), 0)` inside the payment/reversal transaction.
- Collections query rule:
```sql
SELECT COALESCE(SUM(amount_paise), 0) AS collections_paise
FROM payment_records
WHERE gym_id = $1
  AND payment_date BETWEEN $2 AND $3
  AND entry_type IN ('manual_payment', 'reversal');
-- NOTE: 'opening_balance' is strictly excluded; reversals of opening balances must
-- be excluded from new collections by checking the reversed row's entry_type.
```
*(For complete accuracy, a reversal of an `opening_balance` row is excluded from new collections by joining `payment_records orig ON orig.id = p.reverses_payment_id` and requiring `orig.entry_type = 'manual_payment'` when counting reversals inside collections!)*
