import { NextRequest, NextResponse } from 'next/server';
import { getPool, withTenantTx } from '@/lib/db';
import { verifyCsrfOrigin } from '@/modules/auth/csrf';
import { hashPassword } from '@/modules/auth/password';
import { generateUuid, hashToken } from '@/modules/auth/tokens';
import { resetPasswordSchema } from '@/lib/validation';

export async function POST(request: NextRequest) {
  if (!verifyCsrfOrigin(request)) {
    return NextResponse.json({ error: 'Invalid origin' }, { status: 403 });
  }
  if (!(request.headers.get('content-type') ?? '').includes('application/json')) {
    return NextResponse.json({ error: 'Content-Type must be application/json' }, { status: 415 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const parsed = resetPasswordSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid input' }, { status: 400 });
  }

  const tokenHash = hashToken(parsed.data.token);
  const lookup = await getPool('auth').query(
    'SELECT token_id, gym_id, user_id FROM auth_lookup_action_token($1, $2)',
    [tokenHash, 'operator_reset']
  );
  const tokenRow = lookup.rows[0];
  if (!tokenRow) {
    return NextResponse.json({ error: 'Invalid or expired reset token' }, { status: 400 });
  }

  const passwordHash = await hashPassword(parsed.data.password);

  const consumed = await withTenantTx('provision', tokenRow.gym_id, async (client) => {
    const upd = await client.query(
      `UPDATE password_action_tokens
       SET used_at = NOW()
       WHERE gym_id = $1 AND id = $2 AND purpose = 'operator_reset' AND used_at IS NULL AND expires_at > NOW()`,
      [tokenRow.gym_id, tokenRow.token_id]
    );
    if (upd.rowCount !== 1) return false;

    await client.query(
      `UPDATE users SET password_hash = $3, failed_login_count = 0, locked_until = NULL, updated_at = NOW()
       WHERE gym_id = $1 AND id = $2`,
      [tokenRow.gym_id, tokenRow.user_id, passwordHash]
    );
    // Revoke ALL active sessions on password reset
    await client.query(
      `UPDATE sessions SET revoked_at = NOW()
       WHERE gym_id = $1 AND user_id = $2 AND revoked_at IS NULL`,
      [tokenRow.gym_id, tokenRow.user_id]
    );
    await client.query(
      `INSERT INTO audit_logs (id, gym_id, actor_user_id, actor_type, action, entity_type, entity_id, metadata)
       VALUES ($1, $2, $3, 'owner', 'password_reset_completed', 'user', $3, '{"sessions_revoked":true}'::jsonb)`,
      [generateUuid(), tokenRow.gym_id, tokenRow.user_id]
    );
    return true;
  });

  if (!consumed) {
    return NextResponse.json({ error: 'Invalid or expired reset token' }, { status: 400 });
  }
  return NextResponse.json({ ok: true });
}
