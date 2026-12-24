'use client';

import Link from 'next/link';
import { Suspense, useEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { AppShell } from '@/components/AppShell';
import { IcoClose, IcoMoreDots, IcoPlus, IcoSearch } from '@/components/GymNitiIcons';
import { MemberPlate } from '@/components/GymNitiPlates';
import {
  AddMemberSheet,
  CollectSheet,
  OkSheet,
  ToastBanner,
  type CollectTarget,
  type SimplePlanOption,
} from '@/components/Sheets';
import { formatInr } from '@/lib/money';
import { formatShortDate, getMemberPlateVisual } from '@/lib/ui-format';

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

interface MemberCounts {
  all: number;
  active: number;
  expiring: number;
  expired: number;
  scheduled: number;
}

interface Pagination {
  page: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
}

interface CsvPreviewRow {
  rowNumber: number;
  fullName: string;
  phoneRaw: string;
  planName: string;
  startDate: string;
  status: 'valid' | 'error';
  errors: string[];
}

interface CsvPreview {
  totalRows: number;
  validRows: number;
  errorRows: number;
  totalOpeningBalancePaise: string;
  rows: CsvPreviewRow[];
}

type StatusFilter = 'all' | 'active' | 'ending' | 'scheduled' | 'expired';

function MembersContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialFilter = searchParams.get('f');
  const [members, setMembers] = useState<MemberRow[]>([]);
  const [counts, setCounts] = useState<MemberCounts>({
    all: 0,
    active: 0,
    expiring: 0,
    expired: 0,
    scheduled: 0,
  });
  const [pagination, setPagination] = useState<Pagination>({
    page: 1,
    pageSize: 60,
    totalCount: 0,
    totalPages: 1,
  });
  const [plans, setPlans] = useState<SimplePlanOption[]>([]);
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>(
    initialFilter === 'active' ||
      initialFilter === 'ending' ||
      initialFilter === 'scheduled' ||
      initialFilter === 'expired'
      ? initialFilter
      : 'all'
  );
  const [popOpen, setPopOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [collectTarget, setCollectTarget] = useState<CollectTarget | null>(null);
  const [okState, setOkState] = useState<{ big: string; small?: string } | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // CSV Import sheet
  const importRef = useRef<HTMLDialogElement>(null);
  const [csvText, setCsvText] = useState('');
  const [csvPreview, setCsvPreview] = useState<CsvPreview | null>(null);
  const [csvError, setCsvError] = useState<string | null>(null);
  const [csvBusy, setCsvBusy] = useState(false);

  function showToast(msg: string) {
    setToast(msg);
    window.setTimeout(() => setToast(null), 2600);
  }

  useEffect(() => {
    const t = window.setTimeout(() => {
      setDebouncedQuery(query.trim());
      setPage(1);
    }, 220);
    return () => window.clearTimeout(t);
  }, [query]);

  async function loadAll(opts?: { q?: string; st?: StatusFilter; p?: number }) {
    const q = opts?.q ?? debouncedQuery;
    const st = opts?.st ?? statusFilter;
    const p = opts?.p ?? page;
    const qs = new URLSearchParams();
    if (q) qs.set('search', q);
    if (st && st !== 'all') qs.set('status', st === 'ending' ? 'expiring' : st);
    qs.set('page', String(p));
    qs.set('pageSize', '60');

    try {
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
      if (mRes.ok) {
        setMembers(mJson.members ?? []);
        if (mJson.counts) setCounts(mJson.counts);
        if (mJson.pagination) setPagination(mJson.pagination);
      }
      if (pRes.ok) setPlans(pJson.plans ?? []);
    } catch {
      showToast('Could not load members');
    }
  }

  useEffect(() => {
    loadAll({ q: debouncedQuery, st: statusFilter, p: page });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedQuery, statusFilter, page]);

  async function onCheckCsv() {
    setCsvError(null);
    setCsvPreview(null);
    if (!csvText.trim()) {
      setCsvError('Type at least one member row.');
      return;
    }
    const res = await fetch('/api/v1/members/import/preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ csvText }),
    });
    const data = await res.json();
    if (!res.ok) {
      setCsvError(data.error ?? 'Could not check list');
      return;
    }
    setCsvPreview(data.preview);
  }

  async function onCommitCsv(e: FormEvent) {
    e.preventDefault();
    if (!csvPreview || csvPreview.errorRows > 0 || csvPreview.validRows === 0 || csvBusy) return;
    setCsvBusy(true);
    setCsvError(null);
    try {
      const res = await fetch('/api/v1/members/import/commit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ csvText, ownerConfirmed: true }),
      });
      const data = await res.json();
      if (!res.ok) {
        setCsvError(data.error ?? 'Import failed');
        return;
      }
      importRef.current?.close();
      setCsvText('');
      setCsvPreview(null);
      setOkState({
        big: String(data.importedCount),
        small: data.importedCount === 1 ? 'member added' : 'members added',
      });
      await loadAll({ p: 1 });
    } finally {
      setCsvBusy(false);
    }
  }

  function pickStatus(next: StatusFilter) {
    setStatusFilter(next);
    setPage(1);
  }

  return (
    <AppShell pageId="p-members">
      <header className="head">
        <h1>Members</h1>
        <div className="pop">
          <button
            type="button"
            className="btn round"
            aria-label="More options"
            onClick={() => setPopOpen((v) => !v)}
          >
            <IcoMoreDots />
          </button>
          <div hidden={!popOpen} style={{ width: 220, padding: 4 }}>
            <button
              type="button"
              className="row"
              onClick={() => {
                setPopOpen(false);
                setCsvError(null);
                setCsvPreview(null);
                importRef.current?.showModal();
              }}
            >
              Add from list
            </button>
            <a className="row" href="/api/v1/members/export" onClick={() => setPopOpen(false)}>
              Download list
            </a>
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

      <div className="tools">
        <label className="search">
          <IcoSearch />
          <span className="vh">Search</span>
          <input
            id="msearch"
            type="search"
            placeholder="Search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <div className="seg" role="radiogroup" aria-label="Filter members">
          <label>
            <input
              type="radio"
              name="mstatus"
              value="all"
              checked={statusFilter === 'all'}
              onChange={() => pickStatus('all')}
            />
            <span>
              All
              <b className="n" style={{ fontWeight: 500 }}>{counts.all}</b>
            </span>
          </label>
          <label>
            <input
              type="radio"
              name="mstatus"
              value="active"
              checked={statusFilter === 'active'}
              onChange={() => pickStatus('active')}
            />
            <span>
              <i className="dot" style={{ '--c': '#34C759' } as CSSProperties} />
              Active
              <b className="n" style={{ fontWeight: 500 }}>{counts.active}</b>
            </span>
          </label>
          <label>
            <input
              type="radio"
              name="mstatus"
              value="ending"
              checked={statusFilter === 'ending'}
              onChange={() => pickStatus('ending')}
            />
            <span>
              <i className="dot" style={{ '--c': '#FF9500' } as CSSProperties} />
              Ending soon
              <b className="n" style={{ fontWeight: 500 }}>{counts.expiring}</b>
            </span>
          </label>
          <label>
            <input
              type="radio"
              name="mstatus"
              value="scheduled"
              checked={statusFilter === 'scheduled'}
              onChange={() => pickStatus('scheduled')}
            />
            <span>
              <i className="dot" style={{ '--c': '#0071E3' } as CSSProperties} />
              Scheduled
              <b className="n" style={{ fontWeight: 500 }}>{counts.scheduled}</b>
            </span>
          </label>
          <label>
            <input
              type="radio"
              name="mstatus"
              value="expired"
              checked={statusFilter === 'expired'}
              onChange={() => pickStatus('expired')}
            />
            <span>
              <i className="dot" style={{ '--c': '#FF3B30' } as CSSProperties} />
              Ended
              <b className="n" style={{ fontWeight: 500 }}>{counts.expired}</b>
            </span>
          </label>
        </div>
      </div>

      <div className="grid" id="memberlist">
        {members.length === 0 ? (
          <p className="empty" style={{ gridColumn: '1/-1', textAlign: 'center' }}>
            No one found
          </p>
        ) : (
          members.map((m) => {
            const vis = getMemberPlateVisual({
              effectiveStatus: m.effective_status,
              startDate: m.start_date,
              endDate: m.end_date,
              durationDays: m.duration_days,
            });
            const owedPaise =
              m.amount_due_paise !== null && m.amount_paid_paise !== null
                ? BigInt(m.amount_due_paise) - BigInt(m.amount_paid_paise)
                : 0n;

            return (
              <article key={m.id} className="mcard" data-state={vis.uiState}>
                <MemberPlate
                  name={m.full_name}
                  pct={vis.pct}
                  ringColor={vis.ringColor}
                  trackColor={vis.trackColor}
                  xl
                />
                <Link className="name" href={`/members/${m.id}`}>
                  {m.full_name}
                </Link>
                <span className="sub small plan">{m.plan_name ?? 'No plan'}</span>
                <span className={`col days ${vis.textClass}`}>
                  {vis.isWord ? (
                    <b className="word">{vis.labelShort}</b>
                  ) : (
                    <>
                      <b>{vis.daysLeft}</b> {vis.daysLeft === 1 ? 'day left' : 'days left'}
                    </>
                  )}
                </span>
                <div className="foot">
                  {owedPaise > 0n && m.fee_id ? (
                    <>
                      <span className="fee">
                        <span className="red">{formatInr(owedPaise)} pending</span>
                      </span>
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
                    </>
                  ) : (
                    <span className="fee">
                      <span className="ok">Paid</span>
                    </span>
                  )}
                </div>
              </article>
            );
          })
        )}
      </div>

      {pagination.totalPages > 1 && (
        <div className="pager">
          <button
            type="button"
            className="btn pill"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            Previous
          </button>
          <span className="sub">
            Page {pagination.page} of {pagination.totalPages} ({pagination.totalCount})
          </span>
          <button
            type="button"
            className="btn pill"
            disabled={page >= pagination.totalPages}
            onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
          >
            Next
          </button>
        </div>
      )}

      {/* Add from list (CSV dry-run preview & commit) */}
      <dialog
        ref={importRef}
        id="import"
        aria-labelledby="import-t"
        onClick={(e) => {
          if (e.target === importRef.current) importRef.current.close();
        }}
      >
        <form onSubmit={onCommitCsv}>
          <div className="shead">
            <div>
              <h2 id="import-t">Add from list</h2>
            </div>
            <button type="button" onClick={() => importRef.current?.close()} aria-label="Close">
              <IcoClose />
            </button>
          </div>
          <label className="vh" htmlFor="cs">
            CSV rows
          </label>
          <textarea
            className="csv"
            id="cs"
            placeholder="name,phone,plan,start_date,opening_paid&#10;Rohan Das,9800000005,Monthly,2026-12-23,1500"
            value={csvText}
            onChange={(e) => {
              setCsvText(e.target.value);
              setCsvPreview(null);
            }}
          />
          <p className="hint" style={{ marginInline: 4 }}>
            Columns: name, phone, plan, start date, old balance paid
          </p>
          {csvError && <p className="errnote">{csvError}</p>}
          {csvPreview && (
            <div className="list" style={{ marginTop: 14, maxHeight: 200, overflowY: 'auto' }}>
              {csvPreview.rows.map((r) => (
                <div key={r.rowNumber} className="row">
                  <span className="grow">
                    <b>{r.fullName || `Row ${r.rowNumber}`}</b>
                    <br />
                    <span className={`small ${r.status === 'error' ? 'red' : 'sub'}`}>
                      {r.status === 'error'
                        ? r.errors.join(', ')
                        : `${r.planName} from ${formatShortDate(r.startDate)}`}
                    </span>
                  </span>
                </div>
              ))}
            </div>
          )}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginTop: 18 }}>
            <button type="button" className="btn white" style={{ height: 46 }} onClick={onCheckCsv}>
              Check
            </button>
            <button
              className="btn go"
              type="submit"
              style={{ height: 46 }}
              disabled={!csvPreview || csvPreview.errorRows > 0 || csvPreview.validRows === 0 || csvBusy}
            >
              {csvPreview && csvPreview.validRows > 0 ? `Add ${csvPreview.validRows}` : 'Add'}
            </button>
          </div>
        </form>
      </dialog>

      <AddMemberSheet
        open={addOpen}
        plans={plans}
        onClose={() => setAddOpen(false)}
        onAdded={async (memberName) => {
          setOkState({ big: memberName, small: 'Added' });
          await loadAll({ p: 1 });
        }}
      />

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

export default function MembersPage() {
  return (
    <Suspense
      fallback={
        <AppShell pageId="p-members">
          <p className="sub">Loading...</p>
        </AppShell>
      }
    >
      <MembersContent />
    </Suspense>
  );
}
