import { NextRequest, NextResponse } from 'next/server';
import { withTenantTx } from '@/lib/db';
import { verifyCsrfOrigin } from '@/modules/auth/csrf';
import { getActiveSessionFromCookie } from '@/modules/auth/session';
import { generateUuid } from '@/modules/auth/tokens';
import { normalizePhoneE164 } from '@/lib/phone';
import { updateGymSchema } from '@/lib/validation';

export async function GET() {
  const session = await getActiveSessionFromCookie();
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const gym = await withTenantTx('app', session.gymId, async (client) => {
    const res = await client.query(
      `SELECT id, name, phone_e164, email, address, logo_mime_type,
              (logo_bytes IS NOT NULL) AS has_logo,
              timezone, currency_code, expiring_window_days, operating_mode, updated_at
       FROM gyms WHERE id = $1`,
      [session.gymId]
    );
    return res.rows[0] ?? null;
  });

  if (!gym) {
    return NextResponse.json({ error: 'Gym not found' }, { status: 404 });
  }
  return NextResponse.json({ gym });
}

export async function PATCH(request: NextRequest) {
  if (!verifyCsrfOrigin(request)) {
    return NextResponse.json({ error: 'Invalid origin' }, { status: 403 });
  }
  const session = await getActiveSessionFromCookie();
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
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

  const parsed = updateGymSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid input' }, { status: 400 });
  }

  let normalizedPhone: string | null | undefined;
  if (parsed.data.phone !== undefined) {
    if (parsed.data.phone === null || parsed.data.phone === '') {
      normalizedPhone = null;
    } else {
      try {
        normalizedPhone = normalizePhoneE164(parsed.data.phone);
      } catch (err) {
        return NextResponse.json(
          { error: err instanceof Error ? err.message : 'Invalid phone number' },
          { status: 400 }
        );
      }
    }
  }

  const updated = await withTenantTx('app', session.gymId, async (client) => {
    const res = await client.query(
      `UPDATE gyms
       SET name = COALESCE($2, name),
           phone_e164 = CASE WHEN $3::boolean THEN $4 ELSE phone_e164 END,
           email = CASE WHEN $5::boolean THEN $6 ELSE email END,
           address = CASE WHEN $7::boolean THEN $8 ELSE address END,
           expiring_window_days = COALESCE($9, expiring_window_days),
           updated_at = NOW()
       WHERE id = $1
       RETURNING id, name, phone_e164, email, address, logo_mime_type,
                 (logo_bytes IS NOT NULL) AS has_logo,
                 timezone, currency_code, expiring_window_days, operating_mode, updated_at`,
      [
        session.gymId,
        parsed.data.name ?? null,
        parsed.data.phone !== undefined,
        normalizedPhone ?? null,
        parsed.data.email !== undefined,
        parsed.data.email ?? null,
        parsed.data.address !== undefined,
        parsed.data.address ?? null,
        parsed.data.expiringWindowDays ?? null,
      ]
    );

    await client.query(
      `INSERT INTO audit_logs (id, gym_id, actor_user_id, actor_type, action, entity_type, entity_id, metadata)
       VALUES ($1, $2, $3, 'owner', 'gym_updated', 'gym', $2, '{}'::jsonb)`,
      [generateUuid(), session.gymId, session.userId]
    );
    return res.rows[0] ?? null;
  });

  return NextResponse.json({ gym: updated });
}
