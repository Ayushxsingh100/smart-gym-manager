import { describe, expect, it, vi } from 'vitest';
import { runAutomationBatch } from '@/automation/runner';
import type { ClaimedJob } from '@/automation/worker';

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

describe('provider-independent automation batch runner', () => {
  it('drains queued jobs and stops cleanly when queue is empty', async () => {
    const queue = [makeJob('j1'), makeJob('j2')];
    const execute = vi.fn().mockResolvedValue(undefined);
    const res = await runAutomationBatch(
      { workerId: 'test-w', maxJobs: 10, timeBudgetMs: 5000 },
      {
        enqueue: vi.fn().mockResolvedValue(2),
        claim: vi.fn(async () => queue.shift() ?? null),
        execute,
      }
    );
    expect(res.enqueued).toBe(2);
    expect(res.processed).toBe(2);
    expect(res.stoppedReason).toBe('queue_empty');
    expect(execute).toHaveBeenCalledTimes(2);
  });

  it('respects maxJobs cap for bounded serverless runs', async () => {
    const queue = [makeJob('j1'), makeJob('j2'), makeJob('j3')];
    const res = await runAutomationBatch(
      { workerId: 'netlify-daily', maxJobs: 2, timeBudgetMs: 22_000 },
      {
        enqueue: vi.fn().mockResolvedValue(3),
        claim: vi.fn(async () => queue.shift() ?? null),
        execute: vi.fn().mockResolvedValue(undefined),
      }
    );
    expect(res.processed).toBe(2);
    expect(res.stoppedReason).toBe('max_jobs');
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
