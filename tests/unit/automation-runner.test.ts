import { describe, expect, it, vi } from 'vitest';
import { runAutomationBatch } from '@/automation/runner';
import type { ClaimedJob, JobExecutionBudget } from '@/automation/worker';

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

describe('provider-independent automation batch runner (deadlines & cancellation)', () => {
  it('drains queued jobs and stops cleanly when queue is empty', async () => {
    const queue = [makeJob('j1'), makeJob('j2')];
    const budgets: JobExecutionBudget[] = [];
    const execute = vi.fn(async (_job: ClaimedJob, _id: string, _now: Date, b?: JobExecutionBudget) => {
      if (b) budgets.push(b);
    });
    const res = await runAutomationBatch(
      { workerId: 'test-w', maxJobs: 10, timeBudgetMs: 25_000, cleanupReserveMs: 4_000 },
      {
        enqueue: vi.fn().mockResolvedValue(2),
        claim: vi.fn(async () => queue.shift() ?? null),
        execute,
      }
    );
    expect(res.enqueued).toBe(2);
    expect(res.processed).toBe(2);
    expect(res.failed).toBe(0);
    expect(res.stoppedReason).toBe('queue_empty');
    expect(execute).toHaveBeenCalledTimes(2);
    expect(budgets[0]!.statementTimeoutMs).toBeGreaterThan(0);
    expect(budgets[0]!.lockTimeoutMs).toBeLessThanOrEqual(3_000);
  });

  it('respects maxJobs cap for bounded serverless runs', async () => {
    const queue = [makeJob('j1'), makeJob('j2'), makeJob('j3')];
    const res = await runAutomationBatch(
      { workerId: 'netlify-daily', maxJobs: 2, timeBudgetMs: 25_000, cleanupReserveMs: 4_000 },
      {
        enqueue: vi.fn().mockResolvedValue(3),
        claim: vi.fn(async () => queue.shift() ?? null),
        execute: vi.fn().mockResolvedValue(undefined),
      }
    );
    expect(res.processed).toBe(2);
    expect(res.stoppedReason).toBe('max_jobs');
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
        enqueue: vi.fn().mockResolvedValue(2),
        claim: vi.fn(async () => queue.shift() ?? null),
        execute: vi.fn(async () => {
          await new Promise((r) => setTimeout(r, 500));
        }),
      }
    );
    expect(res.processed).toBe(1);
    expect(res.stoppedReason).toBe('time_budget');
    expect(queue.length).toBe(1);
  });

  it('isolates failed jobs so subsequent jobs still recover and execute', async () => {
    const queue = [makeJob('fail-1'), makeJob('ok-2')];
    const execute = vi
      .fn()
      .mockRejectedValueOnce(new Error('statement timeout'))
      .mockResolvedValueOnce(undefined);
    const res = await runAutomationBatch(
      { workerId: 'docker-w', maxJobs: 10, timeBudgetMs: 10_000 },
      {
        enqueue: vi.fn().mockResolvedValue(0),
        claim: vi.fn(async () => queue.shift() ?? null),
        execute,
      }
    );
    expect(res.processed).toBe(2);
    expect(res.failed).toBe(1);
    expect(res.stoppedReason).toBe('queue_empty');
  });

  it('stops cleanly when shutdown signal is raised', async () => {
    let stop = false;
    const res = await runAutomationBatch(
      { workerId: 'docker-w', maxJobs: 10, timeBudgetMs: 5000, shouldStop: () => stop },
      {
        enqueue: vi.fn().mockResolvedValue(1),
        claim: vi.fn(async () => {
          stop = true;
          return makeJob('j1');
        }),
        execute: vi.fn().mockResolvedValue(undefined),
      }
    );
    expect(res.processed).toBe(1);
    expect(res.stoppedReason).toBe('shutdown');
  });
});
