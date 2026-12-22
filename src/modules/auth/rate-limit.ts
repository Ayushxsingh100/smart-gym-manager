import { getPool } from '@/lib/db';
import { hashToken } from './tokens';

const WINDOW_MS = 15 * 60_000; // 15 minutes
const MAX_ATTEMPTS = 10;
const BLOCK_MS = 15 * 60_000;

export async function checkLoginRateLimit(key: string): Promise<{ allowed: boolean; retryAfterSec?: number }> {
  const bucketKey = hashToken(key);
  const res = await getPool('auth').query(
    'SELECT attempt_count, window_start, blocked_until FROM login_rate_limits WHERE bucket_key = $1',
    [bucketKey]
  );
  const row = res.rows[0];
  if (!row) return { allowed: true };

  if (row.blocked_until && new Date(row.blocked_until).getTime() > Date.now()) {
    const retryAfterSec = Math.ceil((new Date(row.blocked_until).getTime() - Date.now()) / 1000);
    return { allowed: false, retryAfterSec };
  }
  return { allowed: true };
}

export async function recordFailedLoginAttempt(key: string): Promise<void> {
  const bucketKey = hashToken(key);
  const now = new Date();
  const windowCutoff = new Date(now.getTime() - WINDOW_MS);
  const blockedUntil = new Date(now.getTime() + BLOCK_MS);

  await getPool('auth').query(
    `INSERT INTO login_rate_limits (bucket_key, attempt_count, window_start, blocked_until)
     VALUES ($1::text, 1, $2::timestamptz, NULL::timestamptz)
     ON CONFLICT (bucket_key) DO UPDATE SET
       attempt_count = CASE
         WHEN login_rate_limits.window_start < $3::timestamptz THEN 1
         ELSE login_rate_limits.attempt_count + 1
       END,
       window_start = CASE
         WHEN login_rate_limits.window_start < $3::timestamptz THEN $2::timestamptz
         ELSE login_rate_limits.window_start
       END,
       blocked_until = CASE
         WHEN (CASE WHEN login_rate_limits.window_start < $3::timestamptz THEN 1 ELSE login_rate_limits.attempt_count + 1 END) >= $4::integer
           THEN $5::timestamptz
         ELSE NULL::timestamptz
       END`,
    [bucketKey, now.toISOString(), windowCutoff.toISOString(), MAX_ATTEMPTS, blockedUntil.toISOString()]
  );
}

export async function clearLoginRateLimit(key: string): Promise<void> {
  const bucketKey = hashToken(key);
  await getPool('auth').query(
    'UPDATE login_rate_limits SET attempt_count = 0, blocked_until = NULL::timestamptz WHERE bucket_key = $1::text',
    [bucketKey]
  );
}
