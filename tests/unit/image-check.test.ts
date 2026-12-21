import { describe, expect, it } from 'vitest';
import { MAX_LOGO_BYTES, validateLogoUpload } from '@/lib/image-check';

describe('image magic-byte validation', () => {
  it('accepts valid PNG magic bytes', () => {
    const png = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      Buffer.alloc(16, 0x00),
    ]);
    expect(validateLogoUpload(png, 'image/png').mimeType).toBe('image/png');
  });

  it('accepts valid JPEG magic bytes', () => {
    const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(16, 0x00)]);
    expect(validateLogoUpload(jpeg, 'image/jpeg').mimeType).toBe('image/jpeg');
  });

  it('rejects fake SVG disguised as image/png', () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    expect(() => validateLogoUpload(svg, 'image/png')).toThrow(/SVG/i);
  });

  it('rejects mismatched Content-Type header', () => {
    const png = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      Buffer.alloc(16, 0x00),
    ]);
    expect(() => validateLogoUpload(png, 'image/jpeg')).toThrow(/does not match/i);
  });

  it('rejects logos exceeding 256 KB', () => {
    const png = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      Buffer.alloc(MAX_LOGO_BYTES, 0x00),
    ]);
    expect(() => validateLogoUpload(png, 'image/png')).toThrow(/256 KB/i);
  });
});
