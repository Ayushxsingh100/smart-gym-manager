'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AppNav } from '@/components/AppNav';

interface FollowUpRow {
  id: string;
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

export default function FollowUpsPage() {
  const router = useRouter();
  const [rows, setRows] = useState<FollowUpRow[]>([]);
  const [filter, setFilter] = useState('pending_queue');
  const [outcomes, setOutcomes] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  async function load(st = filter) {
    const res = await fetch(`/api/v1/follow-ups?status=${st}`);
    if (res.status === 401) {
      router.push('/login');
      return;
    }
    const data = await res.json();
    if (res.ok) setRows(data.followUps ?? []);
    else setError(data.error ?? 'Failed to load follow-ups');
  }

  useEffect(() => {
    load().catch(() => setError('Network error'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function onOpenWhatsApp(task: FollowUpRow) {
    setError(null);
    const res = await fetch(`/api/v1/follow-ups/${task.id}/open-whatsapp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error ?? 'Could not open WhatsApp');
      return;
    }
    window.open(data.deepLink, '_blank', 'noopener,noreferrer');
    setStatus('WhatsApp link opened. Remember to press Send manually (delivery is never assumed).');
    await load();
  }

  async function onSaveOutcome(task: FollowUpRow) {
    const outcome = outcomes[task.id] ?? 'owner_marked_sent';
    setError(null);
    const res = await fetch(`/api/v1/follow-ups/${task.id}/outcome`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ outcome }),
    });
    if (!res.ok) {
      const data = await res.json();
      setError(data.error ?? 'Could not save outcome');
      return;
    }
    setStatus(`Saved outcome "${outcome}" for ${task.member_name}.`);
    await load();
  }

  return (
    <div>
      <AppNav />
      <div className="space-y-4">
        <section className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
          <div>
            <h1 className="text-lg font-semibold">Renewal Follow-ups</h1>
            <p className="text-xs text-slate-500">Manual WhatsApp click-to-chat · Owner presses Send</p>
          </div>
          <select
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value);
              load(e.target.value);
            }}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
          >
            <option value="pending_queue">Pending queue</option>
            <option value="completed">Completed</option>
            <option value="cancelled_renewed">Cancelled (renewed)</option>
            <option value="all">All</option>
          </select>
        </section>

        {error && <p className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        {status && <p className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-700">{status}</p>}

        <section className="space-y-2">
          {rows.length === 0 ? (
            <p className="rounded-xl bg-white p-4 text-sm text-slate-500 ring-1 ring-slate-200">
              No follow-up tasks in this view.
            </p>
          ) : (
            rows.map((t) => (
              <div key={t.id} className="space-y-2 rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-medium text-slate-900">
                      {t.member_name}{' '}
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">{t.milestone}</span>
                      {t.is_catchup && (
                        <span className="ml-1 rounded bg-amber-100 px-1.5 py-0.5 text-xs text-amber-800">
                          Catch-up
                        </span>
                      )}
                    </p>
                    <p className="text-xs text-slate-600">
                      {t.phone_e164} · {t.plan_name_snapshot} · Ends {t.end_date}
                    </p>
                  </div>
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-700">
                    {t.status.replace('_', ' ')}
                  </span>
                </div>
                {t.message_text && (
                  <p className="rounded-lg bg-slate-50 p-2 text-xs text-slate-700">{t.message_text}</p>
                )}
                {(t.status === 'pending' || t.status === 'whatsapp_opened') && (
                  <div className="flex flex-wrap gap-2">
                    {t.channel === 'whatsapp_manual' && (
                      <button
                        type="button"
                        onClick={() => onOpenWhatsApp(t)}
                        className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-800"
                      >
                        Open WhatsApp
                      </button>
                    )}
                    <select
                      value={outcomes[t.id] ?? 'owner_marked_sent'}
                      onChange={(e) => setOutcomes((prev) => ({ ...prev, [t.id]: e.target.value }))}
                      className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                    >
                      <option value="owner_marked_sent">Owner marked sent</option>
                      <option value="will_renew">Will renew</option>
                      <option value="renewed">Renewed</option>
                      <option value="callback_requested">Callback requested</option>
                      <option value="no_response">No response</option>
                      <option value="not_interested">Not interested</option>
                      <option value="invalid_number">Invalid number</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => onSaveOutcome(t)}
                      className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white"
                    >
                      Save Outcome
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
