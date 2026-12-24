/**
 * Netlify Scheduled Function Adapter — 12:00 PM IST (06:30 UTC) Catch-Up / Retry Drain.
 *
 * Processes any missed daily job or retry_scheduled job while keeping Neon asleep
 * outside the two brief daily windows (~23.9 hours/day asleep).
 */
import { closeAllPools } from '../../src/lib/db';
import { logEvent } from '../../src/lib/logger';
import { runAutomationBatch } from '../../src/automation/runner';

export const config = {
  schedule: '30 6 * * *', // 12:00 PM Asia/Kolkata (UTC+5:30)
};

export default async function handler(): Promise<Response> {
  if (!process.env.DATABASE_URL_WORKER) {
    logEvent('warn', 'netlify_catchup_skipped', { reason: 'DATABASE_URL_WORKER not set' });
    return new Response(JSON.stringify({ ok: false, reason: 'unconfigured' }), {
      status: 500,
      headers: { 'content-type': 'application/json' },
    });
  }

  try {
    const result = await runAutomationBatch({
      workerId: 'netlify-catchup',
      nowInstant: new Date(),
      maxJobs: 25,
      timeBudgetMs: 25_000,
      cleanupReserveMs: 4_000,
      minJobStartBudgetMs: 2_000,
    });
    logEvent('info', 'netlify_catchup_completed', { ...result });
    return new Response(JSON.stringify({ ok: true, ...result }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  } catch (err) {
    logEvent('error', 'netlify_catchup_failed', { error: err });
    return new Response(JSON.stringify({ ok: false, error: 'automation_error' }), {
      status: 500,
      headers: { 'content-type': 'application/json' },
    });
  } finally {
    await closeAllPools();
  }
}
