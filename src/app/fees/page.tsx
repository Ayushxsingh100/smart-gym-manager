'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AppNav } from '@/components/AppNav';
import { formatInr } from '@/lib/money';

interface FeeRow {
  id: string;
  membership_id: string;
  member_name: string;
  phone_e164: string;
  plan_name: string;
  due_date: string;
  amount_due_paise: string;
  amount_paid_paise: string;
  outstanding_paise: string;
  status: string;
}

export default function FeesPage() {
  const router = useRouter();
  const [fees, setFees] = useState<FeeRow[]>([]);
  const [statusFilter, setStatusFilter] = useState('all');
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [submittingId, setSubmittingId] = useState<string | null>(null);
  const payKeysRef = useRef<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  async function load(st = statusFilter) {
    const qs = st && st !== 'all' ? `?status=${st}` : '';
    const res = await fetch(`/api/v1/fees${qs}`);
    if (res.status === 401) {
      router.push('/login');
      return;
    }
    const data = await res.json();
    if (res.ok) setFees(data.fees ?? []);
    else setError(data.error ?? 'Failed to load fees');
  }

  useEffect(() => {
    load().catch(() => setError('Network error'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function onRecordPayment(fee: FeeRow) {
    const amountRupees = amounts[fee.id]?.trim();
    if (!amountRupees || submittingId === fee.id) return;
    setError(null);
    setStatus(null);
    setSubmittingId(fee.id);
    const keyScope = `${fee.id}:${amountRupees}`;
    const idempotencyKey =
      payKeysRef.current[keyScope] ?? (payKeysRef.current[keyScope] = `ui-pay-${crypto.randomUUID()}`);
    try {
      const res = await fetch(`/api/v1/fees/${fee.id}/payments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amountRupees,
          paymentDate: new Date().toISOString().slice(0, 10),
          paymentMethodNote: 'manual_owner_confirmed',
          idempotencyKey,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? 'Payment failed');
        return;
      }
      delete payKeysRef.current[keyScope];
      setAmounts((prev) => ({ ...prev, [fee.id]: '' }));
      setStatus(`Recorded payment for ${fee.member_name}. Status: ${data.feeStatus}.`);
      await load();
    } finally {
      setSubmittingId(null);
    }
  }

  return (
    <div>
      <AppNav />
      <div className="space-y-4">
        <section className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
          <div>
            <h1 className="text-lg font-semibold">Fee Tracking</h1>
            <p className="text-xs text-slate-500">Manual owner-confirmed payments only (no payment gateway)</p>
          </div>
          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              load(e.target.value);
            }}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
          >
            <option value="all">All</option>
            <option value="unpaid">Unpaid</option>
            <option value="partially_paid">Partially paid</option>
            <option value="paid">Paid</option>
          </select>
        </section>

        {error && <p className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        {status && <p className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-700">{status}</p>}

        <section className="space-y-2">
          {fees.length === 0 ? (
            <p className="rounded-xl bg-white p-4 text-sm text-slate-500 ring-1 ring-slate-200">
              No fee records found.
            </p>
          ) : (
            fees.map((f) => (
              <div key={f.id} className="space-y-2 rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
                <div className="flex items-start justify-between">
                  <div>
                    <p className="font-medium text-slate-900">{f.member_name}</p>
                    <p className="text-xs text-slate-600">
                      {f.plan_name} · Due {f.due_date}
                    </p>
                  </div>
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium capitalize">
                    {f.status.replace('_', ' ')}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2 text-xs">
                  <div>
                    <span className="text-slate-500">Due:</span> {formatInr(f.amount_due_paise)}
                  </div>
                  <div>
                    <span className="text-slate-500">Paid:</span> {formatInr(f.amount_paid_paise)}
                  </div>
                  <div className="font-medium text-red-700">
                    Bal: {formatInr(f.outstanding_paise)}
                  </div>
                </div>
                {f.status !== 'paid' && (
                  <div className="flex gap-2">
                    <input
                      placeholder="Amount INR"
                      value={amounts[f.id] ?? ''}
                      onChange={(e) => setAmounts((prev) => ({ ...prev, [f.id]: e.target.value }))}
                      className="flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => onRecordPayment(f)}
                      className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
                    >
                      Record Payment
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </section>
      </div>
    </div>
  );
}
