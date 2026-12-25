import { describe, expect, it, vi } from 'vitest';
import { runAutomationBatch } from '@/automation/runner';
import {
  connectWithBudget,
  DeadlineExceededError,
  type ClaimedJob,
  type JobExecutionBudget,
} from '@/automation/worker';

function makeJob(id: string): ClaimedJob {
  return {
    id,
    gym_id: 'gym-1',
    job_type: 'expiry_monitoring',
    business_date: '2026-12-23',
    payload: {},
    attempts: 1,
    max_attempts: 5,
    lease_token: 'lease-1',
    fence_token: '1',
  };
}

describe('provider-independent automation batch runner (budgets forwarded everywhere)', () => {
  it('forwards live deadline budget to enqueue, claim, AND execute', async () => {
    const queue = [makeJob('j1')];
    const seen: { enqueue?: JobExecutionBudget; claim?: JobExecutionBudget; execute?: JobExecutionBudget } = {};
    const res = await runAutomationBatch(
      { workerId: 'test-w', maxJobs: 10, timeBudgetMs: 25_000, cleanupReserveMs: 4_000 },
      {
        enqueue: vi.fn(async (_now, b) => {
          seen.enqueue = b;
          return 1;
        }),
        claim: vi.fn(async (_id, b) => {
          seen.claim = b;
          return queue.shift() ?? null;
        }),
        execute: vi.fn(async (_job, _id, _now, b) => {
          seen.execute = b;
          return 'succeeded' as const;
        }),
      }
    );
    expect(res.processed).toBe(1);
    expect(res.failed).toBe(0);
    expect(res.leaseLost).toBe(0);
    expect(res.stoppedReason).toBe('queue_empty');
    expect(seen.enqueue?.deadlineEpochMs).toBeDefined();
    expect(seen.claim?.deadlineEpochMs).toBe(seen.enqueue?.deadlineEpochMs);
    expect(seen.execute?.deadlineEpochMs).toBe(seen.enqueue?.deadlineEpochMs);
  });

  it('stops cleanly with time_budget when enqueue or claim hits DeadlineExceededError', async () => {
    const resEnq = await runAutomationBatch(
      { workerId: 'netlify-daily', maxJobs: 10, timeBudgetMs: 1_500, cleanupReserveMs: 500, minJobStartBudgetMs: 200 },
      {
        enqueue: vi.fn(async () => {
          throw new DeadlineExceededError('enqueue');
        }),
        claim: vi.fn(),
        execute: vi.fn(),
      }
    );
    expect(resEnq.stoppedReason).toBe('time_budget');
    expect(resEnq.processed).toBe(0);

    const resClaim = await runAutomationBatch(
      { workerId: 'netlify-daily', maxJobs: 10, timeBudgetMs: 1_500, cleanupReserveMs: 500, minJobStartBudgetMs: 200 },
      {
        enqueue: vi.fn(async () => 0),
        claim: vi.fn(async () => {
          throw new DeadlineExceededError('claim');
        }),
        execute: vi.fn(),
      }
    );
    expect(resClaim.stoppedReason).toBe('time_budget');
    expect(resClaim.processed).toBe(0);
  });

  it('tracks failed and lease_lost outcomes accurately without stopping healthy jobs', async () => {
    const queue = [makeJob('fail-1'), makeJob('lost-2'), makeJob('ok-3')];
    const execute = vi
      .fn()
      .mockResolvedValueOnce('failed')
      .mockResolvedValueOnce('lease_lost')
      .mockResolvedValueOnce('succeeded');
    const res = await runAutomationBatch(
      { workerId: 'docker-w', maxJobs: 10, timeBudgetMs: 10_000 },
      {
        enqueue: vi.fn(async () => 0),
        claim: vi.fn(async () => queue.shift() ?? null),
        execute,
      }
    );
    expect(res.processed).toBe(3);
    expect(res.failed).toBe(1);
    expect(res.leaseLost).toBe(1);
    expect(res.stoppedReason).toBe('queue_empty');
  });

  it('reserves cleanup time and stops before claiming another job after slow execution', async () => {
    const queue = [makeJob('slow-1'), makeJob('should-wait-2')];
    const res = await runAutomationBatch(
      {
        workerId: 'netlify-daily',
        maxJobs: 10,
        timeBudgetMs: 1_200,
        cleanupReserveMs: 400,
        minJobStartBudgetMs: 350,
      },
      {
        enqueue: vi.fn(async () => 2),
        claim: vi.fn(async () => queue.shift() ?? null),
        execute: vi.fn(async () => {
          await new Promise((r) => setTimeout(r, 500));
          return 'succeeded' as const;
        }),
      }
    );
    expect(res.processed).toBe(1);
    expect(res.stoppedReason).toBe('time_budget');
    expect(queue.length).toBe(1);
  });

  it('stops cleanly when shutdown signal is raised', async () => {
    let stop = false;
    const res = await runAutomationBatch(
      { workerId: 'docker-w', maxJobs: 10, timeBudgetMs: 5000, shouldStop: () => stop },
      {
        enqueue: vi.fn(async () => 1),
        claim: vi.fn(async () => {
          stop = true;
          return makeJob('j1');
        }),
        execute: vi.fn(async () => 'succeeded' as const),
      }
    );
    expect(res.processed).toBe(1);
    expect(res.stoppedReason).toBe('shutdown');
  });

  it('connectWithBudget aborts occupied pool on deadline and releases late-arriving client', async () => {
    let released = false;
    let resolveLate!: (c: { release: () => void }) => void;
    const slowConnect = () =>
      new Promise<{ release: () => void }>((resolve) => {
        resolveLate = resolve;
      });

    const budget: JobExecutionBudget = {
      deadlineEpochMs: Date.now() + 200,
      statementTimeoutMs: 200,
      lockTimeoutMs: 200,
    };

    const t0 = Date.now();
    await expect(connectWithBudget(slowConnect, budget, 'claim_connect')).rejects.toBeInstanceOf(
      DeadlineExceededError
    );
    const elapsed = Date.now() - t0;
    expect(elapsed).toBeLessThan(600);

    // Simulate the occupied pool finally freeing a client after timeout -> must auto-release
    resolveLate({
      release: () => {
        released = true;
      },
    });
    await new Promise((r) => setTimeout(r, 20));
    expect(released).toBe(true);
  });
});
