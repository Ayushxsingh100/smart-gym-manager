import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { isNextResponse, isPgUniqueViolation, isValidUuid, requireJsonMutation } from '@/lib/api-guard';
import { updatePlan } from '@/modules/plans/service';

const updatePlanSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  durationDays: z.number().int().min(1).max(3660).optional(),
  priceRupees: z.string().trim().regex(/^[0-9]+(\.[0-9]{1,2})?$/).optional(),
  isActive: z.boolean().optional(),
});

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ planId: string }> }
) {
  const ctx = await requireJsonMutation(request);
  if (isNextResponse(ctx)) return ctx;
  const { planId } = await context.params;
  if (!isValidUuid(planId)) {
    return NextResponse.json({ error: 'Invalid plan ID' }, { status: 400 });
  }

  const parsed = updatePlanSchema.safeParse(ctx.body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid input' }, { status: 400 });
  }

  try {
    const plan = await updatePlan(ctx.session.gymId, ctx.session.userId, planId, parsed.data);
    if (!plan) return NextResponse.json({ error: 'Plan not found' }, { status: 404 });
    return NextResponse.json({ plan });
  } catch (err) {
    if (isPgUniqueViolation(err)) {
      return NextResponse.json({ error: 'A plan with that name already exists' }, { status: 409 });
    }
    return NextResponse.json({ error: 'Failed to update plan' }, { status: 400 });
  }
}
