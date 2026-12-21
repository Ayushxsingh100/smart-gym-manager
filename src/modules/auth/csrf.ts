import type { NextRequest } from 'next/server';

/**
 * CSRF protection for state-changing requests (POST, PATCH, PUT, DELETE):
 * Requires matching Origin header against Host / APP_BASE_URL.
 */
export function verifyCsrfOrigin(request: NextRequest): boolean {
  const method = request.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return true;
  }

  const origin = request.headers.get('origin');
  const host = request.headers.get('host');
  const baseUrl = process.env.APP_BASE_URL;

  if (!origin) {
    return false;
  }

  let originUrl: URL;
  try {
    originUrl = new URL(origin);
  } catch {
    return false;
  }

  if (baseUrl) {
    try {
      const expectedUrl = new URL(baseUrl);
      if (originUrl.origin === expectedUrl.origin) {
        return true;
      }
    } catch {
      // fall through to host check
    }
  }

  return Boolean(host && originUrl.host === host);
}
