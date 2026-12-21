import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { isNextResponse, requireJsonMutation } from '@/lib/api-guard';
import { commitMemberCsvImport } from '@/modules/members/service';

const schema = z.object({
  csvText: z.string().min(1).max(2_000_000),
  ownerConfirmed: z.literal(true),
});

export async function POST(request: NextRequest) {
  const ctx = await requireJsonMutation(request);
  if (isNextResponse(ctx)) return ctx;

  const parsed = schema.safeParse(ctx.body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Explicit owner confirmation and CSV content are required' }, { status: 400 });
  }

  try {
    const result = await commitMemberCsvImport(ctx.session.gymId, ctx.session.userId, parsed.data.csvText);
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Import failed' }, { status: 400 });
  }
}
