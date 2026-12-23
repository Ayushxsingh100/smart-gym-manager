'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { AppShell } from '@/components/AppShell';
import {
  IcoChevLeft,
  IcoChevRight,
  IcoClose,
  IcoEdit,
  IcoPhone,
} from '@/components/GymNitiIcons';
import { DaysDial, PlanDisc } from '@/components/GymNitiPlates';
import {
  CollectSheet,
  OkSheet,
  ToastBanner,
  type CollectTarget,
} from '@/components/Sheets';
import { formatInr } from '@/lib/money';
import {
  addDaysIso,
  daysDiffIso,
  formatLongDateYear,
  formatPhoneNice,
  formatShortDate,
  getTodayIstIso,
  humanOutcome,
  humanPaymentEntry,
  paiseToRupeeInput,
} from '@/lib/ui-format';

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
  const [notFound, setNotFound] = useState(false);

  // Feedback
  const [collectTarget, setCollectTarget] = useState<CollectTarget | null>(null);
  const [okState, setOkState] = useState<{ big: string; small?: string } | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Edit sheet
  const editRef = useRef<HTMLDialogElement>(null);
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editError, setEditError] = useState<string | null>(null);

  // Renewal state
  const [renewPlanId, setRenewPlanId] = useState('');
  const [renewPaid, setRenewPaid] = useState('');
  const [renewStartDate, setRenewStartDate] = useState(() => getTodayIstIso());
  const [deferredOn, setDeferredOn] = useState(false);
  const [deferredNote, setDeferredNote] = useState('');
  const [renewBusy, setRenewBusy] = useState(false);
  const [renewError, setRenewError] = useState<string | null>(null);

  // Reverse sheet
  const reverseRef = useRef<HTMLDialogElement>(null);
  const [reverseRow, setReverseRow] = useState<PaymentRow | null>(null);
  const [reverseReason, setReverseReason] = useState('Entered by mistake');
  const [reverseBusy, setReverseBusy] = useState(false);
  const [reverseError, setReverseError] = useState<string | null>(null);

  const opKeysRef = useRef<Record<string, string>>({});

  function getStableKey(scope: string, prefix: string): string {
    return opKeysRef.current[scope] ?? (opKeysRef.current[scope] = `${prefix}-${crypto.randomUUID()}`);
  }

  function showToast(msg: string) {
    setToast(msg);
    window.setTimeout(() => setToast(null), 2600);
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
        setNotFound(true);
        return;
      }
      const mData = await mRes.json();
      const pData = await pRes.json();
      if (!mRes.ok) {
        showToast(mData.error ?? 'Could not load member');
        return;
      }
      setNotFound(false);
      setMember(mData.member);
      setEditName(mData.member.full_name ?? '');
      setEditPhone(mData.member.phone_e164 ?? '');
      setEditNotes(mData.member.notes ?? '');
      setMemberships(mData.memberships ?? []);
      setPayments(mData.payments ?? []);
      setFollowUps(mData.followUps ?? []);

      const planList: PlanOption[] = pData.plans ?? [];
      setPlans(planList);
      if (!renewPlanId && planList[0]) {
        setRenewPlanId(planList[0].id);
        setRenewPaid(paiseToRupeeInput(planList[0].price_paise));
      }
    } catch {
      showToast('Network error loading member');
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

  const selectedPlan = plans.find((p) => p.id === renewPlanId) ?? plans[0] ?? null;
  const todayIst = getTodayIstIso();

  const reversedPaymentIds = new Set(
    payments
      .filter((p) => p.entry_type === 'reversal' && p.reverses_payment_id)
      .map((p) => p.reverses_payment_id!)
  );

  const outstandingPaise =
    currentMembership && currentMembership.amount_due_paise !== null && currentMembership.amount_paid_paise !== null
      ? BigInt(currentMembership.amount_due_paise) - BigInt(currentMembership.amount_paid_paise)
      : 0n;

  const isExpired = currentMembership?.effective_status === 'expired';
  const renewEffectiveStart = currentMembership
    ? isExpired
      ? renewStartDate
      : addDaysIso(currentMembership.end_date, 1)
    : todayIst;
  const renewEffectiveEnd = selectedPlan
    ? addDaysIso(renewEffectiveStart, selectedPlan.duration_days - 1)
    : renewEffectiveStart;

  const planPricePaise = selectedPlan ? BigInt(selectedPlan.price_paise) : 0n;
  const typedRenewRupees = Number(renewPaid || '0');
  const typedRenewPaise =
    Number.isFinite(typedRenewRupees) && typedRenewRupees >= 0
      ? BigInt(Math.round(typedRenewRupees * 100))
      : 0n;
  const isShort = selectedPlan ? typedRenewPaise < planPricePaise : false;
  const isOver = selectedPlan ? typedRenewPaise > planPricePaise : false;
  const balanceLaterPaise = isShort ? planPricePaise - typedRenewPaise : 0n;
  const renewDisabled =
    renewBusy ||
    !selectedPlan ||
    isOver ||
    (isShort && (!deferredOn || !deferredNote.trim()));

  function onSelectRenewPlan(p: PlanOption) {
    setRenewPlanId(p.id);
    setRenewPaid(paiseToRupeeInput(p.price_paise));
    setDeferredOn(false);
    setDeferredNote('');
    setRenewError(null);
  }

  async function onSaveEdit(e: FormEvent) {
    e.preventDefault();
    setEditError(null);
    const res = await fetch(`/api/v1/members/${memberId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: editName.trim(),
        phone: editPhone.trim(),
        notes: editNotes.trim() || null,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setEditError(data.error ?? 'Could not save changes');
      return;
    }
    editRef.current?.close();
    showToast('Saved');
    await loadAll();
  }

  async function onToggleArchive() {
    if (!member) return;
    const res = await fetch(`/api/v1/members/${memberId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isArchived: !member.is_archived }),
    });
    if (!res.ok) {
      showToast('Could not update member');
      return;
    }
    editRef.current?.close();
    showToast(member.is_archived ? 'Member restored' : 'Member removed from list');
    await loadAll();
  }

  async function onRenewSubmit(e: FormEvent) {
    e.preventDefault();
    if (!currentMembership || !selectedPlan || renewDisabled) return;
    setRenewBusy(true);
    setRenewError(null);
    const paidTrim = renewPaid.trim();
    const keyScope = `renew:${currentMembership.id}:${selectedPlan.id}:${paidTrim}:${isExpired ? renewStartDate : ''}:${deferredOn}:${deferredNote.trim()}`;
    try {
      const res = await fetch(`/api/v1/memberships/${currentMembership.id}/renew`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          planId: selectedPlan.id,
          renewalIdempotencyKey: getStableKey(keyScope, 'ui-renew'),
          approvedStartDate: isExpired ? renewStartDate : undefined,
          paymentRupees: paidTrim || undefined,
          deferredFeeApproved: isShort ? deferredOn : false,
          deferredFeeNote: isShort && deferredOn ? deferredNote.trim() : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setRenewError(data.error ?? 'Renewal failed');
        return;
      }
      delete opKeysRef.current[keyScope];
      setDeferredOn(false);
      setDeferredNote('');
      setOkState({ big: 'Renewed', small: member?.full_name });
      await loadAll();
    } catch {
      setRenewError('Network error');
    } finally {
      setRenewBusy(false);
    }
  }

  async function onConfirmUndo(e: FormEvent) {
    e.preventDefault();
    if (!reverseRow || reverseBusy) return;
    const reason = reverseReason.trim();
    if (!reason) {
      setReverseError('Write a short reason');
      return;
    }
    setReverseBusy(true);
    setReverseError(null);
    const keyScope = `rev:${reverseRow.id}:${reason}`;
    try {
      const res = await fetch(`/api/v1/payments/${reverseRow.id}/reverse`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reason,
          idempotencyKey: getStableKey(keyScope, 'ui-rev'),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setReverseError(data.error ?? 'Could not undo payment');
        return;
      }
      delete opKeysRef.current[keyScope];
      const amtLabel = formatInr(reverseRow.amount_paise);
      reverseRef.current?.close();
      setReverseRow(null);
      showToast(`${amtLabel} undone`);
      await loadAll();
    } catch {
      setReverseError('Network error');
    } finally {
      setReverseBusy(false);
    }
  }

  const dialDaysLeft = currentMembership
    ? Math.max(0, daysDiffIso(todayIst, currentMembership.end_date) + 1)
    : 0;
  const dialStatus: 'active' | 'ending' | 'expired' | 'scheduled' =
    currentMembership?.effective_status === 'expired'
      ? 'expired'
      : currentMembership?.effective_status === 'expiring'
        ? 'ending'
        : currentMembership?.effective_status === 'scheduled'
          ? 'scheduled'
          : 'active';

  return (
    <AppShell pageId="p-member-detail">
      <Link className="back" href="/members">
        <IcoChevLeft />
        Members
      </Link>

      {loading ? (
        <p className="sub">Loading...</p>
      ) : notFound || !member ? (
        <div className="card" style={{ padding: 24 }}>
          <p className="red">Member not found.</p>
        </div>
      ) : (
        <div>
          <div className="id">
            <div>
              <h1>{member.full_name}</h1>
              <span className="sub" data-phone>
                {formatPhoneNice(member.phone_e164)}
              </span>
            </div>
            <div className="actions">
              <a
                className="btn round"
                href={`tel:${member.phone_e164}`}
                aria-label="Call"
              >
                <IcoPhone />
              </a>
              <button
                type="button"
                className="btn round"
                aria-label="Edit"
                onClick={() => {
                  setEditError(null);
                  editRef.current?.showModal();
                }}
              >
                <IcoEdit />
              </button>
            </div>
          </div>

          {member.notes && (
            <p className="card" style={{ marginBottom: 20, padding: 16 }}>
              {member.notes}
            </p>
          )}

          <div className="two">
            <div>
              <h2>Plan</h2>
              {currentMembership ? (
                <section className="term">
                  <DaysDial
                    daysLeft={dialDaysLeft}
                    totalDays={currentMembership.duration_days_snapshot}
                    status={dialStatus}
                    wordLabel={
                      dialStatus === 'expired'
                        ? 'Ended'
                        : dialStatus === 'scheduled'
                          ? formatShortDate(currentMembership.start_date)
                          : undefined
                    }
                    subLabel={
                      dialStatus === 'expired'
                        ? `on ${formatShortDate(currentMembership.end_date)}`
                        : dialStatus === 'scheduled'
                          ? 'starts'
                          : dialDaysLeft === 1
                            ? 'day left'
                            : 'days left'
                    }
                  />
                  <div className="rows">
                    <div className="row">
                      <span className="grow">{currentMembership.plan_name_snapshot}</span>
                      <span className="sub">
                        {formatShortDate(currentMembership.start_date)} – {formatShortDate(currentMembership.end_date)}
                      </span>
                    </div>
                    <div className="row">
                      <span className="grow">
                        Fee {formatInr(currentMembership.amount_due_paise ?? '0')}
                      </span>
                      {outstandingPaise > 0n ? (
                        <span className="red">{formatInr(outstandingPaise)} pending</span>
                      ) : (
                        <span className="ok">Paid</span>
                      )}
                    </div>
                    {outstandingPaise > 0n && currentMembership.fee_id && (
                      <div style={{ paddingTop: 4 }}>
                        <button
                          type="button"
                          className="btn pay"
                          onClick={() =>
                            setCollectTarget({
                              feeId: currentMembership.fee_id!,
                              memberName: member.full_name,
                              pendingPaise: outstandingPaise,
                            })
                          }
                        >
                          Collect <span className="da">{formatInr(outstandingPaise)}</span>
                        </button>
                      </div>
                    )}
                    {scheduledMembership && scheduledMembership.id !== currentMembership.id && (
                      <div className="row">
                        <span className="grow">Next: {scheduledMembership.plan_name_snapshot}</span>
                        <span className="sub">
                          {formatShortDate(scheduledMembership.start_date)} – {formatShortDate(scheduledMembership.end_date)}
                        </span>
                      </div>
                    )}
                    {currentMembership.deferred_fee_approved && currentMembership.deferred_fee_note && (
                      <div className="row">
                        <span className="sub small">Note: {currentMembership.deferred_fee_note}</span>
                      </div>
                    )}
                  </div>
                </section>
              ) : (
                <div className="card" style={{ padding: 20 }}>
                  <p className="sub">No plan yet.</p>
                </div>
              )}
            </div>

            <div>
              {currentMembership && !scheduledMembership ? (
                <section className="renew">
                  <h2>Renew</h2>
                  <form onSubmit={onRenewSubmit}>
                    <div className="list">
                      {plans.map((p) => (
                        <label key={p.id} className="pick">
                          <input
                            type="radio"
                            name="rp"
                            checked={renewPlanId === p.id}
                            onChange={() => onSelectRenewPlan(p)}
                          />
                          <span className="row">
                            <PlanDisc days={p.duration_days} mini />
                            <span className="grow">{p.name}</span>
                            <span className="sub">{formatInr(p.price_paise)}</span>
                          </span>
                        </label>
                      ))}
                    </div>
                    <div className="form">
                      {isExpired ? (
                        <div className="field">
                          <label htmlFor="rstart">Starts</label>
                          <input
                            id="rstart"
                            type="date"
                            value={renewStartDate}
                            onChange={(e) => setRenewStartDate(e.target.value)}
                          />
                        </div>
                      ) : null}
                      <div className="row">
                        <span className="grow">Dates</span>
                        <span className="sub">
                          {formatShortDate(renewEffectiveStart)} – {formatShortDate(renewEffectiveEnd)}
                        </span>
                      </div>
                      <div className="field">
                        <label htmlFor="rr">Received ₹</label>
                        <input
                          id="rr"
                          inputMode="decimal"
                          value={renewPaid}
                          onChange={(e) => {
                            const val = e.target.value.replace(/[^0-9.]/g, '');
                            setRenewPaid(val);
                            setRenewError(null);
                          }}
                        />
                      </div>
                      {isShort && (
                        <>
                          <div className="field">
                            <label htmlFor="rl">{formatInr(balanceLaterPaise)} later</label>
                            <input
                              className="switch"
                              id="rl"
                              type="checkbox"
                              role="switch"
                              checked={deferredOn}
                              onChange={(e) => setDeferredOn(e.target.checked)}
                            />
                          </div>
                          {deferredOn && (
                            <div className="field">
                              <label htmlFor="rn">Note</label>
                              <input
                                id="rn"
                                placeholder="e.g. Will pay next week"
                                value={deferredNote}
                                onChange={(e) => setDeferredNote(e.target.value)}
                                style={{ textAlign: 'left' }}
                              />
                            </div>
                          )}
                        </>
                      )}
                    </div>
                    {isOver && (
                      <p className="errnote">
                        More than {formatInr(planPricePaise)} plan fee
                      </p>
                    )}
                    {renewError && (
                      <p className="errnote" role="alert">
                        {renewError}
                      </p>
                    )}
                    <button className="btn go big" type="submit" disabled={renewDisabled}>
                      {renewBusy ? 'Renewing...' : 'Renew'}
                    </button>
                  </form>
                </section>
              ) : scheduledMembership ? (
                <section>
                  <h2>Next plan</h2>
                  <div className="list">
                    <div className="row">
                      <PlanDisc days={scheduledMembership.duration_days_snapshot} mini />
                      <span className="grow">
                        <b>{scheduledMembership.plan_name_snapshot}</b>
                        <br />
                        <span className="small sub">
                          {formatShortDate(scheduledMembership.start_date)} – {formatShortDate(scheduledMembership.end_date)}
                        </span>
                      </span>
                      <span className="sub">
                        {formatInr(scheduledMembership.amount_paid_paise ?? '0')}
                      </span>
                    </div>
                  </div>
                </section>
              ) : null}
            </div>
          </div>

          <div className="h2row">
            <h2>Payments</h2>
          </div>
          <div className="list" data-led>
            {payments.length === 0 ? (
              <p className="empty">No payments yet</p>
            ) : (
              payments.map((p) => {
                const isReversal = p.entry_type === 'reversal';
                const canUndo = !isReversal && !reversedPaymentIds.has(p.id);
                return (
                  <div key={p.id} className="row">
                    <span className="grow">
                      <b className={isReversal ? 'red' : undefined}>
                        {isReversal ? `−${formatInr(BigInt(p.amount_paise) < 0n ? -BigInt(p.amount_paise) : p.amount_paise)}` : formatInr(p.amount_paise)}
                      </b>
                      <br />
                      <span className="small sub">
                        {formatShortDate(p.payment_date)}
                        {p.entry_type !== 'manual_payment' ? `, ${humanPaymentEntry(p.entry_type).toLowerCase()}` : ''}
                        {p.reversal_reason ? ` · ${p.reversal_reason}` : ''}
                      </span>
                    </span>
                    {canUndo && (
                      <button
                        type="button"
                        className="link"
                        onClick={() => {
                          setReverseRow(p);
                          setReverseReason('Entered by mistake');
                          setReverseError(null);
                          reverseRef.current?.showModal();
                        }}
                      >
                        Undo
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>

          <details>
            <summary>
              Old plans
              <IcoChevRight />
            </summary>
            <div className="list">
              {memberships.map((m) => (
                <div key={m.id} className="row">
                  <span className="grow">
                    {m.plan_name_snapshot}
                    <br />
                    <span className="small sub">
                      {formatLongDateYear(m.start_date)} to {formatLongDateYear(m.end_date)}
                    </span>
                  </span>
                </div>
              ))}
            </div>
          </details>

          {followUps.length > 0 && (
            <details>
              <summary>
                Reminders
                <IcoChevRight />
              </summary>
              <div className="list">
                {followUps.map((f) => (
                  <div key={f.id} className="row">
                    <span className="grow">
                      {formatShortDate(f.scheduled_for_date)}
                      <br />
                      <span className="small sub">
                        {f.outcome
                          ? humanOutcome(f.outcome)
                          : f.cancelled_reason
                            ? 'Renewed'
                            : f.status === 'whatsapp_opened'
                              ? 'WhatsApp opened'
                              : 'Waiting'}
                      </span>
                    </span>
                  </div>
                ))}
              </div>
            </details>
          )}
        </div>
      )}

      {/* Edit member sheet */}
      <dialog
        ref={editRef}
        id="edit"
        aria-labelledby="edit-t"
        onClick={(e) => {
          if (e.target === editRef.current) editRef.current.close();
        }}
      >
        <form onSubmit={onSaveEdit}>
          <div className="shead">
            <div>
              <h2 id="edit-t">Edit member</h2>
            </div>
            <button type="button" onClick={() => editRef.current?.close()} aria-label="Close">
              <IcoClose />
            </button>
          </div>
          <div className="form">
            <div className="field">
              <label htmlFor="e1">Name</label>
              <input
                id="e1"
                required
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="e2">Phone</label>
              <input
                id="e2"
                type="tel"
                required
                value={editPhone}
                onChange={(e) => setEditPhone(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="e3">Notes</label>
              <textarea
                id="e3"
                rows={3}
                placeholder="Notes"
                value={editNotes}
                onChange={(e) => setEditNotes(e.target.value)}
              />
            </div>
          </div>
          {editError && <p className="errnote">{editError}</p>}
          <button className="btn go big" type="submit">
            Save changes
          </button>
          {member && (
            <button
              type="button"
              className="btn big"
              style={{ marginTop: 10, color: 'var(--red)' }}
              onClick={onToggleArchive}
            >
              {member.is_archived ? 'Restore member' : 'Remove from active list'}
            </button>
          )}
        </form>
      </dialog>

      {/* Undo payment sheet (creates audited reversal entry; never deletes original) */}
      <dialog
        ref={reverseRef}
        id="reverse"
        aria-labelledby="reverse-t"
        onClick={(e) => {
          if (e.target === reverseRef.current) reverseRef.current.close();
        }}
      >
        <form onSubmit={onConfirmUndo}>
          <div className="shead">
            <div>
              <h2 id="reverse-t">
                Undo {reverseRow ? formatInr(reverseRow.amount_paise) : ''}?
              </h2>
              <p className="sub">Adds an undone entry. Original stays saved.</p>
            </div>
            <button type="button" onClick={() => reverseRef.current?.close()} aria-label="Close">
              <IcoClose />
            </button>
          </div>
          <div className="form">
            <div className="field">
              <label htmlFor="rev-r">Reason</label>
              <input
                id="rev-r"
                required
                value={reverseReason}
                onChange={(e) => setReverseReason(e.target.value)}
              />
            </div>
          </div>
          {reverseError && <p className="errnote">{reverseError}</p>}
          <button
            className="btn big"
            type="submit"
            disabled={reverseBusy}
            style={{ background: 'var(--red)', color: '#fff' }}
          >
            {reverseBusy ? 'Undoing...' : 'Undo'}
          </button>
        </form>
      </dialog>

      <CollectSheet
        target={collectTarget}
        onClose={() => setCollectTarget(null)}
        onCollected={async (amt, name) => {
          setOkState({ big: amt, small: `Received from ${name}` });
          await loadAll();
        }}
      />

      <OkSheet state={okState} onClose={() => setOkState(null)} />
      <ToastBanner message={toast} />
    </AppShell>
  );
}
