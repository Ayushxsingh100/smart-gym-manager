'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AppShell } from '@/components/AppShell';
import { MemberPlate, MoneyWheel } from '@/components/GymNitiPlates';
import {
  CollectSheet,
  OkSheet,
  ToastBanner,
  type CollectTarget,
} from '@/components/Sheets';
import { formatInr } from '@/lib/money';
import { daysDiffIso, getMemberPlateVisual, getTodayIstIso } from '@/lib/ui-format';

interface FeeRow {
  id: string;
  membership_id: string;
  member_id: string;
  member_name: string;
  phone_e164: string;
  plan_name: string;
  start_date: string;
  end_date: string;
  due_date: string;
  amount_due_paise: string;
  amount_paid_paise: string;
  outstanding_paise: string;
  status: string;
}

export default function FeesPage() {
  const router = useRouter();
  const [fees, setFees] = useState<FeeRow[]>([]);
  const [filter, setFilter] = useState<'all' | 'unpaid' | 'paid'>('all');
  const [collectTarget, setCollectTarget] = useState<CollectTarget | null>(null);
  const [okState, setOkState] = useState<{ big: string; small?: string } | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  function showToast(msg: string) {
    setToast(msg);
    window.setTimeout(() => setToast(null), 2600);
  }

  async function load() {
    try {
      const res = await fetch('/api/v1/fees');
      if (res.status === 401) {
        router.push('/login');
        return;
      }
      const data = await res.json();
      if (res.ok) setFees(data.fees ?? []);
      else showToast(data.error ?? 'Could not load fees');
    } catch {
      showToast('Network error');
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const totalPaidPaise = fees.reduce((acc, f) => acc + BigInt(f.amount_paid_paise), 0n);
  const totalPendingPaise = fees.reduce((acc, f) => acc + BigInt(f.outstanding_paise), 0n);

  const openFees = fees.filter((f) => BigInt(f.outstanding_paise) > 0n);
  const paidFees = fees.filter((f) => BigInt(f.outstanding_paise) === 0n);

  return (
    <AppShell pageId="p-fees">
      <header className="head">
        <h1>Fees</h1>
        <div className="seg" role="radiogroup" aria-label="Filter fees">
          <label>
            <input
              type="radio"
              name="fstate"
              value="all"
              checked={filter === 'all'}
              onChange={() => setFilter('all')}
            />
            <span>All</span>
          </label>
          <label>
            <input
              type="radio"
              name="fstate"
              value="unpaid"
              checked={filter === 'unpaid'}
              onChange={() => setFilter('unpaid')}
            />
            <span>Pending</span>
          </label>
          <label>
            <input
              type="radio"
              name="fstate"
              value="paid"
              checked={filter === 'paid'}
              onChange={() => setFilter('paid')}
            />
            <span>Paid</span>
          </label>
        </div>
      </header>

      <section className="card money">
        <MoneyWheel
          receivedPaise={totalPaidPaise}
          pendingPaise={totalPendingPaise}
          label={`${formatInr(totalPaidPaise)} received, ${formatInr(totalPendingPaise)} pending`}
        />
        <div>
          <span className="sub">Received</span>
          <strong data-v="collected">{formatInr(totalPaidPaise)}</strong>
        </div>
        <div className="due">
          <span className="sub">Pending</span>
          <strong data-v="due">{formatInr(totalPendingPaise)}</strong>
        </div>
      </section>

      {filter !== 'paid' && (
        <section id="sec-open">
          <div className="h2row">
            <h2>Pending</h2>
          </div>
          <div className="list people fees owed" id="tocollect">
            {openFees.length === 0 ? (
              <p className="empty" id="nodues">
                All paid
              </p>
            ) : (
              openFees.map((f) => {
                const paid = BigInt(f.amount_paid_paise);
                const owed = BigInt(f.outstanding_paise);
                const todayIst = getTodayIstIso();
                const remaining = daysDiffIso(todayIst, f.end_date) + 1;
                const derivedStatus = remaining <= 0 ? 'expired' : remaining <= 7 ? 'expiring' : 'active';
                const vis = getMemberPlateVisual({
                  effectiveStatus: derivedStatus,
                  startDate: f.start_date,
                  endDate: f.end_date,
                  businessDate: todayIst,
                });
                return (
                  <div key={f.id} className="row face has open" data-state="unpaid">
                    <MemberPlate
                      name={f.member_name}
                      pct={vis.pct}
                      ringColor={vis.ringColor}
                      trackColor={vis.trackColor}
                    />
                    <Link className="grow name" href={`/members/${f.member_id}`}>
                      {f.member_name}
                    </Link>
                    <span className="col sub days part">
                      {paid > 0n ? `${formatInr(paid)} paid` : f.plan_name}
                    </span>
                    <span className="col owe">
                      <span className="red">{formatInr(owed)} pending</span>
                    </span>
                    <span className="next act">
                      <button
                        type="button"
                        className="btn pay"
                        onClick={() =>
                          setCollectTarget({
                            feeId: f.id,
                            memberName: f.member_name,
                            pendingPaise: owed,
                          })
                        }
                      >
                        Collect <span className="da">{formatInr(owed)}</span>
                      </button>
                    </span>
                  </div>
                );
              })
            )}
          </div>
        </section>
      )}

      {filter !== 'unpaid' && (
        <section id="sec-paid">
          <div className="h2row">
            <h2>Paid</h2>
          </div>
          <div className="list people fees" id="settled">
            {paidFees.length === 0 ? (
              <p className="empty">No paid fees yet</p>
            ) : (
              paidFees.map((f) => {
                const vis = getMemberPlateVisual({
                  effectiveStatus: 'active',
                  startDate: f.start_date,
                  endDate: f.end_date,
                });
                return (
                  <div key={f.id} className="row face has" data-state="paid">
                    <MemberPlate
                      name={f.member_name}
                      pct={vis.pct}
                      ringColor={vis.ringColor}
                      trackColor={vis.trackColor}
                    />
                    <Link className="grow name" href={`/members/${f.member_id}`}>
                      {f.member_name}
                    </Link>
                    <span className="col sub days part">{f.plan_name}</span>
                    <span className="col got">{formatInr(f.amount_due_paise)}</span>
                    <span className="next act" />
                  </div>
                );
              })
            )}
          </div>
        </section>
      )}

      <CollectSheet
        target={collectTarget}
        onClose={() => setCollectTarget(null)}
        onCollected={async (amt, name) => {
          setOkState({ big: amt, small: `Received from ${name}` });
          await load();
        }}
      />

      <OkSheet state={okState} onClose={() => setOkState(null)} />
      <ToastBanner message={toast} />
    </AppShell>
  );
}
