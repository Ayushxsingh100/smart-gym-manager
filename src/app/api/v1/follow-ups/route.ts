import { NextRequest, NextResponse } from 'next/server';
import { isNextResponse, requireSession } from '@/lib/api-guard';
import { listFollowUps } from '@/modules/reminders/service';

export async function GET(request: NextRequest) {
  const session = await requireSession();
  if (isNextResponse(session)) return session;
  const status = request.nextUrl.searchParams.get('status') ?? 'pending_queue';
  const followUps = await listFollowUps(session.gymId, { status });
  return NextResponse.json({ followUps });
}
