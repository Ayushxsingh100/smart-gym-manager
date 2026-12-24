import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadEnvFile } from './lib/env';
import { closeAllPools } from '@/lib/db';
import { logEvent } from '@/lib/logger';
import { runAutomationBatch } from './automation/runner';

loadEnvFile();

const POLL_INTERVAL_MS = Math.max(
  5_000,
  Number.parseInt(process.env.WORKER_POLL_INTERVAL_MS ?? '30000', 10) || 30_000
);
const HEARTBEAT_FILE =
  process.env.WORKER_HEARTBEAT_FILE ?? path.join(os.tmpdir(), 'gymniti-worker-heartbeat');
const workerId = `${os.hostname()}-${process.pid}`;
let stopping = false;

function writeHeartbeat() {
  try {
    fs.writeFileSync(HEARTBEAT_FILE, String(Date.now()), 'utf8');
  } catch {
    // Best-effort heartbeat; never crash worker loop on unwritable temp dir
  }
}

async function main() {
  logEvent('info', 'worker_started', { workerId, pollIntervalMs: POLL_INTERVAL_MS });
  const shutdown = (signal: string) => {
    stopping = true;
    logEvent('info', 'worker_shutdown_signal', { workerId, signal });
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  while (!stopping) {
    try {
      const result = await runAutomationBatch({
        workerId,
        maxJobs: 50,
        timeBudgetMs: 120_000,
        shouldStop: () => stopping,
      });
      writeHeartbeat();
      if (result.enqueued > 0 || result.processed > 0) {
        logEvent('info', 'worker_batch_completed', { ...result });
      }
    } catch (err) {
      logEvent('error', 'worker_tick_error', { workerId, error: err });
    }
    if (!stopping) {
      await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
    }
  }

  await closeAllPools();
  logEvent('info', 'worker_stopped', { workerId });
}

main().catch((err) => {
  logEvent('error', 'worker_fatal', { workerId, error: err });
  process.exit(1);
});
