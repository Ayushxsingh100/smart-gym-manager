import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { isNextResponse, isPgUniqueViolation, requireJsonMutation, requireSession } from '@/lib/api-guard';
import { listMembersWithMeta, registerMemberWithPlan } from '@/modules/members/service';

const registerMemberSchema = z.object({
  fullName: z.string().trim().min(1).max(120),
  phone: z.string().trim().min(7).max(32),
  planId: z.string().uuid(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  memberCode: z.string().trim().max(40).nullable().optional(),
  notes: z.string().trim().max(500).nullable().optional(),
  initialPaymentRupees: z.string().trim().regex(/^[0-9]+(\.[0-9]{1,2})?$/).optional(),
  paymentMethodNote: z.string().trim().max(60).optional(),
  idempotencyKey: z.string().trim().max(120).optional(),
});

export async function GET(request: NextRequest) {
  const session = await requireSession();
  if (isNextResponse(session)) return session;

  const search = request.nextUrl.searchParams.get('search') ?? undefined;
  const status = request.nextUrl.searchParams.get('status') ?? undefined;
  const includeArchived = request.nextUrl.searchParams.get('includeArchived') === 'true';
  const pageRaw = Number.parseInt(request.nextUrl.searchParams.get('page') ?? '1', 10);
  const sizeRaw = Number.parseInt(request.nextUrl.searchParams.get('pageSize') ?? '60', 10);

  const { rows, counts, pagination } = await listMembersWithMeta(session.gymId, {
    search,
    status,
    includeArchived,
    page: Number.isInteger(pageRaw) && pageRaw >= 1 ? pageRaw : 1,
    pageSize: Number.isInteger(sizeRaw) && sizeRaw >= 1 ? sizeRaw : 60,
  });
  return NextResponse.json({ members: rows, counts, pagination });
}

export async function POST(request: NextRequest) {
  const ctx = await requireJsonMutation(request);
  if (isNextResponse(ctx)) return ctx;

  const parsed = registerMemberSchema.safeParse(ctx.body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid input' }, { status: 400 });
  }

  try {
    const result = await registerMemberWithPlan(ctx.session.gymId, ctx.session.userId, parsed.data);
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    if (isPgUniqueViolation(err)) {
      return NextResponse.json({ error: 'A member with this phone number already exists in your gym' }, { status: 409 });
    }
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Failed to register member' }, { status: 400 });
  }
}
