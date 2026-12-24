import { NextRequest, NextResponse } from 'next/server';
import { isNextResponse, requireSession } from '@/lib/api-guard';
import { buildCsvDocument } from '@/lib/csv';
import { formatInr } from '@/lib/money';
import { getMonthlyCollectionReport, getRenewalReport, listDailySummaries } from '@/modules/reports/service';

export async function GET(request: NextRequest) {
  const session = await requireSession();
  if (isNextResponse(session)) return session;

  const type = request.nextUrl.searchParams.get('type') ?? 'daily';
  let csv = '';
  let filename = 'gymniti-report.csv';

  if (type === 'monthly-collections') {
    const month = request.nextUrl.searchParams.get('month') ?? undefined;
    const report = await getMonthlyCollectionReport(session.gymId, month);
    filename = `collections-${report.month}.csv`;
    csv = buildCsvDocument(
      ['Date', 'Member', 'Entry Type', 'Amount (INR)', 'Method Note', 'Reversal Reason'],
      report.entries.map((e) => [
        e.payment_date,
        e.member_name,
        e.entry_type,
        formatInr(e.amount_paise),
        e.payment_method_note ?? '',
        e.reversal_reason ?? '',
      ])
    );
  } else if (type === 'renewals') {
    const monthParam = request.nextUrl.searchParams.get('month');
    let fromDate = request.nextUrl.searchParams.get('fromDate') ?? undefined;
    let toDate = request.nextUrl.searchParams.get('toDate') ?? undefined;
    if (monthParam && /^\d{4}-\d{2}$/.test(monthParam) && (!fromDate || !toDate)) {
      const [y, m] = monthParam.split('-').map(Number);
      const lastDay = y && m ? new Date(Date.UTC(y, m, 0)).getUTCDate() : 28;
      fromDate = `${monthParam}-01`;
      toDate = `${monthParam}-${String(lastDay).padStart(2, '0')}`;
    }
    const report = await getRenewalReport(session.gymId, { fromDate, toDate });
    filename = `renewals-${report.fromDate}-to-${report.toDate}.csv`;
    csv = buildCsvDocument(
      ['Member', 'Plan', 'Type', 'Start Date', 'End Date', 'Status', 'Fee Due', 'Fee Paid', 'Deferred Approved', 'Deferred Note'],
      report.renewals.map((r) => [
        r.member_name,
        r.plan_name,
        r.renewal_type,
        r.start_date,
        r.end_date,
        r.effective_status,
        formatInr(r.amount_due_paise),
        formatInr(r.amount_paid_paise),
        r.deferred_fee_approved ? 'Yes' : 'No',
        r.deferred_fee_note ?? '',
      ])
    );
  } else {
    const summaries = await listDailySummaries(session.gymId, 365);
    filename = 'daily-summaries.csv';
    csv = buildCsvDocument(
      ['Date', 'Capture Mode', 'Total Members', 'Active', 'Scheduled', 'Expiring', 'Expired', 'Prev Day Collections', 'Outstanding Fees', 'Pending Follow-ups'],
      summaries.map((s) => [
        s.report_date,
        s.capture_mode,
        s.total_members,
        s.active_members,
        s.scheduled_members,
        s.expiring_members,
        s.expired_members,
        formatInr(s.prev_day_collections_paise),
        formatInr(s.outstanding_fees_paise),
        s.pending_follow_ups,
      ])
    );
  }

  return new NextResponse(csv, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
