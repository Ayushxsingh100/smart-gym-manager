import { describe, expect, it } from 'vitest';
import { buildPoolConfig, resolvePoolMax, resolveSslConfig } from '@/lib/db';

describe('provider-independent PostgreSQL config', () => {
  it('enables verified TLS by default for sslmode=require and verify-full', () => {
    expect(resolveSslConfig('postgresql://u:p@ep-cool.neon.tech/db?sslmode=require', {})).toEqual({
      rejectUnauthorized: true,
    });
    expect(resolveSslConfig('postgresql://u:p@ep-cool.neon.tech/db?sslmode=verify-full', {})).toEqual({
      rejectUnauthorized: true,
    });
    expect(
      resolveSslConfig('postgresql://u:p@selfsigned.internal/db?sslmode=require', {
        DATABASE_SSL_REJECT_UNAUTHORIZED: 'false',
      })
    ).toEqual({
      rejectUnauthorized: false,
    });
  });

  it('allows explicit TLS disable for local/docker internal networks', () => {
    expect(resolveSslConfig('postgresql://u:p@postgres:5432/db?sslmode=require', { DATABASE_SSL: 'false' })).toBe(
      false
    );
  });

  it('uses smaller pool caps in serverless (Netlify) environments', () => {
    expect(resolvePoolMax('app', { NETLIFY: 'true' })).toBe(2);
    expect(resolvePoolMax('worker', { NETLIFY: 'true' })).toBe(1);
    expect(resolvePoolMax('app', {})).toBe(10);
    expect(resolvePoolMax('app', { DB_POOL_MAX_APP: '6' })).toBe(6);
  });

  it('builds complete pool config without mutating DSN', () => {
    const cfg = buildPoolConfig('app', 'postgresql://u:p@host:5432/db?sslmode=require', { NETLIFY: 'true' });
    expect(cfg.max).toBe(2);
    expect(cfg.idleTimeoutMillis).toBe(10_000);
    expect(cfg.ssl).toEqual({ rejectUnauthorized: true });
  });
});
