import { describe, expect, it } from 'vitest';
import {
  addDays,
  calculateEarlyRenewalPeriod,
  calculateInclusiveEndDate,
  computeEffectiveMembershipStatus,
  getBusinessDate,
} from '@/lib/dates';

describe('dates (FR-08, FR-09, Workflow 3)', () => {
  it('calculates 30-day inclusive expiry from Dec 21 to Jan 19', () => {
    expect(calculateInclusiveEndDate('2026-12-21', 30)).toBe('2027-01-19');
  });

  it('handles 1-day inclusive membership', () => {
    expect(calculateInclusiveEndDate('2026-12-21', 1)).toBe('2026-12-21');
  });

  it('handles leap year February correctly', () => {
    expect(calculateInclusiveEndDate('2028-02-01', 30)).toBe('2028-03-01');
  });

  it('calculates early renewal starting end_date + 1 day', () => {
    expect(calculateEarlyRenewalPeriod('2027-01-19', 30)).toEqual({
      startDate: '2027-01-20',
      endDate: '2027-02-18',
    });
  });

  it('converts UTC instant to Asia/Kolkata business date', () => {
    // 2026-12-21T19:00:00Z === 2026-12-22T00:30:00+05:30 IST
    expect(getBusinessDate(new Date('2026-12-21T19:00:00Z'), 'Asia/Kolkata')).toBe('2026-12-22');
  });

  it('computes dynamic effective membership lifecycle states', () => {
    const base = {
      startDate: '2026-12-21',
      endDate: '2027-01-19',
      expiringWindowDays: 7,
      hasSuccessor: false,
    };
    expect(computeEffectiveMembershipStatus({ ...base, businessDate: '2026-12-20' })).toBe('scheduled');
    expect(computeEffectiveMembershipStatus({ ...base, businessDate: '2026-12-21' })).toBe('active');
    expect(computeEffectiveMembershipStatus({ ...base, businessDate: '2027-01-12' })).toBe('expiring');
    expect(computeEffectiveMembershipStatus({ ...base, businessDate: '2027-01-19' })).toBe('expiring');
    expect(computeEffectiveMembershipStatus({ ...base, businessDate: '2027-01-20' })).toBe('expired');
    expect(
      computeEffectiveMembershipStatus({ ...base, businessDate: '2027-01-20', hasSuccessor: true })
    ).toBe('completed');
  });

  it('rejects non-existent calendar dates', () => {
    expect(() => addDays('2026-02-30', 1)).toThrow();
  });
});
