import { describe, expect, it } from 'vitest';
import { buildReminderMessage, selectLatestReminderMilestone } from '@/automation/reminders';
import { classifyReportCaptureMode, computeRetryDelayMinutes } from '@/automation/worker';

describe('automation reminders & catch-up (Workflow 1, 2, 4, Q-04)', () => {
  it('selects exact milestone on scheduled day', () => {
    expect(selectLatestReminderMilestone('2027-01-19', '2027-01-11')).toBeNull(); // D-8
    expect(selectLatestReminderMilestone('2027-01-19', '2027-01-12')).toEqual({
      milestone: 'D-7',
      channel: 'whatsapp_manual',
      isCatchup: false,
    });
    expect(selectLatestReminderMilestone('2027-01-19', '2027-01-17')).toEqual({
      milestone: 'D-2',
      channel: 'whatsapp_manual',
      isCatchup: false,
    });
    expect(selectLatestReminderMilestone('2027-01-19', '2027-01-19')).toEqual({
      milestone: 'D0',
      channel: 'whatsapp_manual',
      isCatchup: false,
    });
    expect(selectLatestReminderMilestone('2027-01-19', '2027-01-22')).toEqual({
      milestone: 'D+3',
      channel: 'whatsapp_manual',
      isCatchup: false,
    });
    expect(selectLatestReminderMilestone('2027-01-19', '2027-01-24')).toEqual({
      milestone: 'D+5',
      channel: 'phone_call',
      isCatchup: false,
    });
  });

  it('recovers ONLY the latest relevant missed milestone on catch-up (Q-04)', () => {
    // Missed D-2; today is D-1 -> catch up D-2 only
    expect(selectLatestReminderMilestone('2027-01-19', '2027-01-18')).toEqual({
      milestone: 'D-2',
      channel: 'whatsapp_manual',
      isCatchup: true,
    });
    // Missed D0; today is D+1 -> catch up D0 only
    expect(selectLatestReminderMilestone('2027-01-19', '2027-01-20')).toEqual({
      milestone: 'D0',
      channel: 'whatsapp_manual',
      isCatchup: true,
    });
    // Way overdue -> D+5 call task only
    expect(selectLatestReminderMilestone('2027-01-19', '2027-01-29')).toEqual({
      milestone: 'D+5',
      channel: 'phone_call',
      isCatchup: true,
    });
  });

  it('builds personalized WhatsApp message without AI', () => {
    const msg = buildReminderMessage({
      memberName: 'Rahul',
      gymName: 'Iron Hub',
      planName: 'Monthly',
      endDate: '2027-01-19',
      milestone: 'D-2',
      outstandingPaise: 50000n,
    });
    expect(msg).toContain('Rahul');
    expect(msg).toContain('Iron Hub');
    expect(msg).toContain('2027-01-19');
    expect(msg).toContain('₹500.00');
  });

  it('classifies report capture_mode honestly (scheduled vs delayed vs reconstructed)', () => {
    // 2026-12-22T02:30:00Z === 08:00 AM IST
    expect(classifyReportCaptureMode('2026-12-22', new Date('2026-12-22T02:30:00Z'))).toBe('scheduled_snapshot');
    // 2026-12-22T09:00:00Z === 14:30 IST
    expect(classifyReportCaptureMode('2026-12-22', new Date('2026-12-22T09:00:00Z'))).toBe('delayed_catchup');
    // Past business date
    expect(classifyReportCaptureMode('2026-12-21', new Date('2026-12-22T02:30:00Z'))).toBe('reconstructed');
  });

  it('computes bounded exponential retry backoff minutes', () => {
    expect(computeRetryDelayMinutes(1)).toBe(1);
    expect(computeRetryDelayMinutes(2)).toBe(5);
    expect(computeRetryDelayMinutes(3)).toBe(15);
    expect(computeRetryDelayMinutes(4)).toBe(60);
    expect(computeRetryDelayMinutes(5)).toBe(180);
    expect(computeRetryDelayMinutes(9)).toBe(180);
  });
});
