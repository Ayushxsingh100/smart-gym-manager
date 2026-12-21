import { NextRequest, NextResponse } from 'next/server';
import { withTenantTx } from '@/lib/db';
import { verifyCsrfOrigin } from '@/modules/auth/csrf';
import {
  getActiveSessionFromCookie,
  getSessionCookieName,
  revokeSession,
} from '@/modules/auth/session';
import { generateUuid } from '@/modules/auth/tokens';

export async function POST(request: NextRequest) {
  if (!verifyCsrfOrigin(request)) {
    return NextResponse.json({ error: 'Invalid origin' }, { status: 403 });
  }

  const session = await getActiveSessionFromCookie();
  if (session) {
    await revokeSession(session.gymId, session.sessionId);
    await withTenantTx('app', session.gymId, async (client) => {
      await client.query(
        `INSERT INTO audit_logs (id, gym_id, actor_user_id, actor_type, action, entity_type, entity_id, metadata)
         VALUES ($1, $2, $3, 'owner', 'owner_logout', 'session', $4, '{}'::jsonb)`,
        [generateUuid(), session.gymId, session.userId, session.sessionId]
      );
    });
  }

  const response = NextResponse.json({ ok: true });
  response.cookies.set(getSessionCookieName(), '', {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
  });
  return response;
}
