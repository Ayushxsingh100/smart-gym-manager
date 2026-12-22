import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { isNextResponse, isValidUuid, requireJsonMutation } from '@/lib/api-guard';
import { ConflictError, NotFoundError, recordManualPayment } from '@/modules/fees/service';

const schema = z.object({
  amountRupees: z.string().trim().regex(/^[0-9]+(\.[0-9]{1,2})?$/),
  paymentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  paymentMethodNote: z.string().trim().max(60).optional(),
  referenceNote: z.string().trim().max(200).optional(),
  idempotencyKey: z.string().trim().min(4).max(120),
});

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ feeId: string }> }
) {
  const ctx = await requireJsonMutation(request);
  if (isNextResponse(ctx)) return ctx;
  const { feeId } = await context.params;
  if (!isValidUuid(feeId)) {
    return NextResponse.json({ error: 'Invalid fee ID' }, { status: 400 });
  }

  const parsed = schema.safeParse(ctx.body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid input' }, { status: 400 });
  }

  try {
    const result = await recordManualPayment(ctx.session.gymId, ctx.session.userId, {
      feeId,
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
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Payment failed' }, { status: 400 });
  }
}
