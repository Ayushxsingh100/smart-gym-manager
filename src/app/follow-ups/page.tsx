'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AppShell } from '@/components/AppShell';
import { IcoCheck } from '@/components/GymNitiIcons';
import { MemberPlate } from '@/components/GymNitiPlates';
import { ToastBanner } from '@/components/Sheets';
import {
  daysDiffIso,
  getTodayIstIso,
  humanOutcome,
} from '@/lib/ui-format';

interface FollowUpRow {
  id: string;
  member_id: string;
  member_name: string;
  phone_e164: string;
  plan_name_snapshot: string;
  end_date: string;
  milestone: string;
  channel: 'whatsapp_manual' | 'phone_call';
  scheduled_for_date: string;
  is_catchup: boolean;
  status: string;
  message_text: string | null;
  outcome: string | null;
  cancelled_reason: string | null;
}

const OUTCOMES = [
  { label: 'Sent', value: 'owner_marked_sent' },
  { label: 'Renewed', value: 'renewed' },
  { label: 'No reply', value: 'no_response' },
  { label: 'Left gym', value: 'not_interested' },
] as const;

export default function FollowUpsPage() {
  const router = useRouter();
  const [rows, setRows] = useState<FollowUpRow[]>([]);
  const [tab, setTab] = useState<'pending' | 'done'>('pending');
  const [toast, setToast] = useState<string | null>(null);
  const [pendingCount, setPendingCount] = useState(0);

  function showToast(msg: string) {
    setToast(msg);
    window.setTimeout(() => setToast(null), 2600);
  }

  async function load(activeTab = tab) {
    try {
      const [listRes, countRes] = await Promise.all([
        fetch(`/api/v1/follow-ups?status=${activeTab === 'pending' ? 'pending_queue' : 'completed'}`),
        fetch('/api/v1/follow-ups?status=pending_queue'),
      ]);
      if (listRes.status === 401 || countRes.status === 401) {
        router.push('/login');
        return;
      }
      const listData = await listRes.json();
      const countData = await countRes.json();
      if (listRes.ok) setRows(listData.followUps ?? []);
      if (countRes.ok) setPendingCount((countData.followUps ?? []).length);
    } catch {
      showToast('Network error');
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function onSendWhatsApp(task: FollowUpRow) {
    const res = await fetch(`/api/v1/follow-ups/${task.id}/open-whatsapp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    const data = await res.json();
    if (!res.ok) {
      showToast(data.error ?? 'Could not open WhatsApp');
      return;
    }
    window.open(data.deepLink, '_blank', 'noopener,noreferrer');
    showToast('WhatsApp opens. Press Send there.');
    await load();
  }

  async function onPickOutcome(task: FollowUpRow, outcome: string, label: string) {
    const res = await fetch(`/api/v1/follow-ups/${task.id}/outcome`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ outcome }),
    });
    if (!res.ok) {
      const data = await res.json();
      showToast(data.error ?? 'Could not save');
      return;
    }
    showToast(`${label} saved for ${task.member_name}`);
    await load();
  }

  const todayIst = getTodayIstIso();

  return (
    <AppShell pageId="p-follow-ups" pendingCountOverride={pendingCount}>
      <header className="head">
        <h1>Reminders</h1>
        <div className="seg" role="radiogroup" aria-label="Filter reminders">
          <label>
            <input
              type="radio"
              name="fq"
              value="pending"
              checked={tab === 'pending'}
              onChange={() => {
                setTab('pending');
                load('pending');
              }}
            />
            <span>To send</span>
          </label>
          <label>
            <input
              type="radio"
              name="fq"
              value="done"
              checked={tab === 'done'}
              onChange={() => {
                setTab('done');
                load('done');
              }}
            />
            <span>Done</span>
          </label>
        </div>
      </header>

      <div className="cards">
        {rows.length === 0 ? (
          <div className="clear" id="allclear">
            <span className="ring">
              <IcoCheck />
            </span>
            <span>{tab === 'done' ? 'Nothing here yet' : 'All done'}</span>
          </div>
        ) : (
          rows.map((t) => {
            const diff = daysDiffIso(todayIst, t.end_date) + 1;
            const ended = diff <= 0;
            const ringColor = ended ? '#FF3B30' : diff <= 7 ? '#FF9500' : '#34C759';
            const trackColor = ended ? '#FF3B30' : diff <= 7 ? '#FFDDAE' : '#CDEFD5';
            const pct = ended ? 100 : Math.max(4, Math.min(100, Math.round((diff / 30) * 100)));
            const showAfter = t.status === 'whatsapp_opened' || t.channel === 'phone_call';

            return (
              <article key={t.id} className="card">
                <Link className="who" href={`/members/${t.member_id}`}>
                  <MemberPlate
                    name={t.member_name}
                    pct={pct}
                    ringColor={ringColor}
                    trackColor={trackColor}
                  />
                  <span className="grow name">{t.member_name}</span>
                  <span className={`level ${ended ? 'red' : 'amber'}`}>
                    {ended ? (
                      <b className="word">Ended</b>
                    ) : (
                      <>
                        <b>{diff}</b> {diff === 1 ? 'day left' : 'days left'}
                      </>
                    )}
                  </span>
                </Link>

                {t.message_text && <p className="bubble">{t.message_text}</p>}

                {tab === 'done' ? (
                  <p className="sub">{humanOutcome(t.outcome) || 'Done'}</p>
                ) : !showAfter && t.channel === 'whatsapp_manual' ? (
                  <button
                    type="button"
                    className="btn wa big send"
                    onClick={() => onSendWhatsApp(t)}
                  >
                    Send on WhatsApp
                  </button>
                ) : (
                  <div className="after">
                    {t.channel === 'phone_call' && (
                      <a
                        className="btn go big"
                        href={`tel:${t.phone_e164}`}
                        style={{ marginBottom: 14 }}
                      >
                        Call {t.member_name.split(' ')[0]}
                      </a>
                    )}
                    <p className="ask">What happened?</p>
                    <div className="outs">
                      {OUTCOMES.map((o) => (
                        <button
                          key={o.value}
                          type="button"
                          className="btn"
                          onClick={() => onPickOutcome(t, o.value, o.label)}
                        >
                          {o.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </article>
            );
          })
        )}
      </div>

      <ToastBanner message={toast} />
    </AppShell>
  );
}
