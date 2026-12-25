import { addDays, computeEffectiveMembershipStatus, getBusinessDate } from '@/lib/dates';
import { getPool } from '@/lib/db';
import { generateUuid } from '@/modules/auth/tokens';
import { buildReminderMessage, selectLatestReminderMilestone } from './reminders';

export class LeaseLostError extends Error {
  constructor(jobId: string) {
    super(`Worker lost lease ownership for job ${jobId}`);
    this.name = 'LeaseLostError';
  }
}

export class DeadlineExceededError extends Error {
  constructor(phase: string) {
    super(`Automation deadline exceeded during ${phase}`);
    this.name = 'DeadlineExceededError';
  }
}

export interface JobExecutionBudget {
  deadlineEpochMs: number;
  statementTimeoutMs: number;
  lockTimeoutMs: number;
}

export type JobExecutionOutcome = 'succeeded' | 'failed' | 'lease_lost';

export interface ClaimedJob {
  id: string;
  gym_id: string | null;
  job_type: 'expiry_monitoring' | 'daily_business_summary' | 'session_cleanup';
  business_date: string | null;
  payload: Record<string, unknown>;
  attempts: number;
  max_attempts: number;
  lease_token: string;
  fence_token: string;
}

const BACKOFF_MINUTES = [1, 5, 15, 60, 180];
const MIN_TX_MS = 100;

export function computeRetryDelayMinutes(attemptNumber: number): number {
  const idx = Math.max(0, Math.min(attemptNumber - 1, BACKOFF_MINUTES.length - 1));
  return BACKOFF_MINUTES[idx]!;
}

/**
 * Acquires a pooled connection bounded by the remaining job budget.
 * - Clears its timer immediately on settle (zero dangling timers).
 * - If the pool is occupied past the deadline, fails with DeadlineExceededError
 *   and immediately releases any late-arriving client (zero connection leaks,
 *   zero unhandled rejections).
 */
export async function connectWithBudget<T extends { release: (err?: boolean | Error) => void }>(
  connector: () => Promise<T>,
  budget: JobExecutionBudget | undefined,
  phase: string
): Promise<T> {
  if (!budget) {
    return connector();
  }
  const rem = budget.deadlineEpochMs - Date.now();
  if (rem < MIN_TX_MS) {
    throw new DeadlineExceededError(phase);
  }
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new DeadlineExceededError(phase));
    }, rem);

    connector().then(
      (client) => {
        clearTimeout(timer);
        if (settled) {
          try {
            client.release();
          } catch {
            // already released or destroyed
          }
          return;
        }
        settled = true;
        resolve(client);
      },
      (err) => {
        clearTimeout(timer);
        if (settled) {
          return;
        }
        settled = true;
        reject(err);
      }
    );
  });
}

/**
 * Applies recalculated PostgreSQL transaction-local statement_timeout and lock_timeout
 * so slow or contended operations cancel cleanly inside PostgreSQL (zero uncancelled Promise.race).
 */
async function applyTxBudget(
  client: import('pg').PoolClient,
  budget: JobExecutionBudget | undefined,
  phase: string
): Promise<void> {
  if (!budget) return;
  const rem = budget.deadlineEpochMs - Date.now();
  if (rem < MIN_TX_MS) {
    throw new DeadlineExceededError(phase);
  }
  const stmtMs = Math.max(MIN_TX_MS, Math.min(budget.statementTimeoutMs, rem));
  const lockMs = Math.max(MIN_TX_MS, Math.min(budget.lockTimeoutMs, stmtMs));
  await client.query("SELECT set_config('statement_timeout', $1, true)", [`${stmtMs}ms`]);
  await client.query("SELECT set_config('lock_timeout', $1, true)", [`${lockMs}ms`]);
}

function isPgCancelOrLockTimeout(err: unknown): boolean {
  const code = (err as { code?: string })?.code;
  return code === '57014' || code === '55P03' || err instanceof DeadlineExceededError;
}

/**
 * Determines honest report capture_mode (Phase 0.1):
 * - Same IST day before 12:00 PM -> scheduled_snapshot
 * - Same IST day at/after 12:00 PM -> delayed_catchup
 * - Past businessDate -> reconstructed
 */
