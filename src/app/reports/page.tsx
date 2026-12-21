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

export default function ReportsPage() {
  const router = useRouter();
  const [summaries, setSummaries] = useState<DailySummary[]>([]);
  const [monthly, setMonthly] = useState<MonthlyReport | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      fetch('/api/v1/reports/daily'),
      fetch('/api/v1/reports/monthly-collections'),
    ])
      .then(async ([dRes, mRes]) => {
        if (dRes.status === 401 || mRes.status === 401) {
          router.push('/login');
          return;
        }
        const dJson = await dRes.json();
        const mJson = await mRes.json();
        if (dRes.ok) setSummaries(dJson.summaries ?? []);
        if (mRes.ok) setMonthly(mJson.report ?? null);
      })
      .catch(() => setError('Could not load reports'));
  }, [router]);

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
              href="/api/v1/reports/export?type=monthly-collections"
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

        {monthly && (
          <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
            <h2 className="text-sm font-semibold">Monthly Collections ({monthly.month})</h2>
            <div className="mt-2 grid grid-cols-3 gap-3 text-xs">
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
          </section>
        )}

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
