import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { isNextResponse, requireJsonMutation } from '@/lib/api-guard';
import { previewMemberCsvImport } from '@/modules/members/service';

const schema = z.object({
  csvText: z.string().min(1).max(2_000_000),
});

export async function POST(request: NextRequest) {
  const ctx = await requireJsonMutation(request);
  if (isNextResponse(ctx)) return ctx;

  const parsed = schema.safeParse(ctx.body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'CSV content is required' }, { status: 400 });
  }

  const preview = await previewMemberCsvImport(ctx.session.gymId, parsed.data.csvText);
  return NextResponse.json({ preview });
}