export function classifyReportCaptureMode(
  businessDate: string,
  nowInstant: Date,
  timeZone = 'Asia/Kolkata'
): 'scheduled_snapshot' | 'delayed_catchup' | 'reconstructed' {
  const currentIstDate = getBusinessDate(nowInstant, timeZone);
  if (businessDate < currentIstDate) {
    return 'reconstructed';
  }
  const hourStr = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    hour12: false,
  }).format(nowInstant);
  const hour = Number.parseInt(hourStr, 10);
  return hour < 12 ? 'scheduled_snapshot' : 'delayed_catchup';
}

export async function getCurrentHourInTimezone(nowInstant: Date, timeZone = 'Asia/Kolkata'): Promise<number> {
  const hourStr = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    hour12: false,
  }).format(nowInstant);
  return Number.parseInt(hourStr, 10);
}

/**
 * Enqueues missing daily 08:00 IST expiry_monitoring jobs (missed-job catch-up).
 * Uses a SINGLE checked-out client with deadline-aware statement/lock timeouts (safe for pool size 1).
 */
export async function enqueueMissingDailyJobs(
  nowInstant: Date = new Date(),
  budget?: JobExecutionBudget
): Promise<number> {
  const client = await connectWithBudget(() => getPool('worker').connect(), budget, 'enqueue_connect');
  let broken = false;
  try {
    await client.query('BEGIN');
    await applyTxBudget(client, budget, 'enqueue_list_gyms');

    // Uses narrow SECURITY DEFINER function so sgm_worker can schedule across gyms under FORCE RLS
    const gymsRes = await client.query('SELECT id, timezone FROM worker_list_gyms_for_scheduling()');
    let enqueued = 0;

    for (const gym of gymsRes.rows) {
      await applyTxBudget(client, budget, 'enqueue_insert_job');
      const tz = String(gym.timezone ?? 'Asia/Kolkata');
      const businessDate = getBusinessDate(nowInstant, tz);
      const hour = await getCurrentHourInTimezone(nowInstant, tz);
      if (hour < 8) {
        continue;
      }
      const idempotencyKey = `expiry_monitoring:${gym.id}:${businessDate}`;
      const res = await client.query(
        `INSERT INTO background_jobs (id, gym_id, job_type, business_date, idempotency_key, payload, status, run_after)
         VALUES ($1, $2, 'expiry_monitoring', $3, $4, '{}'::jsonb, 'queued', NOW())
         ON CONFLICT (idempotency_key) DO NOTHING`,
        [generateUuid(), gym.id, businessDate, idempotencyKey]
      );
      enqueued += res.rowCount ?? 0;
    }

    await client.query('COMMIT');
    return enqueued;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      broken = true;
    }
    if (isPgCancelOrLockTimeout(err) && budget) {
      throw new DeadlineExceededError('enqueue');
    }
    throw err;
  } finally {
    client.release(broken);
  }
}

/**
 * Claims a single job with a fresh lease_token UUID and monotonic fence_token.
 * Uses a SINGLE checked-out client with deadline-aware statement/lock timeouts.
 */
