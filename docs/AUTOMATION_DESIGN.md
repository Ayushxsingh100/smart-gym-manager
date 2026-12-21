# Automation Design — Smart Gym Manager (Phase 0.1)

> **Change D Compliance:** n8n is **completely removed**. All four original workflows run natively in TypeScript backed by PostgreSQL persistent jobs (`background_jobs` + `job_execution_logs`).

---

## 1. Execution Model, Lease Ownership & Fencing

To guarantee a stale/paused worker can **never** overwrite or complete a job after another worker reclaims it, every claim increments a monotonic **`fence_token BIGINT`** and assigns a fresh **`lease_token UUID`**.

### Claiming SQL (Atomic + Fenced)
```sql
WITH next_job AS (
    SELECT id
    FROM background_jobs
    WHERE (status IN ('queued', 'retry_scheduled') AND run_after <= NOW())
       OR (status = 'running' AND locked_until < NOW())
    ORDER BY run_after ASC, created_at ASC
    LIMIT 1
    FOR UPDATE SKIP LOCKED
)
UPDATE background_jobs j
SET status       = 'running',
    locked_by    = $1,
    lease_token  = $2,                  -- fresh random UUID
    fence_token  = j.fence_token + 1,   -- monotonic fencing token
    locked_until = NOW() + INTERVAL '2 minutes',
    attempts     = j.attempts + 1,
    updated_at   = NOW()
FROM next_job
WHERE j.id = next_job.id
RETURNING j.*;
```

### Fenced Completion / Retry / Heartbeat
Every status update **must** include the lease and fence guard inside the **same database transaction** as the job's side effects:
```sql
UPDATE background_jobs
SET status       = 'succeeded',
    completed_at = NOW(),
    locked_by    = NULL,
    lease_token  = NULL,
    locked_until = NULL,
    updated_at   = NOW()
WHERE id          = $1
  AND status      = 'running'
  AND lease_token = $2
  AND fence_token = $3;
```
- If `rowCount === 0`, the worker has lost ownership (`LeaseLostError`): it **immediately rolls back** the transaction so zero stale side effects commit, and logs `outcome = 'lease_lost'` in `job_execution_logs`.
- Long-running jobs extend leases via fenced heartbeat (`locked_until = NOW() + INTERVAL '2 minutes' WHERE id=$1 AND lease_token=$2 AND fence_token=$3`).
- Retries use exponential backoff (`1m`, `5m`, `15m`, `60m`, `3h`) up to `max_attempts = 5`, then `failed_terminal`.

---

## 2. The Four Automation Workflows (Revised)

### Workflow 1: Expiry Monitoring (`expiry_monitoring`)
- **Trigger:** Daily at **08:00 AM `Asia/Kolkata`** (+ missed-job catch-up on worker startup/tick).
- **Idempotency key:** `expiry_monitoring:{gym_id}:{business_date}`.
- **Execution (single tenant-scoped DB transaction using `SET LOCAL app.current_gym_id`):**
  1. Recompute effective statuses dynamically against `business_date` using **both inclusive `start_date` and inclusive `end_date`** plus successor existence (`scheduled`, `active`, `expiring`, `expired`, `completed`). Sync stored `memberships.status` cache for indexing convenience.
  2. Ignore `completed` periods (those whose `end_date < business_date` AND that already have a successor renewal).
  3. Invoke Workflow 2 reminder evaluation for non-archived members without a successor renewal period.
  4. Enqueue `daily_business_summary` for the same `gym_id` and `business_date` (`ON CONFLICT DO NOTHING`) carrying `scheduled_snapshot` vs. `delayed_catchup` flag based on whether execution is within the scheduled morning window (e.g., before 12:00 IST on `business_date`).
  5. Complete job with fenced update in the same transaction; write `audit_logs` entry.

