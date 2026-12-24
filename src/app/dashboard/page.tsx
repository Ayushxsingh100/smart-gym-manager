'use client';

import Link from 'next/link';
import { useEffect, useState, type CSSProperties, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { AppShell } from '@/components/AppShell';
import {
  IcoCalendar,
  IcoCheck,
  IcoChevRight,
  IcoClock,
  IcoMembers,
  IcoPlus,
  IcoX,
} from '@/components/GymNitiIcons';
import { MemberPlate, MoneyWheel } from '@/components/GymNitiPlates';
import {
  AddMemberSheet,
  CollectSheet,
  OkSheet,
  ToastBanner,
  type CollectTarget,
  type SimplePlanOption,
} from '@/components/Sheets';
import { formatInr } from '@/lib/money';
import {
  formatLongDay,
  formatShortDate,
  getMemberPlateVisual,
  sortMembersGymNiti,
} from '@/lib/ui-format';

interface DashboardData {
  gymName: string;
  businessDate: string;
  filter: { fromDate: string; toDate: string };
  totalMembers: number;
  activeMembers: number;
  pureActiveMembers?: number;
  scheduledMembers: number;
  expiringMembers: number;
  expiredMembers: number;
  netCollectionsPaise: string;
  openingBalancesPaise: string;
  manualReversalsPaise: string;
  outstandingFeesPaise: string;
  pendingFollowUps: number;
}

interface MemberRow {
  id: string;
  full_name: string;
  phone_e164: string;
  plan_name: string | null;
  duration_days: number | null;
  start_date: string | null;
  end_date: string | null;
  effective_status: string | null;
  has_successor: boolean;
  fee_id: string | null;
  amount_due_paise: string | null;
  amount_paid_paise: string | null;
  fee_status: string | null;
}

export default function DashboardPage() {
  const router = useRouter();
  const [data, setData] = useState<DashboardData | null>(null);
  const [members, setMembers] = useState<MemberRow[]>([]);
  const [plans, setPlans] = useState<SimplePlanOption[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [popOpen, setPopOpen] = useState(false);
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [addOpen, setAddOpen] = useState(false);
  const [collectTarget, setCollectTarget] = useState<CollectTarget | null>(null);
  const [okState, setOkState] = useState<{ big: string; small?: string } | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  function showToast(msg: string) {
    setToast(msg);
    window.setTimeout(() => setToast(null), 2600);
  }

  async function loadAll(from?: string, to?: string) {
    const qs = new URLSearchParams();
    if (from) qs.set('fromDate', from);
    if (to) qs.set('toDate', to);
    try {
      const [dRes, mRes, pRes] = await Promise.all([
        fetch(`/api/v1/dashboard?${qs.toString()}`),
        fetch('/api/v1/members'),
        fetch('/api/v1/plans'),
      ]);
      if (dRes.status === 401 || mRes.status === 401 || pRes.status === 401) {
        router.push('/login');
        return;
      }
      const dJson = await dRes.json();
      const mJson = await mRes.json();
      const pJson = await pRes.json();
      if (!dRes.ok) {
        setError(dJson.error ?? 'Could not load dashboard');
        return;
      }
      setError(null);
      setData(dJson.dashboard);
      if (!from) setFromDate(dJson.dashboard.filter.fromDate);
      if (!to) setToDate(dJson.dashboard.filter.toDate);
      if (mRes.ok) setMembers(mJson.members ?? []);
      if (pRes.ok) setPlans(pJson.plans ?? []);
    } catch {
      setError('Could not load home screen. Check your connection.');
    }
  }

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function onApplyRange(e: FormEvent) {
    e.preventDefault();
    setPopOpen(false);
    loadAll(fromDate, toDate);
  }

  const receivedPaise = BigInt(data?.netCollectionsPaise ?? '0');
  const pendingPaise = BigInt(data?.outstandingFeesPaise ?? '0');
  // GymNiti rule: Active does not include Ending soon so Active + Ending soon + Ended (+ Scheduled) = All members
  const pureActive = data ? (data.pureActiveMembers ?? Math.max(0, data.activeMembers - data.expiringMembers)) : 0;

  const todayRows = sortMembersGymNiti(
    members.filter((m) => {
      const pending =
        m.amount_due_paise !== null && m.amount_paid_paise !== null
          ? BigInt(m.amount_due_paise) - BigInt(m.amount_paid_paise)
          : 0n;
      return m.effective_status === 'expired' || m.effective_status === 'expiring' || pending > 0n;
    }),
    data?.businessDate
  ).slice(0, 8);

  return (
    <AppShell
      pageId="p-dashboard"
      gymNameOverride={data?.gymName}
      pendingCountOverride={data?.pendingFollowUps}
    >
      <header className="head">
        <h1>
          <span className="day">{data?.businessDate ? formatLongDay(data.businessDate) : 'Today'}</span>
          <span data-gym>{data?.gymName ?? 'GymNiti'}</span>
        </h1>
        <div className="pop">
          <button
            type="button"
            className="btn round"
            aria-label="Choose dates"
            onClick={() => setPopOpen((v) => !v)}
          >
            <IcoCalendar />
          </button>
          <div hidden={!popOpen}>
            <form onSubmit={onApplyRange} style={{ display: 'grid', gap: 14 }}>
              <b style={{ fontWeight: 500 }}>
                {fromDate && toDate ? `${formatShortDate(fromDate)} to ${formatShortDate(toDate)}` : 'Choose dates'}
              </b>
              <div className="form stack pair">
                <div className="field">
                  <label htmlFor="rf">From</label>
                  <input
                    id="rf"
                    name="from"
                    type="date"
                    value={fromDate}
                    onChange={(e) => setFromDate(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="rt">To</label>
                  <input
                    id="rt"
                    name="to"
                    type="date"
                    value={toDate}
                    onChange={(e) => setToDate(e.target.value)}
                  />
                </div>
              </div>
              <button className="btn go" type="submit">
                Show
              </button>
            </form>
          </div>
        </div>
        <button
          type="button"
          className="btn go add"
          aria-label="Add member"
          onClick={() => setAddOpen(true)}
        >
          <IcoPlus />
          <span className="t">Add member</span>
        </button>
      </header>

      {error && (
        <div className="card" style={{ padding: 18, marginBottom: 16 }}>
          <p className="red">{error}</p>
        </div>
      )}

      <section className="card money">
        <MoneyWheel
          receivedPaise={receivedPaise}
          pendingPaise={pendingPaise}
          label={`${formatInr(receivedPaise)} received, ${formatInr(pendingPaise)} pending`}
        />
        <div>
          <span className="sub">Received</span>
          <strong data-v="collected">{data ? formatInr(receivedPaise) : '—'}</strong>
        </div>
        <div className="due">
          <span className="sub">Pending</span>
          <strong data-v="due">{data ? formatInr(pendingPaise) : '—'}</strong>
        </div>
      </section>

      <div className="tiles">
        <Link className="tile" href="/members?f=all">
          <i style={{ '--c': '#0071E3' } as CSSProperties}>
            <IcoMembers />
          </i>
          <strong data-count="all">{data?.totalMembers ?? '—'}</strong>
          <span>Total Members</span>
        </Link>
        <Link className="tile" href="/members?f=active">
          <i style={{ '--c': '#34C759' } as CSSProperties}>
            <IcoCheck />
          </i>
          <strong data-count="active">{data ? pureActive : '—'}</strong>
          <span>Active</span>
        </Link>
        <Link className="tile" href="/members?f=ending">
          <i style={{ '--c': '#FF9500' } as CSSProperties}>
            <IcoClock />
          </i>
          <strong data-count="ending">{data?.expiringMembers ?? '—'}</strong>
          <span>Ending soon</span>
        </Link>
        <Link className="tile" href="/members?f=expired">
          <i style={{ '--c': '#FF3B30' } as CSSProperties}>
            <IcoX />
          </i>
          <strong data-count="expired">{data?.expiredMembers ?? '—'}</strong>
          <span>Ended</span>
        </Link>
      </div>

      <div className="h2row" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <h2>Today</h2>
        {data && data.scheduledMembers > 0 && (
          <Link className="link small" href="/members?f=scheduled">
            {data.scheduledMembers} scheduled
          </Link>
        )}
      </div>
      <div className="list people">
        {todayRows.length === 0 ? (
          <p className="empty">All clear today</p>
        ) : (
          todayRows.map((m) => {
            const vis = getMemberPlateVisual({
              effectiveStatus: m.effective_status,
              startDate: m.start_date,
              endDate: m.end_date,
              durationDays: m.duration_days,
              businessDate: data?.businessDate,
            });
            const owedPaise =
              m.amount_due_paise !== null && m.amount_paid_paise !== null
                ? BigInt(m.amount_due_paise) - BigInt(m.amount_paid_paise)
                : 0n;

            if (owedPaise > 0n && m.fee_id) {
              return (
                <div key={m.id} className="row face has">
                  <MemberPlate
                    name={m.full_name}
                    pct={vis.pct}
                    ringColor={vis.ringColor}
                    trackColor={vis.trackColor}
                  />
                  <Link className="grow name" href={`/members/${m.id}`}>
                    {m.full_name}
                  </Link>
                  <span className={`col days ${vis.textClass}`}>
                    {vis.isWord ? (
                      <b className="word">{vis.labelShort}</b>
                    ) : (
                      <>
                        <b>{vis.daysLeft}</b> {vis.daysLeft === 1 ? 'day left' : 'days left'}
                      </>
                    )}
                  </span>
                  <span className="col fee">
                    <span className="red">{formatInr(owedPaise)} pending</span>
                  </span>
                  <span className="next">
                    <button
                      type="button"
                      className="btn pay"
                      onClick={() =>
                        setCollectTarget({
                          feeId: m.fee_id!,
                          memberName: m.full_name,
                          pendingPaise: owedPaise,
                        })
                      }
                    >
                      Collect <span className="da">{formatInr(owedPaise)}</span>
                    </button>
                  </span>
                </div>
              );
            }

            return (
              <Link key={m.id} className="row face" href={`/members/${m.id}`}>
                <MemberPlate
                  name={m.full_name}
                  pct={vis.pct}
                  ringColor={vis.ringColor}
                  trackColor={vis.trackColor}
                />
                <span className="grow name">{m.full_name}</span>
                <span className={`col days ${vis.textClass}`}>
                  {vis.isWord ? (
                    <b className="word">{vis.labelShort}</b>
                  ) : (
                    <>
                      <b>{vis.daysLeft}</b> {vis.daysLeft === 1 ? 'day left' : 'days left'}
                    </>
                  )}
                </span>
                <span className="col fee sub">
                  {m.has_successor ? 'Renewed' : <span className="ok">Paid</span>}
                </span>
                <span className="next">
                  <IcoChevRight />
                </span>
              </Link>
            );
          })
        )}
      </div>

      <AddMemberSheet
        open={addOpen}
        plans={plans}
        onClose={() => setAddOpen(false)}
        onAdded={async (memberName) => {
          setOkState({ big: memberName, small: 'Added' });
          await loadAll(fromDate, toDate);
        }}
      />

      <CollectSheet
        target={collectTarget}
        onClose={() => setCollectTarget(null)}
        onCollected={async (amt, name) => {
          setOkState({ big: amt, small: `Received from ${name}` });
          await loadAll(fromDate, toDate);
        }}
      />

      <OkSheet state={okState} onClose={() => setOkState(null)} />
      <ToastBanner message={toast} />
    </AppShell>
  );
}
