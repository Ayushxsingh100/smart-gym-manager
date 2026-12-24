'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AppShell } from '@/components/AppShell';
import {
  IcoChevLeft,
  IcoChevRight,
  IcoDownload,
} from '@/components/GymNitiIcons';
import { MemberPlate, PlanDisc } from '@/components/GymNitiPlates';
import { ToastBanner } from '@/components/Sheets';
import { formatInr } from '@/lib/money';
import {
  formatMonthLabel,
  formatShortDate,
  getMemberPlateVisual,
  getTodayIstIso,
  shiftYearMonth,
} from '@/lib/ui-format';

interface DashboardData {
  totalMembers: number;
  expiringMembers: number;
  expiredMembers: number;
  pendingFollowUps: number;
}

interface MonthlyReport {
  month: string;
  netCollectionsPaise: string;
  openingBalancesPaise: string;
  manualReversalsPaise: string;
  byPlan?: Array<{ planName: string; durationDays: number; totalPaise: string }>;
}

interface RenewalRow {
  id: string;
  member_id: string;
  member_name: string;
  plan_name: string;
  duration_days: number;
  start_date: string;
  end_date: string;
  effective_status: string;
  amount_paid_paise: string;
}

interface DailySummary {
  report_date: string;
  capture_mode: string;
  total_members: number;
  active_members: number;
  scheduled_members: number;
  expiring_members: number;
  expired_members: number;
  prev_day_collections_paise: string;
  outstanding_fees_paise: string;
  pending_follow_ups: number;
}

function humanCaptureMode(mode: string): string {
  switch (mode) {
    case 'scheduled_snapshot':
      return 'Daily snapshot';
    case 'delayed_catchup':
      return 'Later same day';
    default:
      return 'Rebuilt later';
  }
}

