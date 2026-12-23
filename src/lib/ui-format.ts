/**
 * Pure UI formatting and visual calculation helpers for GymNiti.
 * Zero database words shown to owners (e.g., never "partially_paid", "delayed_catchup", or "D-2").
 */
import { formatInr } from '@/lib/money';

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
const DAYS_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function parseUtcIsoDate(iso: string): Date {
  const clean = iso.slice(0, 10);
  const [y, m, d] = clean.split('-').map(Number);
  return new Date(Date.UTC(y || 2026, (m || 1) - 1, d || 1));
}

export function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = parseUtcIsoDate(iso);
  return `${d.getUTCDate()} ${MONTHS_SHORT[d.getUTCMonth()]}`;
}

export function formatLongDay(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = parseUtcIsoDate(iso);
  return `${DAYS_LONG[d.getUTCDay()]}, ${d.getUTCDate()} ${MONTHS_LONG[d.getUTCMonth()]}`;
}

export function formatLongDateYear(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = parseUtcIsoDate(iso);
  return `${d.getUTCDate()} ${MONTHS_SHORT[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

export function formatMonthLabel(yearMonth: string): string {
  const [y, m] = yearMonth.split('-').map(Number);
  if (!y || !m) return yearMonth;
  return `${MONTHS_LONG[m - 1] ?? ''} ${y}`;
}

export function shiftYearMonth(yearMonth: string, delta: number): string {
  const [y, m] = yearMonth.split('-').map(Number);
  const d = new Date(Date.UTC(y || 2026, (m || 1) - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function getTodayIstIso(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export function addDaysIso(iso: string, days: number): string {
  const d = parseUtcIsoDate(iso);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function daysDiffIso(fromIso: string, toIso: string): number {
  const a = parseUtcIsoDate(fromIso).getTime();
  const b = parseUtcIsoDate(toIso).getTime();
  return Math.round((b - a) / 86_400_000);
}

export function getInitials(name: string | null | undefined): string {
  if (!name) return 'GN';
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'GN';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ''}${parts[1]![0] ?? ''}`.toUpperCase();
}

export function formatWholeRupees(paise: string | bigint | number): string {
  return formatInr(typeof paise === 'number' ? BigInt(Math.trunc(paise)) : paise);
}

export function paiseToRupeeInput(paise: string | bigint | number): string {
  const v = BigInt(String(paise));
  if (v % 100n === 0n) return (v / 100n).toString(10);
  const whole = v / 100n;
  const rem = (v < 0n ? -v : v) % 100n;
  return `${whole}.${rem.toString(10).padStart(2, '0')}`;
}

export function planColor(durationDays: number): string {
  if (durationDays <= 35) return '#0071E3';
  if (durationDays <= 100) return '#F5B700';
  if (durationDays <= 200) return '#1FA34A';
  return '#E5342B';
}

export function planDiscSize(durationDays: number): number {
  return Math.min(228, Math.max(170, Math.round(170 + durationDays * 0.55)));
}

export interface MemberPlateVisual {
  uiState: 'active' | 'ending' | 'expired' | 'scheduled' | 'none';
  pct: number; // 0..100
  ringColor: string;
  trackColor: string;
  textClass: 'green' | 'amber' | 'red' | 'sub';
  daysLeft: number | null;
  labelShort: string; // e.g., "24" or "Ended"
  isWord: boolean;
}

