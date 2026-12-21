import { describe, expect, it } from 'vitest';
import { buildWhatsAppDeepLink, normalizePhoneE164 } from '@/lib/phone';

describe('phone normalization (Q-05)', () => {
  it('normalizes valid Indian mobile numbers to +91', () => {
    expect(normalizePhoneE164('9876543210')).toBe('+919876543210');
    expect(normalizePhoneE164('098765 43210')).toBe('+919876543210');
    expect(normalizePhoneE164('91-9876543210')).toBe('+919876543210');
    expect(normalizePhoneE164('+91 98765 43210')).toBe('+919876543210');
  });

  it('preserves explicit international numbers without blindly prefixing 91', () => {
    expect(normalizePhoneE164('+447700900123')).toBe('+447700900123');
    expect(normalizePhoneE164('+1 (415) 555-2671')).toBe('+14155552671');
  });

  it('rejects ambiguous or invalid inputs', () => {
    expect(() => normalizePhoneE164('12345')).toThrow();
    expect(() => normalizePhoneE164('5876543210')).toThrow(); // invalid Indian start digit
    expect(() => normalizePhoneE164('+9112345')).toThrow();
    expect(() => normalizePhoneE164('abc1234567')).toThrow();
  });

  it('builds safe wa.me link without leading plus', () => {
    const link = buildWhatsAppDeepLink('+919876543210', 'Hi Rahul! Renewal due & ready?');
    expect(link).toBe('https://wa.me/919876543210?text=Hi%20Rahul!%20Renewal%20due%20%26%20ready%3F');
  });
});
