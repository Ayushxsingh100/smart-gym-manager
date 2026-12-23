import { describe, expect, it } from 'vitest';
import {
  formatLongDay,
  formatMonthLabel,
  formatPhoneNice,
  formatShortDate,
  getInitials,
  getMemberPlateVisual,
  humanOutcome,
  humanPaymentEntry,
  planColor,
  planDiscSize,
  shiftYearMonth,
  sortMembersGymNiti,
} from '@/lib/ui-format';

describe('GymNiti UI formatters and plate helpers', () => {
  it('formats dates in plain short/long form without timezone drift', () => {
    expect(formatShortDate('2026-12-18')).toBe('18 Dec');
    expect(formatLongDay('2026-12-23')).toBe('Wednesday, 23 December');
    expect(formatMonthLabel('2026-12')).toBe('December 2026');
    expect(shiftYearMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftYearMonth('2026-01', -1)).toBe('2025-12');
  });

  it('computes initials, phone display, plan plate colors and sizes', () => {
    expect(getInitials('Aarav Mehta')).toBe('AM');
    expect(getInitials('Kabir')).toBe('KA');
    expect(formatPhoneNice('+919800000001')).toBe('+91 98000 00001');
    expect(planColor(30)).toBe('#0071E3');
    expect(planColor(90)).toBe('#F5B700');
    expect(planDiscSize(90)).toBeGreaterThan(planDiscSize(30));
  });

  it('maps membership status to weight-plate rim visuals accurately', () => {
    const active = getMemberPlateVisual({
      effectiveStatus: 'active',
      startDate: '2026-12-18',
      endDate: '2027-01-16',
      durationDays: 30,
      businessDate: '2026-12-23',
    });
    expect(active.ringColor).toBe('#34C759');
    expect(active.daysLeft).toBe(25);

    const expired = getMemberPlateVisual({
      effectiveStatus: 'expired',
      startDate: '2026-11-20',
      endDate: '2026-12-19',
      durationDays: 30,
      businessDate: '2026-12-23',
    });
    expect(expired.ringColor).toBe('#FF3B30');
    expect(expired.labelShort).toBe('Ended');
    expect(expired.pct).toBe(100);
  });

  it('sorts ended members first, then fewest days left', () => {
    const sorted = sortMembersGymNiti(
      [
        { full_name: 'Active Far', effective_status: 'active', end_date: '2027-01-20' },
        { full_name: 'Ended One', effective_status: 'expired', end_date: '2026-12-15' },
        { full_name: 'Ending Soon', effective_status: 'expiring', end_date: '2026-12-25' },
        { full_name: 'Active Near', effective_status: 'active', end_date: '2027-01-05' },
      ],
      '2026-12-23'
    );
    expect(sorted.map((m) => m.full_name)).toEqual([
      'Ended One',
      'Ending Soon',
      'Active Near',
      'Active Far',
    ]);
  });

  it('maps database enum words to plain owner-friendly labels', () => {
    expect(humanOutcome('owner_marked_sent')).toBe('Sent');
    expect(humanOutcome('no_response')).toBe('No reply');
    expect(humanOutcome('not_interested')).toBe('Left gym');
    expect(humanPaymentEntry('opening_balance')).toBe('Old balance');
    expect(humanPaymentEntry('reversal')).toBe('Undone');
  });
});
