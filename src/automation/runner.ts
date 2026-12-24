/**
 * Provider-independent automation batch runner with hard end-to-end deadlines.
 * Used identically by:
 *   - Persistent Docker / local worker (`src/worker-main.ts`)
 *   - Netlify Scheduled Function adapters (`netlify/functions/*.ts`)
 *   - Future Oracle Cloud Infrastructure worker container
 *
 * Reserves explicit cleanup time before serverless hard limits so PostgreSQL
 * statement_timeout / lock_timeout cancel slow queries cleanly, transactions roll back,
 * and DB pools close before the platform terminates the invocation.
 */
import { claimNextJob, enqueueMissingDailyJobs, executeClaimedJob, type JobExecutionBudget } from './worker';

export interface AutomationBatchOptions {
  workerId: string;
  nowInstant?: Date;
  maxJobs?: number;
  timeBudgetMs?: number;
  cleanupReserveMs?: number;
  minJobStartBudgetMs?: number;
  shouldStop?: () => boolean;
}

export interface AutomationBatchResult {
  workerId: string;
  enqueued: number;
  processed: number;
  failed: number;
  stoppedReason: 'queue_empty' | 'max_jobs' | 'time_budget' | 'shutdown';
  elapsedMs: number;
  remainingMs: number;
}

export interface AutomationDeps {
  enqueue: (now: Date, budget?: JobExecutionBudget) => Promise<number>;
  claim: (workerId: string, budget?: JobExecutionBudget) => ReturnType<typeof claimNextJob>;
  execute: (
    job: NonNullable<Awaited<ReturnType<typeof claimNextJob>>>,
    workerId: string,
    now: Date,
    budget?: JobExecutionBudget
  ) => Promise<void>;
}

const DEFAULT_DEPS: AutomationDeps = {
  enqueue: (now) => enqueueMissingDailyJobs(now),
  claim: (id) => claimNextJob(id),
  execute: (job, id, now, budget) => executeClaimedJob(job, id, now, budget),
};

export async function runAutomationBatch(
  options: AutomationBatchOptions,
  deps: AutomationDeps = DEFAULT_DEPS
): Promise<AutomationBatchResult> {
  const startedAt = Date.now();
  const nowInstant = options.nowInstant ?? new Date();
  const maxJobs = options.maxJobs ?? 50;
  const timeBudgetMs = options.timeBudgetMs ?? 60_000;
  const cleanupReserveMs = Math.max(0, options.cleanupReserveMs ?? 0);
  const minJobStartBudgetMs = Math.max(100, options.minJobStartBudgetMs ?? 1_500);
  const hardDeadlineMs = startedAt + Math.max(500, timeBudgetMs - cleanupReserveMs);

  const remaining = () => Math.max(0, hardDeadlineMs - Date.now());
  const makeBudget = (): JobExecutionBudget => {
    const rem = remaining();
    const stmtMs = Math.max(250, Math.min(rem, 15_000));
    const lockMs = Math.max(250, Math.min(stmtMs, 3_000));
    return {
      deadlineEpochMs: hardDeadlineMs,
      statementTimeoutMs: stmtMs,
      lockTimeoutMs: lockMs,
    };
  };

  let enqueued = 0;
  if (remaining() >= minJobStartBudgetMs) {
    enqueued = await deps.enqueue(nowInstant, makeBudget());
  }

  let processed = 0;
  let failed = 0;
  let stoppedReason: AutomationBatchResult['stoppedReason'] = 'queue_empty';

  while (processed < maxJobs) {
    if (options.shouldStop?.()) {
      stoppedReason = 'shutdown';
      break;
    }
    if (remaining() < minJobStartBudgetMs) {
      stoppedReason = 'time_budget';
      break;
    }
    const job = await deps.claim(options.workerId, makeBudget());
    if (!job) {
      stoppedReason = 'queue_empty';
      break;
    }
    try {
      await deps.execute(job, options.workerId, nowInstant, makeBudget());
    } catch {
      failed += 1;
    }
    processed += 1;
  }

  if (processed >= maxJobs && stoppedReason === 'queue_empty') {
    stoppedReason = 'max_jobs';
  }

  return {
    workerId: options.workerId,
    enqueued,
    processed,
    failed,
    stoppedReason,
    elapsedMs: Date.now() - startedAt,
    remainingMs: remaining(),
  };
}
