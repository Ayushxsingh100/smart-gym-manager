import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { isNextResponse, isPgExclusionViolation, isPgUniqueViolation, isValidUuid, requireJsonMutation } from '@/lib/api-guard';
import { ConflictError, NotFoundError, renewMembership } from '@/modules/fees/service';

const schema = z.object({
  planId: z.string().uuid(),
  renewalIdempotencyKey: z.string().trim().min(4).max(120),
  approvedStartDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  paymentRupees: z.string().trim().regex(/^[0-9]+(\.[0-9]{1,2})?$/).optional(),
  paymentMethodNote: z.string().trim().max(60).optional(),
  paymentIdempotencyKey: z.string().trim().max(120).optional(),
  deferredFeeApproved: z.boolean().optional(),
  deferredFeeNote: z.string().trim().max(300).optional(),
});

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ membershipId: string }> }
) {
  const ctx = await requireJsonMutation(request);
  if (isNextResponse(ctx)) return ctx;
  const { membershipId } = await context.params;
  if (!isValidUuid(membershipId)) {
    return NextResponse.json({ error: 'Invalid membership ID' }, { status: 400 });
  }

  const parsed = schema.safeParse(ctx.body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid input' }, { status: 400 });
  }

  try {
    const result = await renewMembership(ctx.session.gymId, ctx.session.userId, {
      membershipId,
      ...parsed.data,
    });
    return NextResponse.json(result, { status: result.replayed ? 200 : 201 });
  } catch (err) {
    if (err instanceof NotFoundError) {
      return NextResponse.json({ error: err.message }, { status: 404 });
    }
    if (err instanceof ConflictError || isPgUniqueViolation(err) || isPgExclusionViolation(err)) {
      return NextResponse.json({ error: err instanceof Error ? err.message : 'Conflicting renewal period' }, { status: 409 });
    }
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Renewal failed' }, { status: 400 });
  }
}
