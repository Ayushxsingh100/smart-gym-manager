import { cookies } from 'next/headers';
import { getPool } from '@/lib/db';
import { generateOpaqueToken, generateUuid, hashToken } from './tokens';

export interface SessionInfo {
  sessionId: string;
  userId: string;
  gymId: string;
  email: string;
  fullName: string;
  role: 'owner';
}

export function getSessionCookieName(): string {
  return process.env.NODE_ENV === 'production' ? '__Host-sgm_session' : 'sgm_session';
}

export function getSessionTtlMs(): number {
  const hours = Number.parseInt(process.env.SESSION_TTL_HOURS ?? '168', 10);
  const safeHours = Number.isInteger(hours) && hours > 0 ? hours : 168;
  return safeHours * 3_600_000;
}

export async function createSession(params: {
  gymId: string;
  userId: string;
  ipAddress?: string | null;
  userAgent?: string | null;
}): Promise<{ rawToken: string; expiresAt: Date }> {
  const rawToken = generateOpaqueToken();
  const tokenHash = hashToken(rawToken);
  const sessionId = generateUuid();
  const expiresAt = new Date(Date.now() + getSessionTtlMs());

  const client = await getPool('app').connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.current_gym_id', $1, true)", [params.gymId]);
    await client.query(
      `INSERT INTO sessions (id, gym_id, user_id, token_hash, expires_at, ip_address, user_agent)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        sessionId,
        params.gymId,
        params.userId,
        tokenHash,
        expiresAt.toISOString(),
        params.ipAddress ?? null,
        params.userAgent ?? null,
      ]
    );
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }

  return { rawToken, expiresAt };
}

export async function getActiveSessionFromCookie(): Promise<SessionInfo | null> {
  const store = await cookies();
  const rawToken = store.get(getSessionCookieName())?.value;
  if (!rawToken) return null;
  return lookupSessionByToken(rawToken);
}

export async function lookupSessionByToken(rawToken: string): Promise<SessionInfo | null> {
  const tokenHash = hashToken(rawToken);
  const result = await getPool('auth').query(
    'SELECT session_id, user_id, gym_id, email, full_name, role FROM auth_lookup_session($1)',
    [tokenHash]
  );
  const row = result.rows[0];
  if (!row) return null;
  return {
    sessionId: row.session_id,
    userId: row.user_id,
    gymId: row.gym_id,
    email: row.email,
    fullName: row.full_name,
    role: row.role,
  };
}

export async function revokeSession(gymId: string, sessionId: string): Promise<void> {
  const client = await getPool('app').connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.current_gym_id', $1, true)", [gymId]);
    await client.query(
      'UPDATE sessions SET revoked_at = NOW() WHERE gym_id = $1 AND id = $2 AND revoked_at IS NULL',
      [gymId, sessionId]
    );
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

export function buildSessionCookieOptions(expiresAt: Date) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    path: '/',
    expires: expiresAt,
  };
}