### Workflow 2: Renewal Follow-ups (Q-04 Latest-Missed-Milestone Catch-up)
- **Milestones (proposed V1 default):** `D-7`, `D-2`, `D0`, `D+3` (`whatsapp_manual`), `D+5` (`phone_call`).
- **Eligibility:** Membership must have NO successor renewal (`NOT EXISTS (... previous_membership_id = m.id)`) and member must not be archived.
- **Latest-relevant-missed catch-up rule (Q-04):**
  - Let `delta = m.end_date - business_date`.
  - Determine the **latest milestone already reached** (smallest `offset` ≥ `delta` among `{7, 2, 0, -3, -5}`):
    - If `delta == 7` → `D-7`
    - If `delta in [2, 6]` → latest reached is `D-7` (if `D-7` was missed) or `D-2` when `delta == 2`
    - If `delta in [0, 1]` → `D-2` (if missed) or `D0` when `delta == 0`
    - If `delta in [-2, -1]` → `D0` (if missed)
    - If `delta in [-4, -3]` → `D+3` (if missed)
    - If `delta <= -5` → `D+5`
  - Insert **only that single latest milestone** if not already present (`ON CONFLICT (gym_id, membership_id, milestone) DO NOTHING`). Mark `is_catchup = TRUE` when `delta != exact_offset`.
  - **Result:** Never floods the owner with stale backlogged reminders; never duplicates already-created tasks.
- **Manual WhatsApp & honesty (FR-19, FR-20):** Deep link uses normalized `phone_e164` digits (stripped `+`). Opening logs `whatsapp_opened_at` and `status = 'whatsapp_opened'`, **never** `"delivered"`.

### Workflow 3: Membership Renewal (Scheduled Future Period)
- **Trigger:** Synchronous owner action (`POST /api/v1/memberships/:id/renew`).
- **Idempotency:** Independent `renewal_idempotency_key` (`UNIQUE (gym_id, renewal_idempotency_key)`) + `UNIQUE (gym_id, previous_membership_id)` so repeated renewal requests never create duplicate future periods even without a payment row.
- **Steps (single ACID transaction):**
  1. Lock target membership `FOR UPDATE`, verify same `gym_id`, verify no existing successor (`previous_membership_id = target.id`) and no existing `scheduled` future membership for the member (`409 Conflict` if one already exists in V1).
  2. Verify fee satisfaction confirmation (FR-15 / Q-03): default full payment satisfied; if owner enables deferred-fee exception, require `deferred_fee_approved = true` and non-empty `deferred_fee_note`.
  3. Compute next period:
     - **Early renewal (`business_date <= current.end_date`):**
       - `current` stays **valid** until `current.end_date` (NOT invalidated!).
       - `new_start_date = current.end_date + 1 day`, `status = 'scheduled'`, `renewal_type = 'early_renewal'`.
     - **Expired renewal (`business_date > current.end_date`):**
       - `new_start_date = owner_approved_start_date` (default `business_date`, must be `> current.end_date`).
       - `renewal_type = 'expired_renewal'`, `status` computed from `new_start_date`/`new_end_date`.
     - `new_end_date = new_start_date + (duration_days - 1)`.
  4. Overlap check enforced both in app and by PostgreSQL `EXCLUDE USING gist (gym_id =, member_id =, daterange(start_date, end_date, '[]') &&)`.
  5. Create `fee_obligations` (zero-price plan → `amount_due_paise = 0`, `amount_paid_paise = 0`, `status = 'paid'`). Record optional `manual_payment` in `payment_records` with its own payment `idempotency_key`.
  6. Cancel obsolete follow-up tasks (`pending`, `whatsapp_opened`) on `current.id` → `status = 'cancelled_renewed'`, `cancelled_reason = 'membership_renewed'`.
  7. Write `audit_logs` entry.

### Workflow 4: Daily Business Summary (`daily_business_summary`)
- **Trigger:** Daily at **08:00 AM `Asia/Kolkata`**, chained after Workflow 1 succeeds for the same `gym_id` + `business_date`.
- **Idempotency key:** `daily_business_summary:{gym_id}:{business_date}`.
- **Report Honesty Classification:**
  - **Current Dashboard:** Always live data computed on read.
  - **`scheduled_snapshot`:** Generated during the scheduled morning window on the actual `report_date`.
  - **`delayed_catchup`:** Generated late on `report_date` after worker downtime (clearly badged in UI with `generated_at`).
  - **`reconstructed`:** Generated retroactively for a past `report_date` (never presented as an exact point-in-time historical snapshot).
- **Collections rule:** `prev_day_collections_paise` sums `manual_payment` entries and `reversal` entries that reverse a `manual_payment`. **Strictly excludes `opening_balance` imports and reversals of `opening_balance` imports.**
