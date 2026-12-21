import { NextRequest, NextResponse } from 'next/server';
import { getPool, withTenantTx } from '@/lib/db';
import { verifyCsrfOrigin } from '@/modules/auth/csrf';
import { verifyPassword } from '@/modules/auth/password';
import {
  checkLoginRateLimit,
  clearLoginRateLimit,
  recordFailedLoginAttempt,
} from '@/modules/auth/rate-limit';
import {
  buildSessionCookieOptions,
  createSession,
  getSessionCookieName,
} from '@/modules/auth/session';
import { generateUuid } from '@/modules/auth/tokens';
import { loginSchema } from '@/lib/validation';

const GENERIC_ERROR = { error: 'Invalid email or password' };
const MAX_USER_FAILURES = 5;
const LOCK_MINUTES = 15;

export async function POST(request: NextRequest) {
  if (!verifyCsrfOrigin(request)) {
    return NextResponse.json({ error: 'Invalid origin' }, { status: 403 });
  }

  const contentType = request.headers.get('content-type') ?? '';
  if (!contentType.includes('application/json')) {
    return NextResponse.json({ error: 'Content-Type must be application/json' }, { status: 415 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(GENERIC_ERROR, { status: 401 });
  }

  const email = parsed.data.email.toLowerCase();
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown';

  const ipLimit = await checkLoginRateLimit(`ip:${ip}`);
  const emailLimit = await checkLoginRateLimit(`email:${email}`);
  if (!ipLimit.allowed || !emailLimit.allowed) {
    return NextResponse.json(
      { error: 'Too many login attempts. Please try again later.' },
      { status: 429 }
    );
  }

  const lookupRes = await getPool('auth').query(
    'SELECT id, gym_id, email, full_name, password_hash, role, is_active, failed_login_count, locked_until FROM auth_lookup_user_by_email($1)',
    [email]
  );
  const user = lookupRes.rows[0];

  if (!user || !user.is_active || !user.password_hash) {
    await Promise.all([
      recordFailedLoginAttempt(`ip:${ip}`),
      recordFailedLoginAttempt(`email:${email}`),
    ]);
    return NextResponse.json(GENERIC_ERROR, { status: 401 });
  }

  if (user.locked_until && new Date(user.locked_until).getTime() > Date.now()) {
    return NextResponse.json(
      { error: 'Account temporarily locked due to repeated failed logins. Try again later.' },
      { status: 423 }
    );
  }

  const ok = await verifyPassword(parsed.data.password, user.password_hash);
  if (!ok) {
    await Promise.all([
      recordFailedLoginAttempt(`ip:${ip}`),
      recordFailedLoginAttempt(`email:${email}`),
    ]);
    await withTenantTx('app', user.gym_id, async (client) => {
      await client.query(
        `UPDATE users
         SET failed_login_count = failed_login_count + 1,
             locked_until = CASE
               WHEN failed_login_count + 1 >= $2 THEN NOW() + ($3 || ' minutes')::interval
               ELSE locked_until
             END,
             updated_at = NOW()
         WHERE gym_id = $1 AND id = $4`,
        [user.gym_id, MAX_USER_FAILURES, LOCK_MINUTES, user.id]
      );
    });
    return NextResponse.json(GENERIC_ERROR, { status: 401 });
  }

  await Promise.all([
    clearLoginRateLimit(`ip:${ip}`),
    clearLoginRateLimit(`email:${email}`),
  ]);

  await withTenantTx('app', user.gym_id, async (client) => {
    await client.query(
      `UPDATE users
       SET failed_login_count = 0, locked_until = NULL, last_login_at = NOW(), updated_at = NOW()
       WHERE gym_id = $1 AND id = $2`,
      [user.gym_id, user.id]
    );
    await client.query(
      `INSERT INTO audit_logs (id, gym_id, actor_user_id, actor_type, action, entity_type, entity_id, metadata)
       VALUES ($1, $2, $3, 'owner', 'owner_login', 'user', $3, '{}'::jsonb)`,
      [generateUuid(), user.gym_id, user.id]
    );
  });

  const { rawToken, expiresAt } = await createSession({
    gymId: user.gym_id,
    userId: user.id,
    ipAddress: ip,
    userAgent: request.headers.get('user-agent'),
  });

  const response = NextResponse.json({
    user: {
      id: user.id,
      gymId: user.gym_id,
      email: user.email,
      fullName: user.full_name,
      role: user.role,
    },
  });
  response.cookies.set(getSessionCookieName(), rawToken, buildSessionCookieOptions(expiresAt));
  return response;
}
