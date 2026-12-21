import { NextRequest, NextResponse } from 'next/server';
import { isNextResponse, requireSession } from '@/lib/api-guard';
import { getLiveDashboard } from '@/modules/reports/service';

export async function GET(request: NextRequest) {
  const session = await requireSession();
  if (isNextResponse(session)) return session;

  const fromDate = request.nextUrl.searchParams.get('fromDate') ?? undefined;
  const toDate = request.nextUrl.searchParams.get('toDate') ?? undefined;
  const dashboard = await getLiveDashboard(session.gymId, { fromDate, toDate });
  return NextResponse.json({ dashboard });
}
