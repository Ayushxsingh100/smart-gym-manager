/**
 * Actual image content (magic-byte) validation for gym logos.
 * Never trusts client Content-Type header alone. Rejects SVG, HTML, and > 256 KB files.
 */

export const MAX_LOGO_BYTES = 262_144; // 256 KB

export type AllowedImageMime = 'image/png' | 'image/jpeg' | 'image/webp';

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPEG_MAGIC = Buffer.from([0xff, 0xd8, 0xff]);
const RIFF_MAGIC = Buffer.from('RIFF', 'ascii');
const WEBP_MAGIC = Buffer.from('WEBP', 'ascii');

export function detectAllowedImageMime(bytes: Buffer): AllowedImageMime | null {
  if (bytes.length < 12) {
    return null;
  }
  if (bytes.subarray(0, 8).equals(PNG_MAGIC)) {
    return 'image/png';
  }
  if (bytes.subarray(0, 3).equals(JPEG_MAGIC)) {
    return 'image/jpeg';
  }
  if (bytes.subarray(0, 4).equals(RIFF_MAGIC) && bytes.subarray(8, 12).equals(WEBP_MAGIC)) {
    return 'image/webp';
  }
  return null;
}

export function validateLogoUpload(bytes: Buffer, declaredMime?: string): { mimeType: AllowedImageMime; bytes: Buffer } {
  if (bytes.length === 0) {
    throw new Error('Logo file is empty');
  }
  if (bytes.length > MAX_LOGO_BYTES) {
    throw new Error(`Logo exceeds maximum allowed size of ${MAX_LOGO_BYTES} bytes (256 KB)`);
  }

  // Reject explicit SVG/HTML payloads immediately
  const headText = bytes.subarray(0, 256).toString('utf8').toLowerCase();
  if (headText.includes('<svg') || headText.includes('<html') || headText.includes('<!doctype')) {
    throw new Error('SVG and HTML files are not allowed for gym logos');
  }

  const detectedMime = detectAllowedImageMime(bytes);
  if (!detectedMime) {
    throw new Error('Unsupported or invalid image file (only real PNG, JPEG, or WEBP allowed)');
  }

  if (declaredMime && declaredMime !== detectedMime) {
    throw new Error(`Declared Content-Type (${declaredMime}) does not match actual image format (${detectedMime})`);
  }

  return { mimeType: detectedMime, bytes };
}
