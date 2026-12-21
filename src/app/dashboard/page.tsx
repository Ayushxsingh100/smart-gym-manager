'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AppNav } from '@/components/AppNav';
import { formatInr } from '@/lib/money';

interface DashboardData {
  gymName: string;
  businessDate: string;
  filter: { fromDate: string; toDate: string };
  totalMembers: number;
  activeMembers: number;
  scheduledMembers: number;
  expiringMembers: number;
  expiredMembers: number;
  netCollectionsPaise: string;
  openingBalancesPaise: string;
  manualReversalsPaise: string;
  outstandingFeesPaise: string;
  pendingFollowUps: number;
}

export default function DashboardPage() {
  const router = useRouter();
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  function load(from?: string, to?: string) {
    const qs = new URLSearchParams();
    if (from) qs.set('fromDate', from);
    if (to) qs.set('toDate', to);
    fetch(`/api/v1/dashboard?${qs.toString()}`)
      .then(async (res) => {
        if (res.status === 401) {
          router.push('/login');
          return;
        }
        const json = await res.json();
        if (!res.ok) {
          setError(json.error ?? 'Could not load dashboard');
          return;
        }
        setData(json.dashboard);
        if (!from) setFromDate(json.dashboard.filter.fromDate);
        if (!to) setToDate(json.dashboard.filter.toDate);
      })
      .catch(() => setError('Network error (is PostgreSQL configured?)'));
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div>
      <AppNav />
      <section className="space-y-4">
        <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h1 className="text-xl font-semibold">{data?.gymName ?? 'Owner Dashboard'}</h1>
              <p className="text-xs text-slate-500">
                Live data · IST Date: {data?.businessDate ?? '—'}
              </p>
            </div>
            <div className="flex gap-2">
              <Link
                href="/members"
                className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
              >
                + Add Member
              </Link>
              <Link
                href="/follow-ups"
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Follow-ups
              </Link>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-end gap-2">
            <div>
              <label className="block text-xs text-slate-600">From</label>
              <input
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-600">To</label>
              <input
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs"
              />
            </div>
            <button
              type="button"
              onClick={() => load(fromDate, toDate)}
              className="rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-200"
            >
              Apply Filter
            </button>
          </div>
        </div>

        {error && (
          <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800 ring-1 ring-amber-200">
            {error}
          </p>
        )}

        {data && (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <KpiCard label="Total Members" value={String(data.totalMembers)} />
            <KpiCard label="Active (incl. expiring)" value={String(data.activeMembers)} />
            <KpiCard label="Expiring Soon" value={String(data.expiringMembers)} tone="amber" />
            <KpiCard label="Expired" value={String(data.expiredMembers)} tone="red" />
            <KpiCard label="Scheduled Future" value={String(data.scheduledMembers)} tone="blue" />
            <KpiCard label="Pending Follow-ups" value={String(data.pendingFollowUps)} />
            <KpiCard label="Net Collections" value={formatInr(data.netCollectionsPaise)} tone="emerald" />
            <KpiCard label="Outstanding Fees" value={formatInr(data.outstandingFeesPaise)} tone="red" />
            <KpiCard label="Opening Balances (excl.)" value={formatInr(data.openingBalancesPaise)} />
          </div>
        )}
      </section>
    </div>
  );
}

function KpiCard({
  label,
  value,
  tone = 'slate',
}: {
  label: string;
  value: string;
  tone?: 'slate' | 'emerald' | 'amber' | 'red' | 'blue';
}) {
  const colors = {
    slate: 'text-slate-900',
    emerald: 'text-emerald-700',
    amber: 'text-amber-700',
    red: 'text-red-700',
    blue: 'text-blue-700',
  }[tone];

  return (
    <div className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
      <p className="text-xs text-slate-500">{label}</p>
      <p className={`mt-1 text-lg font-semibold ${colors}`}>{value}</p>
    </div>
  );
}
