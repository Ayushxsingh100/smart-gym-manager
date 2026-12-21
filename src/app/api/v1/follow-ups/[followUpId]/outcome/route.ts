import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { isNextResponse, isValidUuid, requireJsonMutation } from '@/lib/api-guard';
import { recordFollowUpOutcome } from '@/modules/reminders/service';

const schema = z.object({
  outcome: z.enum([
    'will_renew',
    'renewed',
    'callback_requested',
    'no_response',
    'not_interested',
    'invalid_number',
    'owner_marked_sent',
  ]),
  outcomeNote: z.string().trim().max(400).optional(),
});

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ followUpId: string }> }
) {
  const ctx = await requireJsonMutation(request);
  if (isNextResponse(ctx)) return ctx;
  const { followUpId } = await context.params;
  if (!isValidUuid(followUpId)) {
    return NextResponse.json({ error: 'Invalid follow-up ID' }, { status: 400 });
  }
  const parsed = schema.safeParse(ctx.body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid input' }, { status: 400 });
  }
  const updated = await recordFollowUpOutcome(
    ctx.session.gymId,
    ctx.session.userId,
    followUpId,
    parsed.data.outcome,
    parsed.data.outcomeNote
  );
  if (!updated) return NextResponse.json({ error: 'Follow-up task not found' }, { status: 404 });
  return NextResponse.json({ followUp: updated });
}
