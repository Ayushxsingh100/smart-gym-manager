/**
 * Exact integer minor-unit (paise) currency helpers for Smart Gym Manager.
 * JSON boundaries ALWAYS serialize BIGINT paise values as decimal strings to avoid
 * IEEE-754 precision loss.
 */

const UNSIGNED_INT_RE = /^(0|[1-9][0-9]*)$/;
const SIGNED_INT_RE = /^-?(0|[1-9][0-9]*)$/;

export function parsePaiseString(value: string): bigint {
  if (!UNSIGNED_INT_RE.test(value)) {
    throw new Error(`Invalid unsigned paise string: ${value}`);
  }
  return BigInt(value);
}

export function parseSignedPaiseString(value: string): bigint {
  if (!SIGNED_INT_RE.test(value)) {
    throw new Error(`Invalid signed paise string: ${value}`);
  }
  return BigInt(value);
}

/** Safe serialization for JSON API responses. */
export function serializePaise(value: bigint | string): string {
  if (typeof value === 'bigint') {
    return value.toString(10);
  }
  return parseSignedPaiseString(value).toString(10);
}

/**
 * Converts a rupee input string (e.g. "1500", "1500.5", "1500.50") to exact paise bigint
 * without using floating-point multiplication.
 */
export function rupeesStringToPaise(input: string): bigint {
  const cleaned = input.trim();
  const match = /^([0-9]+)(?:\.([0-9]{1,2}))?$/.exec(cleaned);
  if (!match) {
    throw new Error(`Invalid INR amount: ${input}`);
  }
  const whole = BigInt(match[1]!);
  const frac = (match[2] ?? '').padEnd(2, '0');
  return whole * 100n + BigInt(frac);
}

/** Formats exact paise bigint into INR display string (e.g. "₹1,500.00"). */
export function formatInr(paise: bigint | string): string {
  const value = typeof paise === 'bigint' ? paise : parseSignedPaiseString(paise);
  const isNegative = value < 0n;
  const abs = isNegative ? -value : value;
  const whole = abs / 100n;
  const frac = (abs % 100n).toString().padStart(2, '0');
  const formattedWhole = whole.toLocaleString('en-IN');
  return `${isNegative ? '-' : ''}₹${formattedWhole}.${frac}`;
}

export function computeFeeStatus(amountDuePaise: bigint, amountPaidPaise: bigint): 'unpaid' | 'partially_paid' | 'paid' {
  if (amountDuePaise < 0n || amountPaidPaise < 0n) {
    throw new Error('Fee amounts cannot be negative');
  }
  if (amountPaidPaise > amountDuePaise) {
    throw new Error('Overpayment detected: amountPaidPaise exceeds amountDuePaise');
  }
  if (amountDuePaise === 0n || amountPaidPaise === amountDuePaise) {
    return 'paid';
  }
  if (amountPaidPaise === 0n) {
    return 'unpaid';
  }
  return 'partially_paid';
}
