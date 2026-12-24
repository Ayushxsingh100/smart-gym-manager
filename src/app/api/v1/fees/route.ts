import { NextRequest, NextResponse } from 'next/server';
import { isNextResponse, requireSession } from '@/lib/api-guard';
import { listFeesWithMeta } from '@/modules/fees/service';

export async function GET(request: NextRequest) {
  const session = await requireSession();
  if (isNextResponse(session)) return session;
  const status = request.nextUrl.searchParams.get('status') ?? undefined;
  const search = request.nextUrl.searchParams.get('search') ?? undefined;
  const pageRaw = Number.parseInt(request.nextUrl.searchParams.get('page') ?? '1', 10);
  const sizeRaw = Number.parseInt(request.nextUrl.searchParams.get('pageSize') ?? '50', 10);

  const { rows, summary, pagination } = await listFeesWithMeta(session.gymId, {
    status,
    search,
    page: Number.isInteger(pageRaw) && pageRaw >= 1 ? pageRaw : 1,
    pageSize: Number.isInteger(sizeRaw) && sizeRaw >= 1 ? sizeRaw : 50,
  });

  return NextResponse.json({ fees: rows, summary, pagination });
}
