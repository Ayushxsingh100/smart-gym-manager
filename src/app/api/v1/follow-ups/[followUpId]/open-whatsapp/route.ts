import { NextRequest, NextResponse } from 'next/server';
import { isNextResponse, isValidUuid, requireJsonMutation } from '@/lib/api-guard';
import { markWhatsAppOpened } from '@/modules/reminders/service';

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
  try {
    const result = await markWhatsAppOpened(ctx.session.gymId, followUpId);
    if (!result) return NextResponse.json({ error: 'Follow-up task not found' }, { status: 404 });
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Failed to open WhatsApp link' }, { status: 400 });
  }
}
