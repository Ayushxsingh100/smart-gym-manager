/**
 * Provider-independent automation batch runner.
 * Used identically by:
 *   - Persistent Docker / local worker (`src/worker-main.ts`)
 *   - Netlify Scheduled Function adapter (`netlify/functions/daily-automation.ts`)
 *   - Future Oracle Cloud Infrastructure worker container
 *
 * Zero cloud-provider imports.
 */
import { claimNextJob, enqueueMissingDailyJobs, executeClaimedJob } from './worker';

export interface AutomationBatchOptions {
  workerId: string;
  nowInstant?: Date;
  maxJobs?: number;
  timeBudgetMs?: number;
  shouldStop?: () => boolean;
}

export interface AutomationBatchResult {
  workerId: string;
  enqueued: number;
  processed: number;
  stoppedReason: 'queue_empty' | 'max_jobs' | 'time_budget' | 'shutdown';
  elapsedMs: number;
}

export interface AutomationDeps {
  enqueue: (now: Date) => Promise<number>;
  claim: (workerId: string) => ReturnType<typeof claimNextJob>;
  execute: (job: NonNullable<Awaited<ReturnType<typeof claimNextJob>>>, workerId: string, now: Date) => Promise<void>;
}

const DEFAULT_DEPS: AutomationDeps = {
  enqueue: enqueueMissingDailyJobs,
  claim: (id) => claimNextJob(id),
  execute: executeClaimedJob,
};

export async function runAutomationBatch(
  options: AutomationBatchOptions,
  deps: AutomationDeps = DEFAULT_DEPS
): Promise<AutomationBatchResult> {
  const startedAt = Date.now();
  const nowInstant = options.nowInstant ?? new Date();
  const maxJobs = options.maxJobs ?? 50;
  const timeBudgetMs = options.timeBudgetMs ?? 60_000;

  const enqueued = await deps.enqueue(nowInstant);
  let processed = 0;
  let stoppedReason: AutomationBatchResult['stoppedReason'] = 'queue_empty';

  while (processed < maxJobs) {
    if (options.shouldStop?.()) {
      stoppedReason = 'shutdown';
      break;
    }
    if (Date.now() - startedAt >= timeBudgetMs) {
      stoppedReason = 'time_budget';
      break;
    }
    const job = await deps.claim(options.workerId);
    if (!job) {
      stoppedReason = 'queue_empty';
      break;
    }
    await deps.execute(job, options.workerId, nowInstant);
    processed += 1;
  }

  if (processed >= maxJobs) {
    stoppedReason = 'max_jobs';
  }

  return {
    workerId: options.workerId,
    enqueued,
    processed,
    stoppedReason,
    elapsedMs: Date.now() - startedAt,
  };
}
