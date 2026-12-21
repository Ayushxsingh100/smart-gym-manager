import { withTenantTx } from '@/lib/db';
import { buildWhatsAppDeepLink } from '@/lib/phone';
import { generateUuid } from '@/modules/auth/tokens';

export type FollowUpOutcome =
  | 'will_renew'
  | 'renewed'
  | 'callback_requested'
  | 'no_response'
  | 'not_interested'
  | 'invalid_number'
  | 'owner_marked_sent';

export async function listFollowUps(gymId: string, opts: { status?: string } = {}) {
  return withTenantTx('app', gymId, async (client) => {
    const params: unknown[] = [gymId];
    let statusClause = '';
    if (opts.status === 'pending_queue') {
      statusClause = "AND f.status IN ('pending', 'whatsapp_opened')";
    } else if (opts.status && opts.status !== 'all') {
      params.push(opts.status);
      statusClause = 'AND f.status = $2';
    }

    const res = await client.query(
      `SELECT f.id, f.membership_id, f.member_id, f.milestone, f.channel,
              f.scheduled_for_date, f.is_catchup, f.status, f.message_text,
              f.whatsapp_opened_at, f.outcome, f.outcome_note, f.completed_at, f.cancelled_reason,
              m.full_name AS member_name, m.phone_e164,
              ms.plan_name_snapshot, ms.end_date
       FROM follow_up_tasks f
       JOIN members m ON m.gym_id = f.gym_id AND m.id = f.member_id
       JOIN memberships ms ON ms.gym_id = f.gym_id AND ms.id = f.membership_id
       WHERE f.gym_id = $1 ${statusClause}
       ORDER BY f.scheduled_for_date DESC, lower(m.full_name) ASC
       LIMIT 500`,
      params
    );

    return res.rows.map((r) => ({
      ...r,
      scheduled_for_date: String(r.scheduled_for_date).slice(0, 10),
      end_date: String(r.end_date).slice(0, 10),
    }));
  });
}

/**
 * Generates a manual WhatsApp deep link and records `whatsapp_opened` ONLY.
 * Never claims unverified delivery or read receipt (FR-19, FR-20).
 */
export async function markWhatsAppOpened(gymId: string, followUpId: string) {
  return withTenantTx('app', gymId, async (client) => {
    const res = await client.query(
      `SELECT f.id, f.channel, f.status, f.message_text, m.phone_e164
       FROM follow_up_tasks f
       JOIN members m ON m.gym_id = f.gym_id AND m.id = f.member_id
       WHERE f.gym_id = $1 AND f.id = $2 FOR UPDATE`,
      [gymId, followUpId]
    );
    const task = res.rows[0];
    if (!task) return null;
    if (task.channel !== 'whatsapp_manual') {
      throw new Error('This task is a personal phone call task, not a WhatsApp message task');
    }

    const deepLink = buildWhatsAppDeepLink(String(task.phone_e164), String(task.message_text ?? ''));
    await client.query(
      `UPDATE follow_up_tasks
       SET status = CASE WHEN status = 'pending' THEN 'whatsapp_opened' ELSE status END,
           whatsapp_opened_at = COALESCE(whatsapp_opened_at, NOW()),
           updated_at = NOW()
       WHERE gym_id = $1 AND id = $2`,
      [gymId, followUpId]
    );

    return { followUpId, deepLink, status: 'whatsapp_opened' as const };
  });
}

export async function recordFollowUpOutcome(
  gymId: string,
  actorUserId: string,
  followUpId: string,
  outcome: FollowUpOutcome,
  outcomeNote?: string
) {
  return withTenantTx('app', gymId, async (client) => {
    const res = await client.query(
      `UPDATE follow_up_tasks
       SET status = 'completed',
           outcome = $3,
           outcome_note = $4,
           completed_by_user_id = $5,
           completed_at = NOW(),
           updated_at = NOW()
       WHERE gym_id = $1 AND id = $2
       RETURNING id, status, outcome, outcome_note, completed_at`,
      [gymId, followUpId, outcome, outcomeNote?.trim() || null, actorUserId]
    );
    if (!res.rows[0]) return null;

    await client.query(
      `INSERT INTO audit_logs (id, gym_id, actor_user_id, actor_type, action, entity_type, entity_id, metadata)
       VALUES ($1, $2, $3, 'owner', 'follow_up_outcome_recorded', 'follow_up_task', $4, $5::jsonb)`,
      [generateUuid(), gymId, actorUserId, followUpId, JSON.stringify({ outcome })]
    );
    return res.rows[0];
  });
}
