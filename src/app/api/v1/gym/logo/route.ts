import { NextRequest, NextResponse } from 'next/server';
import { withTenantTx } from '@/lib/db';
import { verifyCsrfOrigin } from '@/modules/auth/csrf';
import { getActiveSessionFromCookie } from '@/modules/auth/session';
import { generateUuid } from '@/modules/auth/tokens';
import { MAX_LOGO_BYTES, validateLogoUpload } from '@/lib/image-check';

export async function GET() {
  const session = await getActiveSessionFromCookie();
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const row = await withTenantTx('app', session.gymId, async (client) => {
    const res = await client.query(
      'SELECT logo_mime_type, logo_bytes FROM gyms WHERE id = $1',
      [session.gymId]
    );
    return res.rows[0] ?? null;
  });

  if (!row || !row.logo_bytes || !row.logo_mime_type) {
    return NextResponse.json({ error: 'No logo uploaded' }, { status: 404 });
  }

  return new NextResponse(new Uint8Array(row.logo_bytes), {
    status: 200,
    headers: {
      'Content-Type': row.logo_mime_type,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, max-age=300',
    },
  });
}

export async function POST(request: NextRequest) {
  if (!verifyCsrfOrigin(request)) {
    return NextResponse.json({ error: 'Invalid origin' }, { status: 403 });
  }
  const session = await getActiveSessionFromCookie();
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const contentLength = Number.parseInt(request.headers.get('content-length') ?? '0', 10);
  if (contentLength > MAX_LOGO_BYTES + 16_384) {
    return NextResponse.json({ error: 'Logo file exceeds 256 KB limit' }, { status: 413 });
  }

  const declaredMime = request.headers.get('content-type')?.split(';')[0]?.trim();
  const arrayBuf = await request.arrayBuffer();
  const bytes = Buffer.from(arrayBuf);

  let validated: ReturnType<typeof validateLogoUpload>;
  try {
    validated = validateLogoUpload(bytes, declaredMime);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Invalid image upload' },
      { status: 400 }
    );
  }

  await withTenantTx('app', session.gymId, async (client) => {
    await client.query(
      `UPDATE gyms SET logo_mime_type = $2, logo_bytes = $3, updated_at = NOW() WHERE id = $1`,
      [session.gymId, validated.mimeType, validated.bytes]
    );
    await client.query(
      `INSERT INTO audit_logs (id, gym_id, actor_user_id, actor_type, action, entity_type, entity_id, metadata)
       VALUES ($1, $2, $3, 'owner', 'gym_logo_updated', 'gym', $2, $4::jsonb)`,
      [generateUuid(), session.gymId, session.userId, JSON.stringify({ mime: validated.mimeType, bytes: validated.bytes.length })]
    );
  });

  return NextResponse.json({ ok: true, mimeType: validated.mimeType, sizeBytes: validated.bytes.length });
}
