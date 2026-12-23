import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { isNextResponse, isValidUuid, requireJsonMutation } from '@/lib/api-guard';
import { ConflictError, NotFoundError, reversePayment } from '@/modules/fees/service';

const schema = z.object({
  reason: z.string().trim().min(3).max(300),
  idempotencyKey: z.string().trim().min(4).max(120),
});

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ paymentId: string }> }
) {
  const ctx = await requireJsonMutation(request);
  if (isNextResponse(ctx)) return ctx;
  const { paymentId } = await context.params;
  if (!isValidUuid(paymentId)) {
    return NextResponse.json({ error: 'Invalid payment ID' }, { status: 400 });
  }

  const parsed = schema.safeParse(ctx.body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid input' }, { status: 400 });
  }

  try {
    const result = await reversePayment(ctx.session.gymId, ctx.session.userId, {
      paymentId,
      ...parsed.data,
    });
    return NextResponse.json(result, { status: result.replayed ? 200 : 201 });
  } catch (err) {
    if (err instanceof NotFoundError) {
      return NextResponse.json({ error: err.message }, { status: 404 });
    }
    if (err instanceof ConflictError) {
      return NextResponse.json({ error: err.message }, { status: 409 });
    }
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Reversal failed' }, { status: 400 });
  }
}
