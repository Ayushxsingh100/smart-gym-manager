'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AppNav } from '@/components/AppNav';
import { formatInr } from '@/lib/money';

interface MemberRow {
  id: string;
  full_name: string;
  phone_e164: string;
  plan_name: string | null;
  start_date: string | null;
  end_date: string | null;
  effective_status: string | null;
  fee_status: string | null;
  amount_due_paise: string | null;
  amount_paid_paise: string | null;
}

interface PlanOption {
  id: string;
  name: string;
  duration_days: number;
  price_paise: string;
}

export default function MembersPage() {
  const router = useRouter();
  const [members, setMembers] = useState<MemberRow[]>([]);
  const [plans, setPlans] = useState<PlanOption[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [planId, setPlanId] = useState('');
  const [startDate, setStartDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [initialPaid, setInitialPaid] = useState('');
  const [csvText, setCsvText] = useState('');
  const [previewInfo, setPreviewInfo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  async function loadAll(q = search, st = statusFilter) {
    const qs = new URLSearchParams();
    if (q) qs.set('search', q);
    if (st && st !== 'all') qs.set('status', st);
    const [mRes, pRes] = await Promise.all([
      fetch(`/api/v1/members?${qs.toString()}`),
      fetch('/api/v1/plans'),
    ]);
    if (mRes.status === 401 || pRes.status === 401) {
      router.push('/login');
      return;
    }
    const mJson = await mRes.json();
    const pJson = await pRes.json();
    if (mRes.ok) setMembers(mJson.members ?? []);
    if (pRes.ok) {
      const list = pJson.plans ?? [];
      setPlans(list);
      if (!planId && list[0]) setPlanId(list[0].id);
    }
  }

  useEffect(() => {
    loadAll().catch(() => setError('Network error'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function onAddMember(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setStatus(null);
    const res = await fetch('/api/v1/members', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName,
        phone,
        planId,
        startDate,
        initialPaymentRupees: initialPaid.trim() || undefined,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error ?? 'Failed to add member');
      return;
    }
    setFullName('');
    setPhone('');
    setInitialPaid('');
    setStatus(`Member added. Valid through ${data.endDate} (inclusive).`);
    await loadAll();
  }

  async function onPreviewCsv() {
    setError(null);
    setPreviewInfo(null);
    const res = await fetch('/api/v1/members/import/preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ csvText }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error ?? 'Preview failed');
      return;
    }
    const p = data.preview;
    setPreviewInfo(
      `Total: ${p.totalRows}, Valid: ${p.validRows}, Errors: ${p.errorRows}, Opening balances (excl. from collections): ${formatInr(p.totalOpeningBalancePaise)}`
    );
  }

  async function onCommitCsv() {
    setError(null);
    setStatus(null);
    const res = await fetch('/api/v1/members/import/commit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ csvText, ownerConfirmed: true }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error ?? 'Import failed');
      return;
    }
    setStatus(`Imported ${data.importedCount} members successfully.`);
    setCsvText('');
    setPreviewInfo(null);
    await loadAll();
  }

  return (
    <div>
      <AppNav />
      <div className="space-y-4">
        <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
          <div className="flex items-center justify-between">
            <h1 className="text-lg font-semibold">Add Member</h1>
            <a
              href="/api/v1/members/export"
              className="rounded-lg border border-slate-300 px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Export CSV
            </a>
          </div>
          <form onSubmit={onAddMember} className="mt-3 grid gap-3 sm:grid-cols-2">
            <input
              required
              placeholder="Full name"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              required
              placeholder="Phone (+91 or 10-digit)"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <select
              required
              value={planId}
              onChange={(e) => setPlanId(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              {plans.length === 0 && <option value="">Create a plan first</option>}
              {plans.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.duration_days}d · {formatInr(p.price_paise)})
                </option>
              ))}
            </select>
            <input
              required
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              placeholder="Initial payment INR (optional)"
              value={initialPaid}
              onChange={(e) => setInitialPaid(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm sm:col-span-2"
            />
            <button
              type="submit"
              disabled={plans.length === 0}
              className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50 sm:col-span-2"
            >
              Register Member
            </button>
          </form>
          {error && <p className="mt-2 text-sm text-red-700">{error}</p>}
          {status && <p className="mt-2 text-sm text-emerald-700">{status}</p>}
        </section>

        <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200 space-y-2">
          <h2 className="text-sm font-semibold">CSV Import (Dry-Run Preview First)</h2>
          <p className="text-xs text-slate-500">
            Columns: name,phone,plan,start_date,opening_paid (optional)
          </p>
          <textarea
            rows={3}
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            placeholder="name,phone,plan,start_date,opening_paid"
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono"
          />
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onPreviewCsv}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700"
            >
              Preview CSV
            </button>
            <button
              type="button"
              onClick={onCommitCsv}
              disabled={!previewInfo}
              className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50"
            >
              Confirm & Import
            </button>
          </div>
          {previewInfo && <p className="text-xs text-slate-700">{previewInfo}</p>}
        </section>

        <section className="space-y-2">
          <div className="flex flex-wrap gap-2">
            <input
              placeholder="Search name or phone..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            />
            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                loadAll(search, e.target.value);
              }}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="all">All statuses</option>
              <option value="active">Active</option>
              <option value="expiring">Expiring</option>
              <option value="scheduled">Scheduled</option>
              <option value="expired">Expired</option>
            </select>
            <button
              type="button"
              onClick={() => loadAll(search, statusFilter)}
              className="rounded-lg bg-slate-100 px-3 py-2 text-xs font-medium"
            >
              Search
            </button>
          </div>

          {members.length === 0 ? (
            <p className="rounded-xl bg-white p-4 text-sm text-slate-500 ring-1 ring-slate-200">
              No matching members.
            </p>
          ) : (
            members.map((m) => (
              <div key={m.id} className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <Link
                      href={`/members/${m.id}`}
                      className="font-medium text-slate-900 hover:underline"
                    >
                      {m.full_name}
                    </Link>
                    <p className="text-xs text-slate-600">{m.phone_e164}</p>
                    {m.plan_name && (
                      <p className="mt-1 text-xs text-slate-600">
                        {m.plan_name}: {m.start_date} → {m.end_date}
                      </p>
                    )}
                  </div>
                  <div className="text-right">
                    <span
                      className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium capitalize ${
                        m.effective_status === 'active'
                          ? 'bg-emerald-100 text-emerald-800'
                          : m.effective_status === 'expiring'
                            ? 'bg-amber-100 text-amber-800'
                            : m.effective_status === 'scheduled'
                              ? 'bg-blue-100 text-blue-800'
                              : m.effective_status === 'expired'
                                ? 'bg-red-100 text-red-800'
                                : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {m.effective_status ?? 'none'}
                    </span>
                    {m.fee_status && (
                      <p className="mt-1 text-xs text-slate-500">Fee: {m.fee_status}</p>
                    )}
                  </div>
                </div>
              </div>
            ))
          )}
        </section>
      </div>
    </div>
  );
}
