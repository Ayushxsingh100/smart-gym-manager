import { describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { verifyCsrfOrigin } from '@/modules/auth/csrf';

describe('CSRF Origin check', () => {
  it('allows safe GET requests without Origin', () => {
    const req = new NextRequest('http://localhost:3000/api/v1/gym', { method: 'GET' });
    expect(verifyCsrfOrigin(req)).toBe(true);
  });

  it('rejects POST without Origin header', () => {
    const req = new NextRequest('http://localhost:3000/api/v1/auth/login', { method: 'POST' });
    expect(verifyCsrfOrigin(req)).toBe(false);
  });

  it('rejects POST with mismatched Origin', () => {
    const req = new NextRequest('http://localhost:3000/api/v1/auth/login', {
      method: 'POST',
      headers: { origin: 'https://evil.example', host: 'localhost:3000' },
    });
    expect(verifyCsrfOrigin(req)).toBe(false);
  });

  it('allows POST with matching Origin and Host', () => {
    const req = new NextRequest('http://localhost:3000/api/v1/auth/login', {
      method: 'POST',
      headers: { origin: 'http://localhost:3000', host: 'localhost:3000' },
    });
    expect(verifyCsrfOrigin(req)).toBe(true);
  });
});