export async function claimNextJob(
  workerId: string,
  filter?: { id?: string; gymId?: string; jobType?: ClaimedJob['job_type'] },
  budget?: JobExecutionBudget
): Promise<ClaimedJob | null> {
  const leaseToken = generateUuid();
  const params: unknown[] = [workerId, leaseToken];
  const extraClauses: string[] = [];

  if (filter?.id) {
    params.push(filter.id);
    extraClauses.push(`id = $${params.length}`);
  }
  if (filter?.gymId) {
    params.push(filter.gymId);
    extraClauses.push(`gym_id = $${params.length}`);
  }
  if (filter?.jobType) {
    params.push(filter.jobType);
    extraClauses.push(`job_type = $${params.length}`);
  }

  const filterSql = extraClauses.length > 0 ? `AND ${extraClauses.join(' AND ')}` : '';
  const client = await connectWithBudget(() => getPool('worker').connect(), budget, 'claim_connect');
  let broken = false;
  try {
    await client.query('BEGIN');
    await applyTxBudget(client, budget, 'claim_next_job');

    const res = await client.query(
      `WITH next_job AS (
         SELECT id
         FROM background_jobs
         WHERE (
           (status IN ('queued', 'retry_scheduled') AND run_after <= NOW())
           OR (status = 'running' AND locked_until < NOW())
         )
         ${filterSql}
         ORDER BY run_after ASC, created_at ASC
         LIMIT 1
         FOR UPDATE SKIP LOCKED
       )
       UPDATE background_jobs j
       SET status       = 'running',
           locked_by    = $1,
           lease_token  = $2,
           fence_token  = j.fence_token + 1,
           locked_until = NOW() + INTERVAL '2 minutes',
           attempts     = j.attempts + 1,
           updated_at   = NOW()
       FROM next_job
       WHERE j.id = next_job.id
       RETURNING j.id, j.gym_id, j.job_type, j.business_date, j.payload,
                 j.attempts, j.max_attempts, j.lease_token, j.fence_token`,
      params
    );
    await client.query('COMMIT');

    const row = res.rows[0];
    if (!row) return null;
    return {
      id: String(row.id),
      gym_id: row.gym_id ? String(row.gym_id) : null,
      job_type: row.job_type,
      business_date: row.business_date ? String(row.business_date).slice(0, 10) : null,
      payload: (row.payload ?? {}) as Record<string, unknown>,
      attempts: Number(row.attempts),
      max_attempts: Number(row.max_attempts),
      lease_token: String(row.lease_token),
      fence_token: String(row.fence_token),
    };
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      broken = true;
    }
    if (isPgCancelOrLockTimeout(err) && budget) {
      throw new DeadlineExceededError('claim');
    }
    throw err;
  } finally {
    client.release(broken);
  }
}

/**
 * Executes a claimed job using ONE SINGLE checked-out DB connection (safe even with
 * DB_POOL_MAX_WORKER=1!). Job completion and `job_execution_logs` update commit
 * atomically in the SAME transaction — preventing succeeded-job/running-log drift
 * and never falsely reporting a committed job as failed.
 */
