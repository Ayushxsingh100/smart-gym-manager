'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { IcoCheck, IcoClose } from '@/components/GymNitiIcons';
import { formatInr } from '@/lib/money';
import { getTodayIstIso, paiseToRupeeInput } from '@/lib/ui-format';

export function ToastBanner({ message }: { message: string | null }) {
  return (
    <div className={`toast${message ? ' on' : ''}`} role="status" aria-live="polite">
      {message ?? ''}
    </div>
  );
}

export function OkSheet({
  state,
  onClose,
}: {
  state: { big: string; small?: string } | null;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dlg = ref.current;
    if (!dlg) return;
    if (state) {
      if (!dlg.open) dlg.showModal();
      const t = window.setTimeout(() => {
        if (dlg.open) dlg.close();
        onClose();
      }, 1500);
      return () => window.clearTimeout(t);
    } else if (dlg.open) {
      dlg.close();
    }
  }, [state, onClose]);

  return (
    <dialog
      ref={ref}
      id="ok"
      aria-live="assertive"
      onClick={() => {
        ref.current?.close();
        onClose();
      }}
    >
      <div>
        <span className="ring">
          <IcoCheck />
        </span>
        <b>{state?.big ?? ''}</b>
        <span className="sub">{state?.small ?? ''}</span>
      </div>
    </dialog>
  );
}

export interface CollectTarget {
  feeId: string;
  memberName: string;
  pendingPaise: bigint;
}

