/**
 * Provider-independent automation batch runner with REAL end-to-end deadlines.
 * Used identically by:
 *   - Persistent Docker / local worker (`src/worker-main.ts`)
 *   - Netlify Scheduled Function adapters (`netlify/functions/*.ts`)
 *   - Future Oracle Cloud Infrastructure worker container
 *
 * Forwards the live deadline budget into enqueue, claim, AND execute operations
 * so PostgreSQL cancels contended/slow queries inside the deadline rather than
 * overrunning Netlify's 30s hard kill limit.
 */
import {
  claimNextJob,
  DeadlineExceededError,
  enqueueMissingDailyJobs,
  executeClaimedJob,
  type JobExecutionBudget,
  type JobExecutionOutcome,
} from './worker';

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
  leaseLost: number;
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
  ) => Promise<JobExecutionOutcome | void>;
}

const DEFAULT_DEPS: AutomationDeps = {
  enqueue: (now, budget) => enqueueMissingDailyJobs(now, budget),
  claim: (id, budget) => claimNextJob(id, undefined, budget),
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
  const minJobStartBudgetMs = Math.max(100, options.minJobStartBudgetMs ?? 1_000);
  const hardDeadlineMs = startedAt + Math.max(250, timeBudgetMs - cleanupReserveMs);

  const remaining = () => Math.max(0, hardDeadlineMs - Date.now());
  const makeBudget = (): JobExecutionBudget => {
    const rem = remaining();
    const stmtMs = Math.max(100, Math.min(rem, 15_000));
    const lockMs = Math.max(100, Math.min(stmtMs, 3_000));
    return {
      deadlineEpochMs: hardDeadlineMs,
      statementTimeoutMs: stmtMs,
      lockTimeoutMs: lockMs,
    };
  };

  let enqueued = 0;
  let processed = 0;
  let failed = 0;
  let leaseLost = 0;
  let stoppedReason: AutomationBatchResult['stoppedReason'] = 'queue_empty';

  // Phase 1: enqueue with forwarded live deadline budget
  if (remaining() < minJobStartBudgetMs) {
    return {
      workerId: options.workerId,
      enqueued: 0,
      processed: 0,
      failed: 0,
      leaseLost: 0,
      stoppedReason: 'time_budget',
      elapsedMs: Date.now() - startedAt,
      remainingMs: remaining(),
    };
  }

  try {
    enqueued = await deps.enqueue(nowInstant, makeBudget());
  } catch (err) {
    if (err instanceof DeadlineExceededError) {
      return {
        workerId: options.workerId,
        enqueued,
        processed,
        failed,
        leaseLost,
        stoppedReason: 'time_budget',
        elapsedMs: Date.now() - startedAt,
        remainingMs: remaining(),
      };
    }
    throw err;
  }

  // Phase 2: claim & execute with forwarded live deadline budget
  while (processed < maxJobs) {
    if (options.shouldStop?.()) {
      stoppedReason = 'shutdown';
      break;
    }
    if (remaining() < minJobStartBudgetMs) {
      stoppedReason = 'time_budget';
      break;
    }

    let job: Awaited<ReturnType<typeof claimNextJob>>;
    try {
      job = await deps.claim(options.workerId, makeBudget());
    } catch (err) {
      if (err instanceof DeadlineExceededError) {
        stoppedReason = 'time_budget';
        break;
      }
      throw err;
    }

    if (!job) {
      stoppedReason = 'queue_empty';
      break;
    }

    try {
      const outcome = await deps.execute(job, options.workerId, nowInstant, makeBudget());
      if (outcome === 'failed') failed += 1;
      else if (outcome === 'lease_lost') leaseLost += 1;
    } catch (err) {
      failed += 1;
      if (err instanceof DeadlineExceededError || remaining() < minJobStartBudgetMs) {
        processed += 1;
        stoppedReason = 'time_budget';
        break;
      }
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
    leaseLost,
    stoppedReason,
    elapsedMs: Date.now() - startedAt,
    remainingMs: remaining(),
  };
}