export function getMemberPlateVisual(input: {
  effectiveStatus: string | null | undefined;
  startDate: string | null | undefined;
  endDate: string | null | undefined;
  durationDays?: number | null;
  businessDate?: string;
}): MemberPlateVisual {
  const today = input.businessDate ?? getTodayIstIso();
  const status = input.effectiveStatus ?? 'none';

  if (!input.endDate || status === 'none') {
    return {
      uiState: 'none',
      pct: 0,
      ringColor: '#C7C7CC',
      trackColor: '#E2E2E7',
      textClass: 'sub',
      daysLeft: null,
      labelShort: 'No plan',
      isWord: true,
    };
  }

  const totalDays =
    input.durationDays && input.durationDays > 0
      ? input.durationDays
      : input.startDate
        ? Math.max(1, daysDiffIso(input.startDate, input.endDate) + 1)
        : 30;

  if (status === 'expired' || status === 'completed') {
    return {
      uiState: 'expired',
      pct: 100,
      ringColor: '#FF3B30',
      trackColor: '#FF3B30',
      textClass: 'red',
      daysLeft: 0,
      labelShort: 'Ended',
      isWord: true,
    };
  }

  if (status === 'scheduled') {
    return {
      uiState: 'scheduled',
      pct: 100,
      ringColor: '#0071E3',
      trackColor: '#D6E8FC',
      textClass: 'sub',
      daysLeft: input.startDate ? Math.max(0, daysDiffIso(today, input.startDate)) : null,
      labelShort: input.startDate ? `Starts ${formatShortDate(input.startDate)}` : 'Upcoming',
      isWord: true,
    };
  }

  const remaining = Math.max(0, daysDiffIso(today, input.endDate) + 1);
  const pct = Math.max(3, Math.min(100, Math.round((remaining / totalDays) * 100)));

  if (status === 'expiring') {
    return {
      uiState: 'ending',
      pct,
      ringColor: '#FF9500',
      trackColor: '#FFDDAE',
      textClass: 'amber',
      daysLeft: remaining,
      labelShort: remaining === 0 ? 'Last day' : String(remaining),
      isWord: remaining === 0,
    };
  }

  return {
    uiState: 'active',
    pct,
    ringColor: '#34C759',
    trackColor: '#CDEFD5',
    textClass: 'green',
    daysLeft: remaining,
    labelShort: String(remaining),
    isWord: false,
  };
}

/**
 * Members page order (GymNiti rule): ended first, then fewest days left.
 */
export function sortMembersGymNiti<
  T extends {
    effective_status: string | null;
    end_date: string | null;
    full_name: string;
  },
>(rows: T[], businessDate?: string): T[] {
  const today = businessDate ?? getTodayIstIso();
  const rank = (s: string | null) => {
    if (s === 'expired') return 0;
    if (s === 'expiring') return 1;
    if (s === 'active') return 2;
    if (s === 'scheduled') return 3;
    return 4;
  };
  return [...rows].sort((a, b) => {
    const ra = rank(a.effective_status);
    const rb = rank(b.effective_status);
    if (ra !== rb) return ra - rb;
    const da = a.end_date ? daysDiffIso(today, a.end_date) : 99999;
    const db = b.end_date ? daysDiffIso(today, b.end_date) : 99999;
    if (da !== db) return da - db;
    return a.full_name.localeCompare(b.full_name);
  });
}

export function formatPhoneNice(e164: string | null | undefined): string {
  if (!e164) return '';
  if (/^\+91\d{10}$/.test(e164)) {
    return `+91 ${e164.slice(3, 8)} ${e164.slice(8)}`;
  }
  return e164;
}

export function humanOutcome(outcome: string | null | undefined): string {
  switch (outcome) {
    case 'owner_marked_sent':
      return 'Sent';
    case 'renewed':
      return 'Renewed';
    case 'will_renew':
      return 'Will renew';
    case 'callback_requested':
      return 'Call back';
    case 'no_response':
      return 'No reply';
    case 'not_interested':
      return 'Left gym';
    case 'invalid_number':
      return 'Wrong number';
    default:
      return outcome ? 'Done' : '';
  }
}

export function humanRenewalType(renewalType: string | null | undefined): string {
  switch (renewalType) {
    case 'early_renewal':
      return 'Early';
    case 'expired_renewal':
      return 'Renewed';
    case 'csv_import':
      return 'Imported';
    default:
      return 'New';
  }
}

export function humanPaymentEntry(entryType: string): string {
  switch (entryType) {
    case 'opening_balance':
      return 'Old balance';
    case 'reversal':
      return 'Undone';
    default:
      return 'Paid';
  }
}
