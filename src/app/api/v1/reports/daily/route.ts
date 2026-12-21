import { NextResponse } from 'next/server';
import { isNextResponse, requireSession } from '@/lib/api-guard';
import { listDailySummaries } from '@/modules/reports/service';

export async function GET() {
  const session = await requireSession();
  if (isNextResponse(session)) return session;
  const summaries = await listDailySummaries(session.gymId);
  return NextResponse.json({ summaries });
}
