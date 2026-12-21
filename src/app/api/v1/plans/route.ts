import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { isNextResponse, isPgUniqueViolation, requireJsonMutation, requireSession } from '@/lib/api-guard';
import { createPlan, listPlans } from '@/modules/plans/service';

const createPlanSchema = z.object({
  name: z.string().trim().min(1).max(100),
  durationDays: z.number().int().min(1).max(3660),
  priceRupees: z.string().trim().regex(/^[0-9]+(\.[0-9]{1,2})?$/, 'Invalid INR price'),
});

export async function GET(request: NextRequest) {
  const session = await requireSession();
  if (isNextResponse(session)) return session;
  const includeInactive = request.nextUrl.searchParams.get('includeInactive') === 'true';
  const plans = await listPlans(session.gymId, includeInactive);
  return NextResponse.json({ plans });
}

export async function POST(request: NextRequest) {
  const ctx = await requireJsonMutation(request);
  if (isNextResponse(ctx)) return ctx;

  const parsed = createPlanSchema.safeParse(ctx.body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid input' }, { status: 400 });
  }

  try {
    const plan = await createPlan(ctx.session.gymId, ctx.session.userId, parsed.data);
    return NextResponse.json({ plan }, { status: 201 });
  } catch (err) {
    if (isPgUniqueViolation(err)) {
      return NextResponse.json({ error: 'A plan with that name already exists' }, { status: 409 });
    }
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Failed to create plan' }, { status: 400 });
  }
}
