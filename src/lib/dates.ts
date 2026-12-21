/**
 * Pure calendar date arithmetic for Smart Gym Manager.
 * Never uses UTC midnight timestamps for membership period calculations (FR-08).
 */

export const DEFAULT_TIMEZONE = 'Asia/Kolkata';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export type EffectiveMembershipStatus =
  | 'scheduled'
  | 'active'
  | 'expiring'
  | 'expired'
  | 'completed';

export function assertIsoDate(value: string): string {
  if (!ISO_DATE_RE.test(value)) {
    throw new Error(`Invalid ISO date (expected YYYY-MM-DD): ${value}`);
  }
  const [y, m, d] = value.split('-').map(Number) as [number, number, number];
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() + 1 !== m ||
    dt.getUTCDate() !== d
  ) {
    throw new Error(`Non-existent calendar date: ${value}`);
  }
  return value;
}

export function addDays(isoDate: string, days: number): string {
  assertIsoDate(isoDate);
  if (!Number.isInteger(days)) {
    throw new Error(`Days offset must be an integer, got: ${days}`);
  }
  const [y, m, d] = isoDate.split('-').map(Number) as [number, number, number];
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  const yy = dt.getUTCFullYear().toString().padStart(4, '0');
  const mm = (dt.getUTCMonth() + 1).toString().padStart(2, '0');
  const dd = dt.getUTCDate().toString().padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function diffDays(fromIsoDate: string, toIsoDate: string): number {
  assertIsoDate(fromIsoDate);
  assertIsoDate(toIsoDate);
  const [y1, m1, d1] = fromIsoDate.split('-').map(Number) as [number, number, number];
  const [y2, m2, d2] = toIsoDate.split('-').map(Number) as [number, number, number];
  const t1 = Date.UTC(y1, m1 - 1, d1);
  const t2 = Date.UTC(y2, m2 - 1, d2);
  return Math.round((t2 - t1) / 86_400_000);
}

/**
 * FR-08 inclusive expiry calculation:
 * A 30-day membership starting 2026-12-21 ends on 2027-01-19 inclusively.
 */
export function calculateInclusiveEndDate(startDate: string, durationDays: number): string {
  if (!Number.isInteger(durationDays) || durationDays < 1) {
    throw new Error(`durationDays must be a positive integer, got: ${durationDays}`);
  }
  return addDays(startDate, durationDays - 1);
}

/** Returns YYYY-MM-DD in the given IANA timezone (default Asia/Kolkata). */
export function getBusinessDate(instant: Date = new Date(), timeZone: string = DEFAULT_TIMEZONE): string {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return formatter.format(instant);
}

/**
 * Dynamically computes membership effective status using both inclusive start_date
 * and inclusive end_date, plus whether a successor renewal period exists.
 */
export function computeEffectiveMembershipStatus(params: {
  startDate: string;
  endDate: string;
  businessDate: string;
  expiringWindowDays: number;
  hasSuccessor: boolean;
}): EffectiveMembershipStatus {
  const start = assertIsoDate(params.startDate);
  const end = assertIsoDate(params.endDate);
  const today = assertIsoDate(params.businessDate);

  if (end < start) {
    throw new Error(`endDate (${end}) cannot precede startDate (${start})`);
  }

  if (today < start) {
    return 'scheduled';
  }
  if (today <= end) {
    const remainingDays = diffDays(today, end);
    return remainingDays <= params.expiringWindowDays ? 'expiring' : 'active';
  }
  return params.hasSuccessor ? 'completed' : 'expired';
}

/**
 * Early renewal period calculation (Workflow 3 / Phase 0.1):
 * Existing membership remains valid until currentEndDate;
 * next period starts on currentEndDate + 1 day.
 */
export function calculateEarlyRenewalPeriod(currentEndDate: string, durationDays: number): {
  startDate: string;
  endDate: string;
} {
  const startDate = addDays(currentEndDate, 1);
  const endDate = calculateInclusiveEndDate(startDate, durationDays);
  return { startDate, endDate };
}
