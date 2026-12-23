import crypto from 'node:crypto';
import { rupeesStringToPaise } from './money';

function normText(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
}

function normPaise(rupees: string | null | undefined): string {
  if (rupees === null || rupees === undefined || rupees.trim() === '') return '0';
  return rupeesStringToPaise(rupees).toString(10);
}

function sha256Canonical(payload: Record<string, string | boolean | null>): string {
  const keys = Object.keys(payload).sort();
  const ordered: Record<string, string | boolean | null> = {};
  for (const k of keys) {
    ordered[k] = payload[k] ?? null;
  }
  return crypto.createHash('sha256').update(JSON.stringify(ordered), 'utf8').digest('hex');
}

export function fingerprintPaymentRequest(input: {
  feeId: string;
  amountRupees: string;
  paymentDate: string;
  paymentMethodNote?: string | null;
  referenceNote?: string | null;
}): string {
  return sha256Canonical({
    op: 'manual_payment',
    feeId: input.feeId,
    amountPaise: normPaise(input.amountRupees),
    paymentDate: input.paymentDate,
    paymentMethodNote: normText(input.paymentMethodNote),
    referenceNote: normText(input.referenceNote),
  });
}

export function fingerprintReversalRequest(input: {
  paymentId: string;
  reason: string;
}): string {
  return sha256Canonical({
    op: 'payment_reversal',
    paymentId: input.paymentId,
    reason: normText(input.reason),
  });
}

export function fingerprintRenewalRequest(input: {
  membershipId: string;
  planId: string;
  approvedStartDate?: string | null;
  paymentRupees?: string | null;
  paymentMethodNote?: string | null;
  paymentIdempotencyKey?: string | null;
  deferredFeeApproved?: boolean;
  deferredFeeNote?: string | null;
}): string {
  return sha256Canonical({
    op: 'membership_renewal',
    membershipId: input.membershipId,
    planId: input.planId,
    approvedStartDate: normText(input.approvedStartDate),
    paymentPaise: normPaise(input.paymentRupees),
    paymentMethodNote: normText(input.paymentMethodNote),
    paymentIdempotencyKey: normText(input.paymentIdempotencyKey),
    deferredFeeApproved: Boolean(input.deferredFeeApproved),
    deferredFeeNote: normText(input.deferredFeeNote),
  });
}
