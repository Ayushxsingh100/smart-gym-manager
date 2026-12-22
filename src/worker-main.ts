import os from 'node:os';
import { loadEnvFile } from './lib/env';
import { closeAllPools } from '@/lib/db';
import { claimNextJob, enqueueMissingDailyJobs, executeClaimedJob } from './automation/worker';

loadEnvFile();

const POLL_INTERVAL_MS = 30_000;
const workerId = `${os.hostname()}-${process.pid}`;
let stopping = false;

async function tick() {
  await enqueueMissingDailyJobs(new Date());
  // Drain ready jobs sequentially (safe single-worker default)
  while (!stopping) {
    const job = await claimNextJob(workerId);
    if (!job) break;
    await executeClaimedJob(job, workerId, new Date());
  }
}

async function main() {
  console.log(`[worker] started ${workerId}`);
  const shutdown = () => {
    stopping = true;
    console.log('[worker] shutting down gracefully...');
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  while (!stopping) {
    try {
      await tick();
    } catch (err) {
      console.error('[worker] tick error:', err);
    }
    if (!stopping) {
      await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
    }
  }

  await closeAllPools();
  console.log('[worker] stopped');
}

main().catch((err) => {
  console.error('[worker] fatal:', err);
  process.exit(1);
});