export default function ReportsPage() {
  const router = useRouter();
  const currentMonth = getTodayIstIso().slice(0, 7);
  const [month, setMonth] = useState(currentMonth);
  const [monthly, setMonthly] = useState<MonthlyReport | null>(null);
  const [renewals, setRenewals] = useState<RenewalRow[]>([]);
  const [summaries, setSummaries] = useState<DailySummary[]>([]);
  const [dash, setDash] = useState<DashboardData | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const [mYear, mNum] = month.split('-').map(Number);
  const lastDay = mYear && mNum ? new Date(Date.UTC(mYear, mNum, 0)).getUTCDate() : 28;
  const fromDate = `${month}-01`;
  const toDate = `${month}-${String(lastDay).padStart(2, '0')}`;

  function showToast(msg: string) {
    setToast(msg);
    window.setTimeout(() => setToast(null), 2600);
  }

  async function loadReports(targetMonth = month) {
    const [y, m] = targetMonth.split('-').map(Number);
    const lDay = y && m ? new Date(Date.UTC(y, m, 0)).getUTCDate() : 28;
    const fDate = `${targetMonth}-01`;
    const tDate = `${targetMonth}-${String(lDay).padStart(2, '0')}`;
    try {
      const [mRes, rRes, dRes, sRes] = await Promise.all([
        fetch(`/api/v1/reports/monthly-collections?month=${encodeURIComponent(targetMonth)}`),
        fetch(`/api/v1/reports/renewals?fromDate=${fDate}&toDate=${tDate}`),
        fetch('/api/v1/dashboard'),
        fetch('/api/v1/reports/daily'),
      ]);
      if (mRes.status === 401 || rRes.status === 401 || dRes.status === 401 || sRes.status === 401) {
        router.push('/login');
        return;
      }
      const mJson = await mRes.json();
      const rJson = await rRes.json();
      const dJson = await dRes.json();
      const sJson = await sRes.json();
      if (mRes.ok) setMonthly(mJson.report ?? null);
      if (rRes.ok) setRenewals(rJson.report?.renewals ?? []);
      if (dRes.ok) setDash(dJson.dashboard ?? null);
      if (sRes.ok) setSummaries(sJson.summaries ?? []);
    } catch {
      showToast('Could not load reports');
    }
  }

  useEffect(() => {
    loadReports(month);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [month]);

  const byPlan = monthly?.byPlan ?? [];

  return (
    <AppShell pageId="p-reports">
      <header className="head">
        <h1>Reports</h1>
        <div className="month">
          <button
            type="button"
            aria-label="Previous month"
            onClick={() => setMonth((m) => shiftYearMonth(m, -1))}
          >
            <IcoChevLeft />
          </button>
          <b id="moname">{formatMonthLabel(month)}</b>
          <button
            type="button"
            aria-label="Next month"
            disabled={month >= currentMonth}
            onClick={() => setMonth((m) => shiftYearMonth(m, 1))}
          >
            <IcoChevRight />
          </button>
        </div>
      </header>

      <section className="hero">
        <span className="sub">Received</span>
        <strong data-v="collected">
          {monthly ? formatInr(monthly.netCollectionsPaise) : '—'}
        </strong>
        {byPlan.length > 0 && (
          <div className="by">
            {byPlan.map((bp) => (
              <div key={bp.planName}>
                <PlanDisc days={bp.durationDays} mini size={54} />
                <span>
                  <b>{formatInr(bp.totalPaise)}</b>
                  <span className="sub">{bp.planName}</span>
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      <div className="h2row">
        <h2>Renewed</h2>
      </div>
      <div className="list">
        {renewals.length === 0 ? (
          <p className="empty">No renewals this month</p>
        ) : (
          renewals.map((r) => {
            const vis = getMemberPlateVisual({
              effectiveStatus: r.effective_status,
              startDate: r.start_date,
              endDate: r.end_date,
              durationDays: r.duration_days,
            });
            return (
              <Link key={r.id} className="row face" href={`/members/${r.member_id}`}>
                <MemberPlate
                  name={r.member_name}
                  pct={vis.pct}
                  ringColor={vis.ringColor}
                  trackColor={vis.trackColor}
                />
                <span className="grow">
                  <span className="name">{r.member_name}</span>
                  <br />
                  <span className="small sub">
                    {formatShortDate(r.start_date)} – {formatShortDate(r.end_date)}
                  </span>
                </span>
                <span>{formatInr(r.amount_paid_paise)}</span>
              </Link>
            );
          })
        )}
      </div>

      <div className="h2row">
        <h2>Download</h2>
      </div>
      <div className="list">
        <a className="row" href="/api/v1/reports/export?type=daily">
          <span className="grow">Every day</span>
          <span className="link">
            <IcoDownload />
          </span>
        </a>
        <a
          className="row"
          href={`/api/v1/reports/export?type=monthly-collections&month=${encodeURIComponent(month)}`}
        >
          <span className="grow">This month</span>
          <span className="link">
            <IcoDownload />
          </span>
        </a>
        <a
          className="row"
          href={`/api/v1/reports/export?type=renewals&month=${encodeURIComponent(month)}&fromDate=${fromDate}&toDate=${toDate}`}
        >
          <span className="grow">Renewals</span>
          <span className="link">
            <IcoDownload />
          </span>
        </a>
      </div>

      <details>
        <summary>
          Daily summaries
          <IcoChevRight />
        </summary>
        <div className="list">
          {summaries.length === 0 ? (
            <p className="empty">No daily summaries saved yet</p>
          ) : (
            summaries.slice(0, 30).map((s) => (
              <div key={s.report_date} className="row">
                <span className="grow">
                  <b>{formatShortDate(s.report_date)}</b>
                  <br />
                  <span className="small sub">
                    {humanCaptureMode(s.capture_mode)} · {s.active_members} active · {s.expiring_members} ending · {s.expired_members} ended
                    {s.scheduled_members > 0 ? ` · ${s.scheduled_members} scheduled` : ''}
                  </span>
                </span>
                <span className="sub small">
                  {formatInr(s.prev_day_collections_paise)}
                </span>
              </div>
            ))
          )}
        </div>
      </details>

      <details>
        <summary>
          More numbers
          <IcoChevRight />
        </summary>
        <div className="list">
          <div className="row">
            <span className="grow">Members</span>
            <span className="sub">{dash?.totalMembers ?? '—'}</span>
          </div>
          <div className="row">
            <span className="grow">Ending soon</span>
            <span className="sub">{dash?.expiringMembers ?? '—'}</span>
          </div>
          <div className="row">
            <span className="grow">Ended</span>
            <span className="sub">{dash?.expiredMembers ?? '—'}</span>
          </div>
          <div className="row">
            <span className="grow">Reminders</span>
            <span className="sub">{dash?.pendingFollowUps ?? '—'}</span>
          </div>
          <div className="row">
            <span className="grow">Payments undone</span>
            <span className="sub">{monthly ? formatInr(monthly.manualReversalsPaise) : '—'}</span>
          </div>
          <div className="row">
            <span className="grow">Old balance</span>
            <span className="sub">{monthly ? formatInr(monthly.openingBalancesPaise) : '—'}</span>
          </div>
        </div>
      </details>

      <ToastBanner message={toast} />
    </AppShell>
  );
}
