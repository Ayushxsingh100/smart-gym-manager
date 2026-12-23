'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { AppNav } from '@/components/AppNav';
import { formatInr } from '@/lib/money';

interface MemberDetail {
  id: string;
  member_code: string | null;
  full_name: string;
  phone_e164: string;
  notes: string | null;
  is_archived: boolean;
}

interface MembershipRow {
  id: string;
  plan_id: string;
  plan_name_snapshot: string;
  duration_days_snapshot: number;
  start_date: string;
  end_date: string;
  effective_status: string;
  renewal_type: string;
  deferred_fee_approved: boolean;
  deferred_fee_note: string | null;
  has_successor: boolean;
  fee_id: string | null;
  amount_due_paise: string | null;
  amount_paid_paise: string | null;
  fee_status: string | null;
}

interface PaymentRow {
  id: string;
  fee_obligation_id: string;
  entry_type: 'manual_payment' | 'opening_balance' | 'reversal';
  amount_paise: string;
  reverses_payment_id: string | null;
  reversal_reason: string | null;
  payment_date: string;
  payment_method_note: string | null;
}

interface FollowUpRow {
  id: string;
  milestone: string;
  channel: string;
  scheduled_for_date: string;
  status: string;
  outcome: string | null;
  cancelled_reason: string | null;
}

interface PlanOption {
  id: string;
  name: string;
  duration_days: number;
  price_paise: string;
}

const STATUS_BADGE: Record<string, string> = {
  active: 'bg-emerald-100 text-emerald-800',
  expiring: 'bg-amber-100 text-amber-800',
  scheduled: 'bg-blue-100 text-blue-800',
  expired: 'bg-red-100 text-red-800',
  completed: 'bg-slate-100 text-slate-600',
};