export async function executeClaimedJob(
  job: ClaimedJob,
  workerId: string,
  nowInstant: Date = new Date(),
  budget?: JobExecutionBudget
): Promise<JobExecutionOutcome> {
  const logId = generateUuid();
  const client = await connectWithBudget(() => getPool('worker').connect(), budget, 'execute_connect');
  let committed = false;
  let broken = false;

  try {
    await client.query('BEGIN');
    await applyTxBudget(client, budget, 'execute_start');

    if (job.gym_id) {
      await client.query("SELECT set_config('app.current_gym_id', $1, true)", [job.gym_id]);
    }

    let metrics: Record<string, unknown> = {};
    if (job.job_type === 'expiry_monitoring' && job.gym_id && job.business_date) {
      metrics = await runExpiryMonitoringTx(client, job.gym_id, job.business_date, nowInstant, budget);
    } else if (job.job_type === 'daily_business_summary' && job.gym_id && job.business_date) {
      await applyTxBudget(client, budget, 'daily_business_summary');
      metrics = await runDailySummaryTx(client, job.gym_id, job.business_date, nowInstant);
    } else if (job.job_type === 'session_cleanup') {
      await applyTxBudget(client, budget, 'session_cleanup');
      const del = await client.query('SELECT worker_cleanup_expired_sessions() AS deleted_sessions');
      metrics = { deleted_sessions: Number(del.rows[0]?.deleted_sessions ?? 0) };
    }

    // Fenced completion guard inside the same transaction
    const upd = await client.query(
      `UPDATE background_jobs
       SET status = 'succeeded',
           completed_at = NOW(),
           locked_by = NULL,
           lease_token = NULL,
           locked_until = NULL,
           last_error = NULL,
           updated_at = NOW()
       WHERE id = $1
         AND status = 'running'
         AND lease_token = $2
         AND fence_token = $3`,
      [job.id, job.lease_token, job.fence_token]
    );
    if (upd.rowCount !== 1) {
      throw new LeaseLostError(job.id);
    }

    // Record succeeded execution log atomically inside the SAME transaction (no nested pool acquisition!)
    await client.query(
      `INSERT INTO job_execution_logs (id, job_id, attempt_number, fence_token, worker_id, started_at, finished_at, outcome, metrics)
       VALUES ($1, $2, $3, $4, $5, NOW(), NOW(), 'succeeded', $6::jsonb)`,
      [logId, job.id, job.attempts, job.fence_token, workerId, JSON.stringify(metrics)]
    );

    await client.query('COMMIT');
    committed = true;
    return 'succeeded';
  } catch (err) {
    // Once COMMIT succeeded, never mark the job as failed!
    if (committed) {
      return 'succeeded';
    }

    try {
      await client.query('ROLLBACK');
    } catch {
      broken = true;
      return err instanceof LeaseLostError ? 'lease_lost' : 'failed';
    }

    const isLeaseLost = err instanceof LeaseLostError;
    const message = err instanceof Error ? err.message : String(err);
    const terminal = job.attempts >= job.max_attempts;
    const delayMins = computeRetryDelayMinutes(job.attempts);

    // Record failure/retry or lease_lost using the SAME single checked-out client (bounded short timeout)
    try {
      await client.query('BEGIN');
      await client.query("SELECT set_config('statement_timeout', '1500ms', true)");
      await client.query("SELECT set_config('lock_timeout', '1000ms', true)");

      if (!isLeaseLost) {
        await client.query(
          `UPDATE background_jobs
           SET status = $4,
               run_after = CASE WHEN $4 = 'retry_scheduled' THEN NOW() + ($5 || ' minutes')::interval ELSE run_after END,
               locked_by = NULL,
               lease_token = NULL,
               locked_until = NULL,
               last_error = $6,
               updated_at = NOW()
           WHERE id = $1 AND status = 'running' AND lease_token = $2 AND fence_token = $3`,
          [job.id, job.lease_token, job.fence_token, terminal ? 'failed_terminal' : 'retry_scheduled', delayMins, message]
        );
      }

      await client.query(
        `INSERT INTO job_execution_logs (id, job_id, attempt_number, fence_token, worker_id, started_at, finished_at, outcome, error_message)
         VALUES ($1, $2, $3, $4, $5, NOW(), NOW(), $6, $7)
         ON CONFLICT (id) DO UPDATE SET
           finished_at = NOW(),
           outcome = EXCLUDED.outcome,
           error_message = EXCLUDED.error_message`,
        [logId, job.id, job.attempts, job.fence_token, workerId, isLeaseLost ? 'lease_lost' : 'failed', message]
      );
      await client.query('COMMIT');
    } catch {
      try {
        await client.query('ROLLBACK');
      } catch {
        broken = true;
      }
    }

    return isLeaseLost ? 'lease_lost' : 'failed';
  } finally {
    client.release(broken);
  }
}

