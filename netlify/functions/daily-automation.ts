/**
 * Netlify Scheduled Function Adapter — Daily 08:00 AM IST (02:30 UTC) Automation.
 *
 * Strictly delegates to provider-independent `runAutomationBatch()` with a 22s
 * safety budget (inside Netlify's non-configurable 30s scheduled-function limit).
 * Lets Neon scale-to-zero between scheduled runs to preserve free CU-hours.
 */
import { closeAllPools } from '../../src/lib/db';
import { logEvent } from '../../src/lib/logger';
import { runAutomationBatch } from '../../src/automation/runner';

export const config = {
  schedule: '30 2 * * *', // 08:00 AM Asia/Kolkata (UTC+5:30)
};

export default async function handler(): Promise<Response> {
  if (!process.env.DATABASE_URL_WORKER) {
    logEvent('warn', 'netlify_daily_automation_skipped', { reason: 'DATABASE_URL_WORKER not set' });
    return new Response(JSON.stringify({ ok: false, reason: 'unconfigured' }), {
      status: 500,
      headers: { 'content-type': 'application/json' },
    });
  }

  try {
    const result = await runAutomationBatch({
      workerId: 'netlify-daily',
      nowInstant: new Date(),
      maxJobs: 25,
      timeBudgetMs: 25_000,
      cleanupReserveMs: 4_000, // reserves 4s before 25s + 5s headroom before Netlify 30s hard kill
      minJobStartBudgetMs: 2_000,
    });
    logEvent('info', 'netlify_daily_automation_completed', { ...result });
    return new Response(JSON.stringify({ ok: true, ...result }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  } catch (err) {
    logEvent('error', 'netlify_daily_automation_failed', { error: err });
    return new Response(JSON.stringify({ ok: false, error: 'automation_error' }), {
      status: 500,
      headers: { 'content-type': 'application/json' },
    });
  } finally {
    // Always close pools so open sockets never hang the serverless function
    await closeAllPools();
  }
}