export default function MemberDetailPage() {
  const params = useParams<{ memberId: string }>();
  const router = useRouter();
  const memberId = params.memberId;

  const [member, setMember] = useState<MemberDetail | null>(null);
  const [memberships, setMemberships] = useState<MembershipRow[]>([]);
  const [payments, setPayments] = useState<PaymentRow[]>([]);
  const [followUps, setFollowUps] = useState<FollowUpRow[]>([]);
  const [plans, setPlans] = useState<PlanOption[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  // Edit member form
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editNotes, setEditNotes] = useState('');

  // Record payment form
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState('cash');

  // Renewal form
  const [renewPlanId, setRenewPlanId] = useState('');
  const [renewPaid, setRenewPaid] = useState('');
  const [renewStartDate, setRenewStartDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [deferredApproved, setDeferredApproved] = useState(false);
  const [deferredNote, setDeferredNote] = useState('');

  // Reversal form
  const [reversingId, setReversingId] = useState<string | null>(null);
  const [reversalReason, setReversalReason] = useState('');
  const [busyAction, setBusyAction] = useState(false);
  const opKeysRef = useRef<Record<string, string>>({});

  function getStableKey(scope: string, prefix: string): string {
    return opKeysRef.current[scope] ?? (opKeysRef.current[scope] = `${prefix}-${crypto.randomUUID()}`);
  }

  async function loadAll() {
    setLoading(true);
    try {
      const [mRes, pRes] = await Promise.all([
        fetch(`/api/v1/members/${memberId}`),
        fetch('/api/v1/plans'),
      ]);
      if (mRes.status === 401 || pRes.status === 401) {
        router.push('/login');
        return;
      }
      if (mRes.status === 404) {
        setError('Member not found.');
        setLoading(false);
        return;
      }
      const mData = await mRes.json();
      const pData = await pRes.json();
      if (!mRes.ok) {
        setError(mData.error ?? 'Failed to load member');
        return;
      }
      setMember(mData.member);
      setEditName(mData.member.full_name ?? '');
      setEditPhone(mData.member.phone_e164 ?? '');
      setEditNotes(mData.member.notes ?? '');
      setMemberships(mData.memberships ?? []);
      setPayments(mData.payments ?? []);
      setFollowUps(mData.followUps ?? []);
      const planList = pData.plans ?? [];
      setPlans(planList);
      if (!renewPlanId && planList[0]) {
        setRenewPlanId(planList[0].id);
      }
    } catch {
      setError('Network error loading member profile.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [memberId]);

  const scheduledMembership = memberships.find((m) => m.effective_status === 'scheduled') ?? null;
  const currentMembership =
    memberships.find((m) => m.effective_status === 'active' || m.effective_status === 'expiring') ??
    memberships.find((m) => !m.has_successor && m.effective_status !== 'scheduled') ??
    memberships[0] ??
    null;
  const reversedPaymentIds = new Set(
    payments.filter((p) => p.entry_type === 'reversal' && p.reverses_payment_id).map((p) => p.reverses_payment_id!)
  );

  const outstandingPaise =
    currentMembership && currentMembership.amount_due_paise !== null && currentMembership.amount_paid_paise !== null
      ? BigInt(currentMembership.amount_due_paise) - BigInt(currentMembership.amount_paid_paise)
      : 0n;

  async function onUpdateMember(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setStatus(null);
    const res = await fetch(`/api/v1/members/${memberId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: editName,
        phone: editPhone,
        notes: editNotes.trim() || null,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error ?? 'Failed to update member');
      return;
    }
    setStatus('Member profile updated.');
    await loadAll();
  }

  async function onRecordPayment(e: FormEvent) {
    e.preventDefault();
    if (!currentMembership?.fee_id || busyAction) return;
    setError(null);
    setStatus(null);
    setBusyAction(true);
    const keyScope = `pay:${currentMembership.fee_id}:${payAmount.trim()}`;
    try {
      const res = await fetch(`/api/v1/fees/${currentMembership.fee_id}/payments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amountRupees: payAmount,
          paymentDate: new Date().toISOString().slice(0, 10),
          paymentMethodNote: payMethod,
          idempotencyKey: getStableKey(keyScope, 'ui-pay'),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? 'Payment failed');
        return;
      }
      delete opKeysRef.current[keyScope];
      setPayAmount('');
      setStatus(`Payment recorded. Fee status: ${data.feeStatus}.`);
      await loadAll();
    } finally {
      setBusyAction(false);
    }
  }

  async function onRenew(e: FormEvent) {
    e.preventDefault();
    if (!currentMembership || busyAction) return;
    if (!window.confirm('Confirm membership renewal for this member?')) return;
    setError(null);
    setStatus(null);
    setBusyAction(true);
    const keyScope = `renew:${currentMembership.id}:${renewPlanId}:${renewPaid.trim()}:${currentMembership.effective_status === 'expired' ? renewStartDate : ''}:${deferredApproved}:${deferredNote.trim()}`;
    try {
      const res = await fetch(`/api/v1/memberships/${currentMembership.id}/renew`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          planId: renewPlanId,
          renewalIdempotencyKey: getStableKey(keyScope, 'ui-renew'),
          approvedStartDate: currentMembership.effective_status === 'expired' ? renewStartDate : undefined,
          paymentRupees: renewPaid.trim() || undefined,
          deferredFeeApproved: deferredApproved,
          deferredFeeNote: deferredApproved ? deferredNote.trim() : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? 'Renewal failed');
        return;
      }
      delete opKeysRef.current[keyScope];
      setRenewPaid('');
      setDeferredApproved(false);
      setDeferredNote('');
      setStatus(
        `Renewed (${data.renewalType}): ${data.startDate} → ${data.endDate} (status: ${data.status}). Cancelled ${data.cancelledFollowUps ?? 0} obsolete reminder(s).`
      );
      await loadAll();
    } finally {
      setBusyAction(false);
    }
  }

  async function onConfirmReversal(paymentId: string) {
    if (busyAction) return;
    if (!reversalReason.trim()) {
      setError('Please enter a reason for reversing this payment.');
      return;
    }
    if (!window.confirm('Reverse this payment permanently in the audit ledger?')) return;
    setError(null);
    setStatus(null);
    setBusyAction(true);
    const keyScope = `rev:${paymentId}:${reversalReason.trim()}`;
    try {
      const res = await fetch(`/api/v1/payments/${paymentId}/reverse`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reason: reversalReason.trim(),
          idempotencyKey: getStableKey(keyScope, 'ui-rev'),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? 'Reversal failed');
        return;
      }
      delete opKeysRef.current[keyScope];
      setReversingId(null);
      setReversalReason('');
      setStatus('Payment reversed with audited reversal entry.');
      await loadAll();
    } finally {
      setBusyAction(false);
    }
  }

  return (
    <div>
      <AppNav />
      <div className="space-y-4">
        <Link href="/members" className="inline-block text-xs font-medium text-slate-600 hover:underline">
          ← Back to Members
        </Link>

        {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        {status && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-700">{status}</p>}

        {loading ? (
          <p className="rounded-xl bg-white p-4 text-sm text-slate-500 ring-1 ring-slate-200">
            Loading member profile...
          </p>
        ) : member ? (
          <>
            {/* Member Profile & Edit */}
            <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
              <h1 className="text-xl font-semibold text-slate-900">{member.full_name}</h1>
              <p className="text-xs text-slate-600">{member.phone_e164}</p>
              <form onSubmit={onUpdateMember} className="mt-4 grid gap-3 sm:grid-cols-2">
                <input
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  placeholder="Full name"
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <input
                  required
                  value={editPhone}
                  onChange={(e) => setEditPhone(e.target.value)}
                  placeholder="Phone"
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <textarea
                  rows={2}
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  placeholder="Notes (optional)"
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm sm:col-span-2"
                />
                <button
                  type="submit"
                  className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 sm:col-span-2"
                >
                  Update Member Profile
                </button>
              </form>
            </section>

            {/* Current Membership & Fee Balance */}
            {currentMembership && (
              <section className="space-y-3 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
                <div className="flex items-start justify-between">
                  <div>
                    <h2 className="text-base font-semibold">Current Membership</h2>
                    <p className="text-sm text-slate-700">
                      {currentMembership.plan_name_snapshot} ({currentMembership.duration_days_snapshot} days)
                    </p>
                    <p className="text-xs text-slate-600">
                      {currentMembership.start_date} → {currentMembership.end_date} (inclusive)
                    </p>
                  </div>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs font-medium capitalize ${
                      STATUS_BADGE[currentMembership.effective_status] ?? 'bg-slate-100 text-slate-700'
                    }`}
                  >
                    {currentMembership.effective_status}
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2 rounded-xl bg-slate-50 p-3 text-xs">
                  <div>
                    <p className="text-slate-500">Fee Due</p>
                    <p className="font-semibold">{formatInr(currentMembership.amount_due_paise ?? '0')}</p>
                  </div>
                  <div>
                    <p className="text-slate-500">Fee Paid</p>
                    <p className="font-semibold text-emerald-700">
                      {formatInr(currentMembership.amount_paid_paise ?? '0')}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-500">Outstanding</p>
                    <p className="font-semibold text-red-700">{formatInr(outstandingPaise)}</p>
                  </div>
                </div>

                {currentMembership.deferred_fee_approved && (
                  <p className="rounded-lg bg-amber-50 p-2 text-xs text-amber-800">
                    Deferred-fee exception approved: {currentMembership.deferred_fee_note}
                  </p>
                )}

                {outstandingPaise > 0n && (
                  <form onSubmit={onRecordPayment} className="flex flex-wrap gap-2">
                    <input
                      required
                      placeholder="Amount INR"
                      value={payAmount}
                      onChange={(e) => setPayAmount(e.target.value)}
                      className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-xs"
                    />
                    <select
                      value={payMethod}
                      onChange={(e) => setPayMethod(e.target.value)}
                      className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
                    >
                      <option value="cash">Cash</option>
                      <option value="upi_external">UPI (manual)</option>
                      <option value="bank_transfer">Bank transfer</option>
                    </select>
                    <button
                      type="submit"
                      className="rounded-lg bg-slate-900 px-3 py-2 text-xs font-medium text-white hover:bg-slate-800"
                    >
                      Record Payment
                    </button>
                  </form>
                )}
              </section>
            )}

            {/* Upcoming Scheduled Membership (early renewal preserved cleanly alongside current) */}
            {scheduledMembership && scheduledMembership.id !== currentMembership?.id && (
              <section className="space-y-2 rounded-2xl bg-blue-50/60 p-5 shadow-sm ring-1 ring-blue-200">
                <div className="flex items-start justify-between">
                  <div>
                    <h2 className="text-base font-semibold text-blue-950">Upcoming Scheduled Membership</h2>
                    <p className="text-sm text-blue-900">
                      {scheduledMembership.plan_name_snapshot} ({scheduledMembership.duration_days_snapshot} days)
                    </p>
                    <p className="text-xs text-blue-800">
                      Starts {scheduledMembership.start_date} → Ends {scheduledMembership.end_date} (inclusive)
                    </p>
                  </div>
                  <span className="rounded-full bg-blue-100 px-2.5 py-0.5 text-xs font-medium text-blue-800">
                    Scheduled
                  </span>
                </div>
                <p className="text-xs text-blue-900">
                  Fee Paid: {formatInr(scheduledMembership.amount_paid_paise ?? '0')} /{' '}
                  {formatInr(scheduledMembership.amount_due_paise ?? '0')} ({scheduledMembership.fee_status})
                </p>
              </section>
            )}

            {/* Renew Membership (Early -> Scheduled or Expired) */}
            {currentMembership && !scheduledMembership && (
              <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
                <h2 className="text-base font-semibold">
                  {currentMembership.effective_status === 'expired'
                    ? 'Renew Expired Membership'
                    : 'Early Renewal (Creates Scheduled Future Period)'}
                </h2>
                <p className="mt-1 text-xs text-slate-600">
                  {currentMembership.effective_status === 'expired'
                    ? 'Select an approved start date after the previous end date.'
                    : `Existing membership stays valid through ${currentMembership.end_date}. Next period starts the following day.`}
                </p>
                <form onSubmit={onRenew} className="mt-3 space-y-3">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <select
                      required
                      value={renewPlanId}
                      onChange={(e) => setRenewPlanId(e.target.value)}
                      className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    >
                      {plans.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({p.duration_days}d · {formatInr(p.price_paise)})
                        </option>
                      ))}
                    </select>
                    <input
                      placeholder="Payment received INR (blank = ₹0)"
                      value={renewPaid}
                      onChange={(e) => setRenewPaid(e.target.value)}
                      className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                    {currentMembership.effective_status === 'expired' && (
                      <div className="sm:col-span-2">
                        <label className="mb-1 block text-xs text-slate-600">Approved start date</label>
                        <input
                          type="date"
                          required
                          value={renewStartDate}
                          onChange={(e) => setRenewStartDate(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                        />
                      </div>
                    )}
                  </div>

                  <label className="flex items-start gap-2 text-xs text-slate-700">
                    <input
                      type="checkbox"
                      checked={deferredApproved}
                      onChange={(e) => setDeferredApproved(e.target.checked)}
                      className="mt-0.5"
                    />
                    <span>
                      Approve deferred-fee exception (FR-15 / Q-03) if full fee is not yet paid
                    </span>
                  </label>

                  {deferredApproved && (
                    <input
                      required
                      placeholder="Mandatory audit note (e.g., promised balance by 5th)"
                      value={deferredNote}
                      onChange={(e) => setDeferredNote(e.target.value)}
                      className="w-full rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs"
                    />
                  )}

                  <button
                    type="submit"
                    className="w-full rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
                  >
                    Confirm Renewal
                  </button>
                </form>
              </section>
            )}

            {/* Membership History */}
            <section className="space-y-2 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
              <h2 className="text-base font-semibold">Membership History</h2>
              {memberships.map((m) => (
                <div key={m.id} className="flex items-center justify-between border-t border-slate-100 pt-2 text-xs">
                  <div>
                    <p className="font-medium text-slate-900">
                      {m.plan_name_snapshot} ({m.renewal_type.replace('_', ' ')})
                    </p>
                    <p className="text-slate-600">
                      {m.start_date} → {m.end_date}
                    </p>
                  </div>
                  <span
                    className={`rounded-full px-2 py-0.5 font-medium capitalize ${
                      STATUS_BADGE[m.effective_status] ?? 'bg-slate-100 text-slate-700'
                    }`}
                  >
                    {m.effective_status}
                  </span>
                </div>
              ))}
            </section>

            {/* Payment History & Audited Reversal */}
            <section className="space-y-2 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
              <h2 className="text-base font-semibold">Payment Ledger (Append-Only)</h2>
              {payments.length === 0 ? (
                <p className="text-xs text-slate-500">No payments recorded yet.</p>
              ) : (
                payments.map((p) => {
                  const canReverse = p.entry_type !== 'reversal' && !reversedPaymentIds.has(p.id);
                  return (
                    <div key={p.id} className="space-y-2 border-t border-slate-100 pt-2 text-xs">
                      <div className="flex items-center justify-between">
                        <div>
                          <p className="font-medium text-slate-900">
                            {p.entry_type.replace('_', ' ')} · {p.payment_date}
                          </p>
                          {p.payment_method_note && (
                            <p className="text-slate-500">Note: {p.payment_method_note}</p>
                          )}
                          {p.reversal_reason && (
                            <p className="text-red-700">Reason: {p.reversal_reason}</p>
                          )}
                        </div>
                        <div className="text-right">
                          <p
                            className={`font-semibold ${
                              p.entry_type === 'reversal' ? 'text-red-700' : 'text-emerald-700'
                            }`}
                          >
                            {formatInr(p.amount_paise)}
                          </p>
                          {canReverse && (
                            <button
                              type="button"
                              onClick={() => setReversingId(reversingId === p.id ? null : p.id)}
                              className="mt-1 text-[11px] font-medium text-red-700 hover:underline"
                            >
                              Reverse
                            </button>
                          )}
                        </div>
                      </div>
                      {reversingId === p.id && (
                        <div className="flex gap-2">
                          <input
                            placeholder="Reason for audited reversal"
                            value={reversalReason}
                            onChange={(e) => setReversalReason(e.target.value)}
                            className="flex-1 rounded-lg border border-red-300 px-2.5 py-1.5 text-xs"
                          />
                          <button
                            type="button"
                            onClick={() => onConfirmReversal(p.id)}
                            className="rounded-lg bg-red-700 px-3 py-1.5 text-xs font-medium text-white"
                          >
                            Confirm Reversal
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </section>

            {/* Follow-up History */}
            <section className="space-y-2 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
              <h2 className="text-base font-semibold">Follow-up History</h2>
              {followUps.length === 0 ? (
                <p className="text-xs text-slate-500">No follow-up tasks for this member yet.</p>
              ) : (
                followUps.map((f) => (
                  <div key={f.id} className="flex items-center justify-between border-t border-slate-100 pt-2 text-xs">
                    <div>
                      <p className="font-medium text-slate-900">
                        {f.milestone} · {f.channel.replace('_', ' ')} ({f.scheduled_for_date})
                      </p>
                      {f.outcome && <p className="text-slate-600">Outcome: {f.outcome}</p>}
                      {f.cancelled_reason && <p className="text-slate-500">Cancelled: {f.cancelled_reason}</p>}
                    </div>
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-700">
                      {f.status.replace('_', ' ')}
                    </span>
                  </div>
                ))
              )}
            </section>
          </>
        ) : null}
      </div>
    </div>
  );
}
