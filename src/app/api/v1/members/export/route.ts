import { NextResponse } from 'next/server';
import { isNextResponse, requireSession } from '@/lib/api-guard';
import { buildCsvDocument } from '@/lib/csv';
import { listMembers } from '@/modules/members/service';

export async function GET() {
  const session = await requireSession();
  if (isNextResponse(session)) return session;

  const members = await listMembers(session.gymId, { includeArchived: true, limit: 5000 });
  const csv = buildCsvDocument(
    ['Full Name', 'Phone (E.164)', 'Plan', 'Start Date', 'End Date', 'Status', 'Fee Status', 'Archived'],
    members.map((m) => [
      m.full_name,
      m.phone_e164,
      m.plan_name ?? '',
      m.start_date ?? '',
      m.end_date ?? '',
      m.effective_status ?? '',
      m.fee_status ?? '',
      m.is_archived ? 'Yes' : 'No',
    ])
  );

  return new NextResponse(csv, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="smart-gym-members.csv"',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
