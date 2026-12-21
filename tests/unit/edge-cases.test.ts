import { describe, expect, it } from 'vitest';
import {
  calculateEarlyRenewalPeriod,
  calculateInclusiveEndDate,
  computeEffectiveMembershipStatus,
} from '@/lib/dates';
import { buildCsvDocument, escapeCsvCell } from '@/lib/csv';
import { buildCsvPreviewFromRows } from '@/modules/members/service';
import { computeFeeStatus, rupeesStringToPaise, serializePaise } from '@/lib/money';
import { normalizePhoneE164 } from '@/lib/phone';

describe('extended edge-case regression suite', () => {
  it('handles month-end, year-end, and leap-day membership boundaries', () => {
    expect(calculateInclusiveEndDate('2026-12-31', 1)).toBe('2026-12-31');
    expect(calculateInclusiveEndDate('2026-12-31', 2)).toBe('2027-01-01');
    expect(calculateInclusiveEndDate('2026-01-31', 30)).toBe('2026-03-01');
    expect(calculateInclusiveEndDate('2028-02-28', 2)).toBe('2028-02-29');
    expect(calculateEarlyRenewalPeriod('2028-02-29', 30)).toEqual({
      startDate: '2028-03-01',
      endDate: '2028-03-30',
    });
  });

  it('enforces exact 7-day expiring warning boundary', () => {
    const base = {
      startDate: '2027-01-01',
      endDate: '2027-01-30',
      expiringWindowDays: 7,
      hasSuccessor: false,
    };
    expect(computeEffectiveMembershipStatus({ ...base, businessDate: '2027-01-22' })).toBe('active'); // D-8
    expect(computeEffectiveMembershipStatus({ ...base, businessDate: '2027-01-23' })).toBe('expiring'); // D-7
    expect(computeEffectiveMembershipStatus({ ...base, businessDate: '2027-01-30' })).toBe('expiring'); // D0
    expect(computeEffectiveMembershipStatus({ ...base, businessDate: '2027-01-31' })).toBe('expired'); // D+1
  });

  it('handles invalid rupee strings and multi-step partial payment transitions', () => {
    expect(() => rupeesStringToPaise('-10')).toThrow();
    expect(() => rupeesStringToPaise('12.345')).toThrow();
    expect(() => rupeesStringToPaise('abc')).toThrow();
    expect(() => rupeesStringToPaise('')).toThrow();

    const due = rupeesStringToPaise('1500.00');
    const p1 = rupeesStringToPaise('400.50');
    const p2 = rupeesStringToPaise('599.50');
    const p3 = rupeesStringToPaise('500.00');
    expect(computeFeeStatus(due, p1)).toBe('partially_paid');
    expect(computeFeeStatus(due, p1 + p2)).toBe('partially_paid');
    expect(computeFeeStatus(due, p1 + p2 + p3)).toBe('paid');
    expect(serializePaise(999999999999999999n)).toBe('999999999999999999');
  });

  it('handles empty CSV, wrong headers, Unicode names, and all formula-injection prefixes', () => {
    expect(buildCsvPreviewFromRows({ csvText: '', plans: [], existingPhonesE164: new Set() })).toEqual({
      totalRows: 0,
      validRows: 0,
      errorRows: 0,
      totalOpeningBalancePaise: '0',
      rows: [],
    });

    const wrongHeaders = buildCsvPreviewFromRows({
      csvText: 'foo,bar\n1,2',
      plans: [{ id: 'p1', name: 'Monthly', duration_days: 30, price_paise: '150000' }],
      existingPhonesE164: new Set(),
    });
    expect(wrongHeaders.errorRows).toBe(1);

    const unicodeCsv = buildCsvPreviewFromRows({
      csvText: 'name,phone,plan,start_date,opening_paid\nराहुल शर्मा,9876543219,Monthly,2026-12-21,0',
      plans: [{ id: 'p1', name: 'Monthly', duration_days: 30, price_paise: '150000' }],
      existingPhonesE164: new Set(),
    });
    expect(unicodeCsv.validRows).toBe(1);
    expect(unicodeCsv.rows[0]!.fullName).toBe('राहुल शर्मा');

    expect(escapeCsvCell('\t=1+1')).toBe("'\t=1+1");
    expect(escapeCsvCell('\r+1+1')).toBe('"\'\r+1+1"');
    expect(buildCsvDocument(['Name'], [['=EVIL()']])).toContain("'=EVIL()");
  });

  it('validates phone normalization boundaries', () => {
    expect(normalizePhoneE164('6000000000')).toBe('+916000000000');
    expect(normalizePhoneE164('9999999999')).toBe('+919999999999');
    expect(() => normalizePhoneE164('911234567890')).toThrow(); // starts with 1 after 91
    expect(() => normalizePhoneE164('+123')).toThrow(); // too short
    expect(() => normalizePhoneE164('+12345678901234567')).toThrow(); // too long
  });
});
