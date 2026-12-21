import { NextRequest, NextResponse } from 'next/server';
import { isNextResponse, requireSession } from '@/lib/api-guard';
import { listFees } from '@/modules/fees/service';

export async function GET(request: NextRequest) {
  const session = await requireSession();
  if (isNextResponse(session)) return session;
  const status = request.nextUrl.searchParams.get('status') ?? undefined;
  const fees = await listFees(session.gymId, { status });
  return NextResponse.json({ fees });
}