async function runExpiryMonitoringTx(
  client: import('pg').PoolClient,
  gymId: string,
  businessDate: string,
  nowInstant: Date,
  budget?: JobExecutionBudget
) {
  await applyTxBudget(client, budget, 'expiry_load_gym');
  const gymRes = await client.query('SELECT name, timezone, expiring_window_days FROM gyms WHERE id = $1', [gymId]);
  const gym = gymRes.rows[0]!;
  const expiringWindowDays = Number(gym.expiring_window_days);

  await applyTxBudget(client, budget, 'expiry_load_memberships');
  const memRes = await client.query(
    `SELECT ms.id, ms.member_id, ms.plan_name_snapshot, ms.start_date, ms.end_date, ms.status,
            m.full_name, m.is_archived,
            EXISTS (SELECT 1 FROM memberships s WHERE s.gym_id = ms.gym_id AND s.previous_membership_id = ms.id) AS has_successor,
            fo.amount_due_paise, fo.amount_paid_paise
     FROM memberships ms
     JOIN members m ON m.gym_id = ms.gym_id AND m.id = ms.member_id
     LEFT JOIN fee_obligations fo ON fo.gym_id = ms.gym_id AND fo.membership_id = ms.id
     WHERE ms.gym_id = $1`,
    [gymId]
  );

  let statusUpdated = 0;
  let remindersCreated = 0;

  for (const row of memRes.rows) {
    // Recalculate remaining time inside the membership processing loop
    await applyTxBudget(client, budget, 'expiry_process_member');

    const startDate = String(row.start_date).slice(0, 10);
    const endDate = String(row.end_date).slice(0, 10);
    const hasSuccessor = Boolean(row.has_successor);

    const nextStatus = computeEffectiveMembershipStatus({
      startDate,
      endDate,
      businessDate,
      expiringWindowDays,
      hasSuccessor,
    });

    if (row.status !== nextStatus) {
      await client.query(
        'UPDATE memberships SET status = $3, updated_at = NOW() WHERE gym_id = $1 AND id = $2',
        [gymId, row.id, nextStatus]
      );
      statusUpdated += 1;
    }

    // Workflow 2: skip archived members and memberships that already have a successor renewal
    if (Boolean(row.is_archived) || hasSuccessor || nextStatus === 'scheduled') {
      continue;
    }

    const reminder = selectLatestReminderMilestone(endDate, businessDate);
    if (!reminder) continue;

    const due = row.amount_due_paise !== null ? BigInt(String(row.amount_due_paise)) : 0n;
    const paid = row.amount_paid_paise !== null ? BigInt(String(row.amount_paid_paise)) : 0n;
    const outstanding = due > paid ? due - paid : 0n;

    const messageText = buildReminderMessage({
      memberName: String(row.full_name),
      gymName: String(gym.name),
      planName: String(row.plan_name_snapshot),
      endDate,
      milestone: reminder.milestone,
      outstandingPaise: outstanding,
    });

    const ins = await client.query(
      `INSERT INTO follow_up_tasks (
         id, gym_id, membership_id, member_id, milestone, channel,
         scheduled_for_date, is_catchup, status, message_text
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'pending', $9)
       ON CONFLICT (gym_id, membership_id, milestone) DO NOTHING`,
      [
        generateUuid(),
        gymId,
        row.id,
        row.member_id,
        reminder.milestone,
        reminder.channel,
        businessDate,
        reminder.isCatchup,
        messageText,
      ]
    );
    remindersCreated += ins.rowCount ?? 0;
  }

  // Chain Workflow 4 (daily_business_summary) for the same gym & business date
  await applyTxBudget(client, budget, 'expiry_chain_summary');
  const captureMode = classifyReportCaptureMode(businessDate, nowInstant, String(gym.timezone));
  await client.query(
    `INSERT INTO background_jobs (id, gym_id, job_type, business_date, idempotency_key, payload, status, run_after)
     VALUES ($1, $2, 'daily_business_summary', $3, $4, $5::jsonb, 'queued', NOW())
     ON CONFLICT (idempotency_key) DO NOTHING`,
    [
      generateUuid(),
      gymId,
      businessDate,
      `daily_business_summary:${gymId}:${businessDate}`,
      JSON.stringify({ capture_mode: captureMode }),
    ]
  );

  await client.query(
    `INSERT INTO audit_logs (id, gym_id, actor_user_id, actor_type, action, entity_type, entity_id, metadata)
     VALUES ($1, $2, NULL, 'system_job', 'expiry_monitoring_completed', 'gym', $2, $3::jsonb)`,
    [generateUuid(), gymId, JSON.stringify({ business_date: businessDate, status_updated: statusUpdated, reminders_created: remindersCreated })]
  );

  return { status_updated: statusUpdated, reminders_created: remindersCreated };
}

