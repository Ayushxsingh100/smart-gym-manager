import { describe, expect, it } from 'vitest';
import {
  computeFeeStatus,
  formatInr,
  parsePaiseString,
  rupeesStringToPaise,
  serializePaise,
} from '@/lib/money';

describe('money (BIGINT paise)', () => {
  it('converts rupee strings to exact paise without floats', () => {
    expect(rupeesStringToPaise('1500')).toBe(150000n);
    expect(rupeesStringToPaise('1500.5')).toBe(150050n);
    expect(rupeesStringToPaise('0.01')).toBe(1n);
    expect(rupeesStringToPaise('0')).toBe(0n);
  });

  it('serializes values larger than Number.MAX_SAFE_INTEGER safely', () => {
    const huge = 9007199254740993123n;
    const serialized = serializePaise(huge);
    expect(serialized).toBe('9007199254740993123');
    expect(parsePaiseString(serialized)).toBe(huge);
  });

  it('computes fee status including zero-price plans', () => {
    expect(computeFeeStatus(0n, 0n)).toBe('paid');
    expect(computeFeeStatus(150000n, 0n)).toBe('unpaid');
    expect(computeFeeStatus(150000n, 50000n)).toBe('partially_paid');
    expect(computeFeeStatus(150000n, 150000n)).toBe('paid');
    expect(() => computeFeeStatus(150000n, 150001n)).toThrow();
  });

  it('formats paise as INR', () => {
    expect(formatInr(150000n)).toBe('₹1,500.00');
    expect(formatInr(-50000n)).toBe('-₹500.00');
  });
});
