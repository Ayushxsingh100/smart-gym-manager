'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AppNav } from '@/components/AppNav';
import { formatInr } from '@/lib/money';

interface DailySummary {
  report_date: string;
  capture_mode: string;
  total_members: number;
  active_members: number;
  scheduled_members: number;
  expiring_members: number;
  expired_members: number;
  prev_day_collections_paise: string;
  outstanding_fees_paise: string;
  pending_follow_ups: number;
}

interface MonthlyReport {
  month: string;
  netCollectionsPaise: string;
  openingBalancesPaise: string;
  manualReversalsPaise: string;
}

interface RenewalRow {
  id: string;
  member_name: string;
  plan_name: string;
  renewal_type: string;
  start_date: string;
  end_date: string;
  effective_status: string;
  deferred_fee_approved: boolean;
  deferred_fee_note: string | null;
  amount_due_paise: string;
  amount_paid_paise: string;
  fee_status: string;
}

export default function ReportsPage() {
  const router = useRouter();
  const [summaries, setSummaries] = useState<DailySummary[]>([]);
  const [monthly, setMonthly] = useState<MonthlyReport | null>(null);
  const [renewals, setRenewals] = useState<RenewalRow[]>([]);
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [error, setError] = useState<string | null>(null);

  async function loadReports(targetMonth = month) {
    try {
      const [dRes, mRes, rRes] = await Promise.all([
        fetch('/api/v1/reports/daily'),
        fetch(`/api/v1/reports/monthly-collections?month=${encodeURIComponent(targetMonth)}`),
        fetch('/api/v1/reports/renewals'),
      ]);
      if (dRes.status === 401 || mRes.status === 401 || rRes.status === 401) {
        router.push('/login');
        return;
      }
      const dJson = await dRes.json();
      const mJson = await mRes.json();
      const rJson = await rRes.json();
      if (dRes.ok) setSummaries(dJson.summaries ?? []);
      if (mRes.ok) setMonthly(mJson.report ?? null);
      if (rRes.ok) setRenewals(rJson.report?.renewals ?? []);
    } catch {
      setError('Could not load reports');
    }
  }

  useEffect(() => {
    loadReports();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div>
      <AppNav />
      <div className="space-y-4">
        <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
          <h1 className="text-lg font-semibold">Reports & CSV Exports</h1>
          <div className="mt-3 flex flex-wrap gap-2">
            <a
              href="/api/v1/reports/export?type=daily"
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Export Daily Summaries CSV
            </a>
            <a
              href={`/api/v1/reports/export?type=monthly-collections&month=${encodeURIComponent(month)}`}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Export Monthly Collections CSV
            </a>
            <a
              href="/api/v1/reports/export?type=renewals"
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Export Renewals CSV
            </a>
          </div>
        </section>

        {error && <p className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}

        {/* Monthly Collections */}
        <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold">Monthly Collections ({monthly?.month ?? month})</h2>
            <div className="flex items-center gap-2">
              <input
                type="month"
                value={month}
                onChange={(e) => setMonth(e.target.value)}
                className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs"
              />
              <button
                type="button"
                onClick={() => loadReports(month)}
                className="rounded-lg bg-slate-100 px-3 py-1 text-xs font-medium hover:bg-slate-200"
              >
                Load
              </button>
            </div>
          </div>
          {monthly && (
            <div className="mt-3 grid grid-cols-3 gap-3 text-xs">
              <div>
                <p className="text-slate-500">Net Collections</p>
                <p className="text-base font-semibold text-emerald-700">
                  {formatInr(monthly.netCollectionsPaise)}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Reversals</p>
                <p className="text-base font-semibold text-red-700">
                  {formatInr(monthly.manualReversalsPaise)}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Opening Balances (excl.)</p>
                <p className="text-base font-semibold text-slate-700">
                  {formatInr(monthly.openingBalancesPaise)}
                </p>
              </div>
            </div>
          )}
        </section>

        {/* Renewals Report (FR-30) */}
        <section className="space-y-2">
          <h2 className="text-sm font-semibold text-slate-800">Membership Renewals Report</h2>
          {renewals.length === 0 ? (
            <p className="rounded-xl bg-white p-4 text-sm text-slate-500 ring-1 ring-slate-200">
              No renewals recorded in the current period.
            </p>
          ) : (
            renewals.map((r) => (
              <div key={r.id} className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200 text-xs">
                <div className="flex items-center justify-between">
                  <p className="font-medium text-slate-900">
                    {r.member_name} — {r.plan_name}
                  </p>
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 capitalize text-slate-700">
                    {r.renewal_type.replace('_', ' ')}
                  </span>
                </div>
                <p className="mt-1 text-slate-600">
                  {r.start_date} → {r.end_date} ({r.effective_status}) · Paid {formatInr(r.amount_paid_paise)} /{' '}
                  {formatInr(r.amount_due_paise)}
                </p>
                {r.deferred_fee_approved && (
                  <p className="mt-1 text-amber-800">Deferred-fee note: {r.deferred_fee_note}</p>
                )}
              </div>
            ))
          )}
        </section>

        {/* Retained Daily Summaries */}
        <section className="space-y-2">
          <h2 className="text-sm font-semibold text-slate-800">Retained Daily Summaries</h2>
          {summaries.length === 0 ? (
            <p className="rounded-xl bg-white p-4 text-sm text-slate-500 ring-1 ring-slate-200">
              No daily summaries generated yet. They are produced by the 08:00 AM IST background worker.
            </p>
          ) : (
            summaries.map((s) => (
              <div key={s.report_date} className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
                <div className="flex items-center justify-between">
                  <p className="font-medium text-slate-900">{s.report_date}</p>
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">
                    {s.capture_mode}
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-600">
                  Total: {s.total_members} · Active: {s.active_members} · Expiring: {s.expiring_members} ·
                  Expired: {s.expired_members} · Scheduled: {s.scheduled_members}
                </p>
                <p className="mt-1 text-xs text-slate-600">
                  Prev Day Collections: {formatInr(s.prev_day_collections_paise)} · Outstanding:{' '}
                  {formatInr(s.outstanding_fees_paise)} · Pending Follow-ups: {s.pending_follow_ups}
                </p>
              </div>
            ))
          )}
        </section>
      </div>
    </div>
  );
}