async function runDailySummaryTx(
  client: import('pg').PoolClient,
  gymId: string,
  businessDate: string,
  nowInstant: Date
) {
  const gymRes = await client.query('SELECT timezone FROM gyms WHERE id = $1', [gymId]);
  const tz = String(gymRes.rows[0]!.timezone ?? 'Asia/Kolkata');
  const captureMode = classifyReportCaptureMode(businessDate, nowInstant, tz);
  const prevDate = addDays(businessDate, -1);

  const memberCountRes = await client.query(
    'SELECT COUNT(*)::int AS total FROM members WHERE gym_id = $1 AND is_archived = FALSE',
    [gymId]
  );
  const statusRes = await client.query(
    `SELECT
       COUNT(*) FILTER (WHERE v.effective_status IN ('active', 'expiring'))::int AS active_members,
       COUNT(*) FILTER (WHERE v.effective_status = 'scheduled')::int AS scheduled_members,
       COUNT(*) FILTER (WHERE v.effective_status = 'expiring')::int AS expiring_members,
       COUNT(*) FILTER (WHERE v.effective_status = 'expired')::int AS expired_members
     FROM v_memberships_effective v
     JOIN members m ON m.gym_id = v.gym_id AND m.id = v.member_id
     WHERE v.gym_id = $1 AND m.is_archived = FALSE`,
    [gymId]
  );

  // Strictly exclude opening_balance imports and reversals of opening_balance imports
  const collectionsRes = await client.query(
    `SELECT COALESCE(SUM(p.amount_paise), 0) AS total
     FROM payment_records p
     LEFT JOIN payment_records orig ON orig.gym_id = p.gym_id AND orig.id = p.reverses_payment_id
     WHERE p.gym_id = $1
       AND p.payment_date = $2
       AND (
         p.entry_type = 'manual_payment'
         OR (p.entry_type = 'reversal' AND orig.entry_type = 'manual_payment')
       )`,
    [gymId, prevDate]
  );

  const outstandingRes = await client.query(
    `SELECT COALESCE(SUM(amount_due_paise - amount_paid_paise), 0) AS total
     FROM fee_obligations
     WHERE gym_id = $1 AND status IN ('unpaid', 'partially_paid')`,
    [gymId]
  );

  const pendingFollowUpsRes = await client.query(
    `SELECT COUNT(*)::int AS total
     FROM follow_up_tasks f
     JOIN members m ON m.gym_id = f.gym_id AND m.id = f.member_id
     WHERE f.gym_id = $1 AND m.is_archived = FALSE AND f.status IN ('pending', 'whatsapp_opened')`,
    [gymId]
  );

  const totalMembers = Number(memberCountRes.rows[0]!.total);
  const activeMembers = Number(statusRes.rows[0]!.active_members);
  const scheduledMembers = Number(statusRes.rows[0]!.scheduled_members);
  const expiringMembers = Number(statusRes.rows[0]!.expiring_members);
  const expiredMembers = Number(statusRes.rows[0]!.expired_members);
  const prevDayCollectionsPaise = String(collectionsRes.rows[0]!.total);
  const outstandingFeesPaise = String(outstandingRes.rows[0]!.total);
  const pendingFollowUps = Number(pendingFollowUpsRes.rows[0]!.total);

  await client.query(
    `INSERT INTO daily_business_summaries (
       id, gym_id, report_date, capture_mode,
       total_members, active_members, scheduled_members, expiring_members, expired_members,
       prev_day_collections_paise, outstanding_fees_paise, pending_follow_ups, generated_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, NOW())
     ON CONFLICT (gym_id, report_date) DO UPDATE SET
       capture_mode = EXCLUDED.capture_mode,
       total_members = EXCLUDED.total_members,
       active_members = EXCLUDED.active_members,
       scheduled_members = EXCLUDED.scheduled_members,
       expiring_members = EXCLUDED.expiring_members,
       expired_members = EXCLUDED.expired_members,
       prev_day_collections_paise = EXCLUDED.prev_day_collections_paise,
       outstanding_fees_paise = EXCLUDED.outstanding_fees_paise,
       pending_follow_ups = EXCLUDED.pending_follow_ups,
       generated_at = NOW()
     WHERE daily_business_summaries.capture_mode <> 'scheduled_snapshot'
        OR EXCLUDED.capture_mode = 'scheduled_snapshot'`,
    [
      generateUuid(),
      gymId,
      businessDate,
      captureMode,
      totalMembers,
      activeMembers,
      scheduledMembers,
      expiringMembers,
      expiredMembers,
      prevDayCollectionsPaise,
      outstandingFeesPaise,
      pendingFollowUps,
    ]
  );

  return {
    capture_mode: captureMode,
    total_members: totalMembers,
    active_members: activeMembers,
    expiring_members: expiringMembers,
    expired_members: expiredMembers,
    prev_day_collections_paise: prevDayCollectionsPaise,
    outstanding_fees_paise: outstandingFeesPaise,
    pending_follow_ups: pendingFollowUps,
  };
}