export function CollectSheet({
  target,
  onClose,
  onCollected,
}: {
  target: CollectTarget | null;
  onClose: () => void;
  onCollected: (amountLabel: string, memberName: string) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const keysRef = useRef<Record<string, string>>({});
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const dlg = ref.current;
    if (!dlg) return;
    if (target) {
      setAmount(paiseToRupeeInput(target.pendingPaise));
      setError(null);
      if (!dlg.open) dlg.showModal();
    } else if (dlg.open) {
      dlg.close();
    }
  }, [target]);

  const maxRupees = target ? Number(target.pendingPaise) / 100 : 0;
  const typed = Number(amount);
  const valid = Number.isFinite(typed) && typed > 0 && typed <= maxRupees;
  const halfPaise = target ? target.pendingPaise / 2n : 0n;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!target || !valid || busy) return;
    setBusy(true);
    setError(null);
    const trimmed = amount.trim();
    const keyScope = `${target.feeId}:${trimmed}`;
    const idempotencyKey =
      keysRef.current[keyScope] ?? (keysRef.current[keyScope] = `ui-pay-${crypto.randomUUID()}`);

    try {
      const res = await fetch(`/api/v1/fees/${target.feeId}/payments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amountRupees: trimmed,
          paymentDate: getTodayIstIso(),
          paymentMethodNote: 'manual_owner_confirmed',
          idempotencyKey,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? 'Could not record payment');
        return;
      }
      delete keysRef.current[keyScope];
      const paise = BigInt(Math.round(typed * 100));
      ref.current?.close();
      onClose();
      onCollected(formatInr(paise), target.memberName);
    } catch {
      setError('Network error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={ref}
      id="pay"
      aria-labelledby="pay-t"
      onCancel={onClose}
      onClick={(e) => {
        if (e.target === ref.current) {
          ref.current.close();
          onClose();
        }
      }}
    >
      <form onSubmit={onSubmit} noValidate>
        <div className="shead">
          <div>
            <h2 id="pay-t">{target?.memberName ?? 'Collect fee'}</h2>
            <p className="sub">
              {target ? `${formatInr(target.pendingPaise)} pending` : 'Left to pay'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              ref.current?.close();
              onClose();
            }}
            aria-label="Close"
          >
            <IcoClose />
          </button>
        </div>
        <label className="cash" style={{ paddingTop: 4 }}>
          <span className="vh">Amount in rupees</span>
          ₹
          <input
            name="amount"
            type="text"
            inputMode="decimal"
            autoComplete="off"
            value={amount}
            onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ''))}
          />
        </label>
        {target && (
          <div className="chips">
            <button
              type="button"
              className="btn white"
              onClick={() => setAmount(paiseToRupeeInput(target.pendingPaise))}
            >
              {formatInr(target.pendingPaise)}
            </button>
            {halfPaise > 0n && (
              <button
                type="button"
                className="btn white"
                onClick={() => setAmount(paiseToRupeeInput(halfPaise))}
              >
                {formatInr(halfPaise)}
              </button>
            )}
          </div>
        )}
        {error && <p className="errnote" role="alert" style={{ textAlign: 'center' }}>{error}</p>}
        <button className="btn go big" type="submit" disabled={!valid || busy}>
          {busy
            ? 'Saving...'
            : typed > maxRupees
              ? `Only ${formatInr(target?.pendingPaise ?? 0n)} pending`
              : valid
                ? `Received ${formatInr(BigInt(Math.round(typed * 100)))}`
                : 'Type amount'}
        </button>
      </form>
    </dialog>
  );
}

export interface SimplePlanOption {
  id: string;
  name: string;
  duration_days: number;
  price_paise: string;
}

export function AddMemberSheet({
  open,
  plans,
  onClose,
  onAdded,
}: {
  open: boolean;
  plans: SimplePlanOption[];
  onClose: () => void;
  onAdded: (memberName: string, endDate: string) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [planId, setPlanId] = useState('');
  const [startDate, setStartDate] = useState(() => getTodayIstIso());
  const [paidNow, setPaidNow] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!planId && plans[0]) {
      setPlanId(plans[0].id);
    }
  }, [plans, planId]);

  useEffect(() => {
    const dlg = ref.current;
    if (!dlg) return;
    if (open) {
      setError(null);
      if (!planId && plans[0]) setPlanId(plans[0].id);
      if (!dlg.open) dlg.showModal();
    } else if (dlg.open) {
      dlg.close();
    }
  }, [open, plans, planId]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/v1/members', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: name.trim(),
          phone: phone.trim(),
          planId,
          startDate,
          initialPaymentRupees: paidNow.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? 'Could not add member');
        return;
      }
      const addedName = name.trim();
      setName('');
      setPhone('');
      setPaidNow('');
      setStartDate(getTodayIstIso());
      ref.current?.close();
      onClose();
      onAdded(addedName, String(data.endDate));
    } catch {
      setError('Network error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={ref}
      id="add"
      aria-labelledby="add-t"
      onCancel={onClose}
      onClick={(e) => {
        if (e.target === ref.current) {
          ref.current.close();
          onClose();
        }
      }}
    >
      <form onSubmit={onSubmit}>
        <div className="shead">
          <div>
            <h2 id="add-t">New member</h2>
          </div>
          <button
            type="button"
            onClick={() => {
              ref.current?.close();
              onClose();
            }}
            aria-label="Close"
          >
            <IcoClose />
          </button>
        </div>
        <div className="form">
          <div className="field">
            <label htmlFor="a1">Name</label>
            <input
              id="a1"
              name="name"
              required
              placeholder="Full name"
              autoComplete="off"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="a2">Phone</label>
            <input
              id="a2"
              name="phone"
              type="tel"
              required
              placeholder="10-digit mobile"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
          </div>
        </div>
        <div className="form" style={{ marginTop: 16 }}>
          <div className="field">
            <label htmlFor="a3">Plan</label>
            <select
              id="a3"
              name="plan"
              required
              value={planId}
              onChange={(e) => setPlanId(e.target.value)}
            >
              {plans.length === 0 && <option value="">Create a plan first</option>}
              {plans.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}, {p.duration_days} days, {formatInr(p.price_paise)}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="a4">Starts</label>
            <input
              id="a4"
              name="start"
              type="date"
              required
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="a5">Paid now</label>
            <input
              id="a5"
              name="paid"
              inputMode="decimal"
              placeholder="₹0"
              value={paidNow}
              onChange={(e) => setPaidNow(e.target.value.replace(/[^0-9.]/g, ''))}
            />
          </div>
        </div>
        {error && <p className="errnote" role="alert">{error}</p>}
        <button className="btn go big" type="submit" disabled={busy || plans.length === 0}>
          {busy ? 'Adding...' : 'Add member'}
        </button>
      </form>
    </dialog>
  );
}
