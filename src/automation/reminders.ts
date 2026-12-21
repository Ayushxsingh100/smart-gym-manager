import { diffDays } from '@/lib/dates';
import { formatInr } from '@/lib/money';

export type FollowUpMilestone = 'D-7' | 'D-2' | 'D0' | 'D+3' | 'D+5';
export type FollowUpChannel = 'whatsapp_manual' | 'phone_call';

interface MilestoneSpec {
  milestone: FollowUpMilestone;
  offsetDays: number; // end_date - business_date
  channel: FollowUpChannel;
}

export const REMINDER_MILESTONES: readonly MilestoneSpec[] = [
  { milestone: 'D-7', offsetDays: 7, channel: 'whatsapp_manual' },
  { milestone: 'D-2', offsetDays: 2, channel: 'whatsapp_manual' },
  { milestone: 'D0', offsetDays: 0, channel: 'whatsapp_manual' },
  { milestone: 'D+3', offsetDays: -3, channel: 'whatsapp_manual' },
  { milestone: 'D+5', offsetDays: -5, channel: 'phone_call' },
] as const;

export interface SelectedReminder {
  milestone: FollowUpMilestone;
  channel: FollowUpChannel;
  isCatchup: boolean;
}

/**
 * Q-04 Approved Catch-up Rule:
 * Given a membership's inclusive end_date and the current IST businessDate,
 * return ONLY the single latest relevant milestone already reached (if any).
 * Never floods the owner with stale backlogged milestones.
 */
export function selectLatestReminderMilestone(
  endDate: string,
  businessDate: string
): SelectedReminder | null {
  const delta = diffDays(businessDate, endDate); // positive = days left, 0 = expiry day, negative = overdue

  if (delta > 7) {
    return null;
  }

  // Pick the latest milestone whose offsetDays >= delta (i.e. already reached)
  let chosen: MilestoneSpec | null = null;
  for (const spec of REMINDER_MILESTONES) {
    if (delta <= spec.offsetDays) {
      chosen = spec;
    }
  }
  if (!chosen) return null;

  return {
    milestone: chosen.milestone,
    channel: chosen.channel,
    isCatchup: delta !== chosen.offsetDays,
  };
}

/**
 * Deterministic personalized reminder message template (FR-18, zero AI APIs).
 */
export function buildReminderMessage(params: {
  memberName: string;
  gymName: string;
  planName: string;
  endDate: string;
  milestone: FollowUpMilestone;
  outstandingPaise?: bigint;
}): string {
  const dueNote =
    params.outstandingPaise && params.outstandingPaise > 0n
      ? ` Pending fee balance: ${formatInr(params.outstandingPaise)}.`
      : '';

  switch (params.milestone) {
    case 'D-7':
      return `Hi ${params.memberName}, your ${params.planName} membership at ${params.gymName} is valid through ${params.endDate} (7 days left). Renew early to continue without interruption.${dueNote}`;
    case 'D-2':
      return `Hi ${params.memberName}, friendly reminder that your ${params.planName} membership at ${params.gymName} ends on ${params.endDate} (2 days left). Please let us know when you'd like to renew.${dueNote}`;
    case 'D0':
      return `Hi ${params.memberName}, today (${params.endDate}) is the last valid day of your ${params.planName} membership at ${params.gymName}. Renew anytime to keep your membership active.${dueNote}`;
    case 'D+3':
      return `Hi ${params.memberName}, your ${params.planName} membership at ${params.gymName} expired on ${params.endDate}. We'd love to welcome you back—message us to renew.${dueNote}`;
    case 'D+5':
      return `Personal call task: follow up with ${params.memberName} regarding ${params.planName} at ${params.gymName} (expired ${params.endDate}).${dueNote}`;
  }
}
