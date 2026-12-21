import { NextRequest, NextResponse } from 'next/server';
import { isNextResponse, requireSession } from '@/lib/api-guard';
import { getMonthlyCollectionReport } from '@/modules/reports/service';

export async function GET(request: NextRequest) {
  const session = await requireSession();
  if (isNextResponse(session)) return session;
  const month = request.nextUrl.searchParams.get('month') ?? undefined;
  const report = await getMonthlyCollectionReport(session.gymId, month);
  return NextResponse.json({ report });
}
