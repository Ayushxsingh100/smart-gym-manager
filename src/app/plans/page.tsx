'use client';

import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { AppShell } from '@/components/AppShell';
import { IcoClose, IcoPlus } from '@/components/GymNitiIcons';
import { PlanDisc } from '@/components/GymNitiPlates';
import { OkSheet, ToastBanner } from '@/components/Sheets';
import { formatInr } from '@/lib/money';
import { paiseToRupeeInput, planDiscSize } from '@/lib/ui-format';

interface Plan {
  id: string;
  name: string;
  duration_days: number;
  price_paise: string;
  is_active: boolean;
  member_count?: number;
}

export default function PlansPage() {
  const router = useRouter();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [editing, setEditing] = useState<Plan | null>(null);
  const [name, setName] = useState('');
  const [days, setDays] = useState('30');
  const [price, setPrice] = useState('1500');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [okState, setOkState] = useState<{ big: string; small?: string } | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  function showToast(msg: string) {
    setToast(msg);
    window.setTimeout(() => setToast(null), 2600);
  }

  async function loadPlans() {
    try {
      const res = await fetch('/api/v1/plans?includeInactive=true');
      if (res.status === 401) {
        router.push('/login');
        return;
      }
      const data = await res.json();
      if (res.ok) setPlans(data.plans ?? []);
      else showToast(data.error ?? 'Could not load plans');
    } catch {
      showToast('Network error');
    }
  }

  useEffect(() => {
    loadPlans();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function openNew() {
    setEditing(null);
    setName('');
    setDays('30');
    setPrice('1500');
    setError(null);
    dialogRef.current?.showModal();
  }

  function openEdit(p: Plan) {
    setEditing(p);
    setName(p.name);
    setDays(String(p.duration_days));
    setPrice(paiseToRupeeInput(p.price_paise));
    setError(null);
    dialogRef.current?.showModal();
  }

  async function onSave(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const payload = {
        name: name.trim(),
        durationDays: Number.parseInt(days, 10),
        priceRupees: price.trim(),
      };
      const res = await fetch(editing ? `/api/v1/plans/${editing.id}` : '/api/v1/plans', {
        method: editing ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? 'Could not save plan');
        return;
      }
      dialogRef.current?.close();
      setOkState({ big: name.trim(), small: 'Saved' });
      await loadPlans();
    } catch {
      setError('Network error');
    } finally {
      setBusy(false);
    }
  }

  async function onToggle(p: Plan) {
    const res = await fetch(`/api/v1/plans/${p.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isActive: !p.is_active }),
    });
    if (res.ok) {
      await loadPlans();
      showToast(p.is_active ? `${p.name} turned off` : `${p.name} turned on`);
    }
  }

  const previewDays = Math.max(1, Number.parseInt(days || '30', 10) || 30);

  return (
    <AppShell pageId="p-plans">
      <header className="head">
        <h1>Plans</h1>
      </header>

      <div className="rack">
        {plans.map((p) => {
          const count = p.member_count ?? 0;
          return (
            <article key={p.id} className={`peg${p.is_active ? '' : ' off'}`}>
              <div className="hang">
                <PlanDisc days={p.duration_days} size={planDiscSize(p.duration_days)} />
              </div>
              <h2>{p.name}</h2>
              <div className="price">{formatInr(p.price_paise)}</div>
              <span className="sub">
                {count} {count === 1 ? 'member' : 'members'}
              </span>
              <div className="bot">
                <button
                  type="button"
                  className="btn pill"
                  onClick={() => openEdit(p)}
                >
                  Edit
                </button>
                <input
                  className="switch"
                  type="checkbox"
                  role="switch"
                  checked={p.is_active}
                  onChange={() => onToggle(p)}
                  aria-label={`${p.name} plan on or off`}
                />
              </div>
            </article>
          );
        })}

        <article className="peg new">
          <div className="hang">
            <button
              type="button"
              className="disc ghost"
              style={{ '--m': '160px', '--d': 'var(--m)' } as CSSProperties}
              aria-label="New plan"
              onClick={openNew}
            >
              <IcoPlus />
            </button>
          </div>
          <h2>New plan</h2>
        </article>
      </div>

      <dialog
        ref={dialogRef}
        id="plan"
        aria-labelledby="plan-t"
        onClick={(e) => {
          if (e.target === dialogRef.current) dialogRef.current.close();
        }}
      >
        <form onSubmit={onSave}>
          <div className="shead">
            <div>
              <h2 id="plan-t">{editing ? 'Edit plan' : 'New plan'}</h2>
            </div>
            <button type="button" onClick={() => dialogRef.current?.close()} aria-label="Close">
              <IcoClose />
            </button>
          </div>
          <div style={{ display: 'grid', placeItems: 'center', padding: '0 0 20px', '--hole': 'var(--bg)' } as CSSProperties}>
            <PlanDisc days={previewDays} size={140} hole="var(--bg)" />
          </div>
          <div className="form">
            <div className="field">
              <label htmlFor="p1">Name</label>
              <input
                id="p1"
                required
                placeholder="Half-yearly"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="p2">Days</label>
              <input
                id="p2"
                type="number"
                min={1}
                max={3660}
                required
                value={days}
                onChange={(e) => setDays(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="p3">Price in ₹</label>
              <input
                id="p3"
                type="number"
                min={0}
                step="0.01"
                required
                value={price}
                onChange={(e) => setPrice(e.target.value)}
              />
            </div>
          </div>
          {error && <p className="errnote">{error}</p>}
          <button className="btn go big" type="submit" disabled={busy}>
            {busy ? 'Saving...' : 'Save'}
          </button>
        </form>
      </dialog>

      <OkSheet state={okState} onClose={() => setOkState(null)} />
      <ToastBanner message={toast} />
    </AppShell>
  );
}
