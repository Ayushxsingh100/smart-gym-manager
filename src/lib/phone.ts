/**
 * Phone normalization helper (Q-05 approved decision):
 * - Valid Indian mobile numbers normalize to +91XXXXXXXXXX.
 * - Explicitly provided international numbers (+<country><digits>) are preserved.
 * - Ambiguous or invalid input is rejected.
 * - wa.me links use normalized digits without '+'.
 */

const INDIAN_MOBILE_RE = /^[6-9][0-9]{9}$/;
const E164_RE = /^\+[1-9][0-9]{7,14}$/;

export function normalizePhoneE164(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error('Phone number is required');
  }

  // Strip common visual separators (spaces, hyphens, parentheses)
  const compact = trimmed.replace(/[\s\-()]/g, '');

  // Explicit international format (+...)
  if (compact.startsWith('+')) {
    if (compact.startsWith('+91')) {
      const national = compact.slice(3);
      if (!INDIAN_MOBILE_RE.test(national)) {
        throw new Error(`Invalid Indian mobile number: ${raw}`);
      }
      return `+91${national}`;
    }
    if (!E164_RE.test(compact)) {
      throw new Error(`Invalid international phone number: ${raw}`);
    }
    return compact;
  }

  // Digits only (no explicit +)
  if (!/^[0-9]+$/.test(compact)) {
    throw new Error(`Phone number contains invalid characters: ${raw}`);
  }

  // 10-digit Indian mobile number
  if (compact.length === 10 && INDIAN_MOBILE_RE.test(compact)) {
    return `+91${compact}`;
  }

  // 11-digit Indian number with leading trunk 0
  if (compact.length === 11 && compact.startsWith('0') && INDIAN_MOBILE_RE.test(compact.slice(1))) {
    return `+91${compact.slice(1)}`;
  }

  // 12-digit Indian number starting with country code 91
  if (compact.length === 12 && compact.startsWith('91') && INDIAN_MOBILE_RE.test(compact.slice(2))) {
    return `+91${compact.slice(2)}`;
  }

  throw new Error(`Ambiguous or invalid phone number (use 10-digit Indian mobile or explicit +country code): ${raw}`);
}

/** Builds a safe manual WhatsApp deep link using normalized digits (no '+'). */
export function buildWhatsAppDeepLink(phoneE164: string, messageText: string): string {
  if (!E164_RE.test(phoneE164)) {
    throw new Error(`Phone number must be valid E.164 before creating WhatsApp link: ${phoneE164}`);
  }
  const digits = phoneE164.slice(1);
  return `https://wa.me/${digits}?text=${encodeURIComponent(messageText)}`;
}
