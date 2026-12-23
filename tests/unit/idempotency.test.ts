import { describe, expect, it } from 'vitest';
import {
  fingerprintPaymentRequest,
  fingerprintRenewalRequest,
  fingerprintReversalRequest,
} from '@/lib/idempotency';

describe('canonical financial idempotency fingerprints', () => {
  it('normalizes equivalent rupee representations to identical fingerprints', () => {
    const a = fingerprintPaymentRequest({
      feeId: 'fee-1',
      amountRupees: '1000',
      paymentDate: '2026-12-23',
      paymentMethodNote: ' cash ',
    });
    const b = fingerprintPaymentRequest({
      feeId: 'fee-1',
      amountRupees: '1000.00',
      paymentDate: '2026-12-23',
      paymentMethodNote: 'cash',
      referenceNote: '',
    });
    expect(a).toBe(b);
  });

  it('produces different fingerprints when ANY material payment field changes', () => {
    const base = {
      feeId: 'fee-1',
      amountRupees: '1000.00',
      paymentDate: '2026-12-23',
      paymentMethodNote: 'cash',
      referenceNote: 'ref-1',
    };
    const fp = fingerprintPaymentRequest(base);
    expect(fingerprintPaymentRequest({ ...base, feeId: 'fee-2' })).not.toBe(fp);
    expect(fingerprintPaymentRequest({ ...base, amountRupees: '1000.01' })).not.toBe(fp);
    expect(fingerprintPaymentRequest({ ...base, paymentDate: '2026-12-24' })).not.toBe(fp);
    expect(fingerprintPaymentRequest({ ...base, paymentMethodNote: 'upi' })).not.toBe(fp);
    expect(fingerprintPaymentRequest({ ...base, referenceNote: 'ref-2' })).not.toBe(fp);
  });

  it('produces different fingerprints when ANY material renewal field changes', () => {
    const base = {
      membershipId: 'm-1',
      planId: 'p-1',
      approvedStartDate: '2027-01-20',
      paymentRupees: '1000',
      paymentMethodNote: 'cash',
      paymentIdempotencyKey: 'pk-1',
      deferredFeeApproved: false,
      deferredFeeNote: null,
    };
    const fp = fingerprintRenewalRequest(base);
    expect(fingerprintRenewalRequest({ ...base, paymentRupees: '1000.00' })).toBe(fp);
    expect(fingerprintRenewalRequest({ ...base, membershipId: 'm-2' })).not.toBe(fp);
    expect(fingerprintRenewalRequest({ ...base, planId: 'p-2' })).not.toBe(fp);
    expect(fingerprintRenewalRequest({ ...base, approvedStartDate: '2027-01-21' })).not.toBe(fp);
    expect(fingerprintRenewalRequest({ ...base, paymentRupees: '500' })).not.toBe(fp);
    expect(fingerprintRenewalRequest({ ...base, paymentMethodNote: 'upi' })).not.toBe(fp);
    expect(fingerprintRenewalRequest({ ...base, paymentIdempotencyKey: 'pk-2' })).not.toBe(fp);
    expect(fingerprintRenewalRequest({ ...base, deferredFeeApproved: true })).not.toBe(fp);
    expect(fingerprintRenewalRequest({ ...base, deferredFeeNote: 'Pay Friday' })).not.toBe(fp);
  });

  it('produces different fingerprints when reversal reason or paymentId changes', () => {
    const base = { paymentId: 'pay-1', reason: 'Wrong amount' };
    const fp = fingerprintReversalRequest(base);
    expect(fingerprintReversalRequest({ ...base, reason: '  Wrong amount  ' })).toBe(fp);
    expect(fingerprintReversalRequest({ ...base, paymentId: 'pay-2' })).not.toBe(fp);
    expect(fingerprintReversalRequest({ ...base, reason: 'Duplicate entry' })).not.toBe(fp);
  });
});
