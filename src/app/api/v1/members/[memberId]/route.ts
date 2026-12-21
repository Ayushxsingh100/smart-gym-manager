import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { isNextResponse, isPgUniqueViolation, isValidUuid, requireJsonMutation, requireSession } from '@/lib/api-guard';
import { withTenantTx } from '@/lib/db';
import { normalizePhoneE164 } from '@/lib/phone';
import { generateUuid } from '@/modules/auth/tokens';
import { getMemberProfile } from '@/modules/members/service';

const updateMemberSchema = z.object({
  fullName: z.string().trim().min(1).max(120).optional(),
  phone: z.string().trim().min(7).max(32).optional(),
  memberCode: z.string().trim().max(40).nullable().optional(),
  notes: z.string().trim().max(500).nullable().optional(),
  isArchived: z.boolean().optional(),
});

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ memberId: string }> }
) {
  const session = await requireSession();
  if (isNextResponse(session)) return session;
  const { memberId } = await context.params;
  if (!isValidUuid(memberId)) {
    return NextResponse.json({ error: 'Invalid member ID' }, { status: 400 });
  }
  const profile = await getMemberProfile(session.gymId, memberId);
  if (!profile) {
    return NextResponse.json({ error: 'Member not found' }, { status: 404 });
  }
  return NextResponse.json(profile);
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ memberId: string }> }
) {
  const ctx = await requireJsonMutation(request);
  if (isNextResponse(ctx)) return ctx;
  const { memberId } = await context.params;
  if (!isValidUuid(memberId)) {
    return NextResponse.json({ error: 'Invalid member ID' }, { status: 400 });
  }

  const parsed = updateMemberSchema.safeParse(ctx.body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid input' }, { status: 400 });
  }

  let normalizedPhone: string | undefined;
  if (parsed.data.phone !== undefined) {
    try {
      normalizedPhone = normalizePhoneE164(parsed.data.phone);
    } catch (err) {
      return NextResponse.json({ error: err instanceof Error ? err.message : 'Invalid phone' }, { status: 400 });
    }
  }

  try {
    const updated = await withTenantTx('app', ctx.session.gymId, async (client) => {
      const res = await client.query(
        `UPDATE members
         SET full_name = COALESCE($3, full_name),
             phone_e164 = COALESCE($4, phone_e164),
             phone_display = COALESCE($4, phone_display),
             member_code = CASE WHEN $5::boolean THEN $6 ELSE member_code END,
             notes = CASE WHEN $7::boolean THEN $8 ELSE notes END,
             is_archived = COALESCE($9, is_archived),
             updated_at = NOW()
         WHERE gym_id = $1 AND id = $2
         RETURNING id, member_code, full_name, phone_e164, phone_display, notes, is_archived, updated_at`,
        [
          ctx.session.gymId,
          memberId,
          parsed.data.fullName ?? null,
          normalizedPhone ?? null,
          parsed.data.memberCode !== undefined,
          parsed.data.memberCode ?? null,
          parsed.data.notes !== undefined,
          parsed.data.notes ?? null,
          parsed.data.isArchived ?? null,
        ]
      );
      if (!res.rows[0]) return null;
      await client.query(
        `INSERT INTO audit_logs (id, gym_id, actor_user_id, actor_type, action, entity_type, entity_id, metadata)
         VALUES ($1, $2, $3, 'owner', 'member_updated', 'member', $4, '{}'::jsonb)`,
        [generateUuid(), ctx.session.gymId, ctx.session.userId, memberId]
      );
      return res.rows[0];
    });
    if (!updated) return NextResponse.json({ error: 'Member not found' }, { status: 404 });
    return NextResponse.json({ member: updated });
  } catch (err) {
    if (isPgUniqueViolation(err)) {
      return NextResponse.json({ error: 'Phone number already used by another member' }, { status: 409 });
    }
    return NextResponse.json({ error: 'Failed to update member' }, { status: 400 });
  }
}
