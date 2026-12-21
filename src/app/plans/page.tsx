'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { AppNav } from '@/components/AppNav';
import { formatInr } from '@/lib/money';

interface Plan {
  id: string;
  name: string;
  duration_days: number;
  price_paise: string;
  is_active: boolean;
}

export default function PlansPage() {
  const router = useRouter();
  const [plans, setPlans] = useState<Plan[]>([]);
  const [name, setName] = useState('');
  const [durationDays, setDurationDays] = useState('30');
  const [priceRupees, setPriceRupees] = useState('1500');
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  async function loadPlans() {
    const res = await fetch('/api/v1/plans?includeInactive=true');
    if (res.status === 401) {
      router.push('/login');
      return;
    }
    const data = await res.json();
    if (res.ok) setPlans(data.plans ?? []);
    else setError(data.error ?? 'Failed to load plans');
  }

  useEffect(() => {
    loadPlans().catch(() => setError('Network error'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function onCreate(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setStatus(null);
    const res = await fetch('/api/v1/plans', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name,
        durationDays: Number.parseInt(durationDays, 10),
        priceRupees,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error ?? 'Could not create plan');
      return;
    }
    setName('');
    setStatus('Plan created.');
    await loadPlans();
  }

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editDays, setEditDays] = useState('');
  const [editPrice, setEditPrice] = useState('');

  async function onSaveEdit(planId: string) {
    setError(null);
    setStatus(null);
    const res = await fetch(`/api/v1/plans/${planId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: editName,
        durationDays: Number.parseInt(editDays, 10),
        priceRupees: editPrice,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error ?? 'Could not update plan');
      return;
    }
    setEditingId(null);
    setStatus('Plan updated.');
    await loadPlans();
  }

  async function toggleActive(plan: Plan) {
    const res = await fetch(`/api/v1/plans/${plan.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isActive: !plan.is_active }),
    });
    if (res.ok) await loadPlans();
  }

  return (
    <div>
      <AppNav />
      <div className="space-y-4">
        <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
          <h1 className="text-lg font-semibold">Create Membership Plan</h1>
          <form onSubmit={onCreate} className="mt-3 grid gap-3 sm:grid-cols-3">
            <input
              required
              placeholder="Plan name (e.g. Monthly)"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              required
              type="number"
              min={1}
              max={3660}
              placeholder="Days"
              value={durationDays}
              onChange={(e) => setDurationDays(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              required
              placeholder="Price (INR, e.g. 1500)"
              value={priceRupees}
              onChange={(e) => setPriceRupees(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <button
              type="submit"
              className="sm:col-span-3 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
            >
              Add Plan
            </button>
          </form>
          {error && <p className="mt-2 text-sm text-red-700">{error}</p>}
          {status && <p className="mt-2 text-sm text-emerald-700">{status}</p>}
        </section>

        <section className="space-y-2">
          {plans.length === 0 ? (
            <p className="rounded-xl bg-white p-4 text-sm text-slate-500 ring-1 ring-slate-200">
              No membership plans yet.
            </p>
          ) : (
            plans.map((p) => (
              <div
                key={p.id}
                className="space-y-2 rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200"
              >
                <div className="flex items-center justify-between">
                  <div>
                    <p className="font-medium text-slate-900">
                      {p.name}{' '}
                      {!p.is_active && (
                        <span className="ml-1 rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-500">
                          Inactive
                        </span>
                      )}
                    </p>
                    <p className="text-xs text-slate-600">
                      {p.duration_days} days · {formatInr(p.price_paise)}
                    </p>
                  </div>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(editingId === p.id ? null : p.id);
                        setEditName(p.name);
                        setEditDays(String(p.duration_days));
                        setEditPrice((Number(p.price_paise) / 100).toString());
                      }}
                      className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleActive(p)}
                      className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      {p.is_active ? 'Deactivate' : 'Activate'}
                    </button>
                  </div>
                </div>
                {editingId === p.id && (
                  <div className="grid gap-2 pt-1 sm:grid-cols-4">
                    <input
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs"
                    />
                    <input
                      type="number"
                      min={1}
                      value={editDays}
                      onChange={(e) => setEditDays(e.target.value)}
                      className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs"
                    />
                    <input
                      value={editPrice}
                      onChange={(e) => setEditPrice(e.target.value)}
                      className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => onSaveEdit(p.id)}
                      className="rounded-lg bg-slate-900 px-3 py-1 text-xs font-medium text-white"
                    >
                      Save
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
