import { describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { buildPoolConfig, resolvePoolMax, resolveSslConfig } from '@/lib/db';

function getDriverSsl(client: Client): unknown {
  return (client as unknown as { connectionParameters: { ssl: unknown } }).connectionParameters.ssl;
}

describe('provider-independent PostgreSQL TLS & pool config (driver-level)', () => {
  it('enforces verified TLS on actual pg.Client even with uselibpqcompat=true&sslmode=require', () => {
    const cfg = buildPoolConfig(
      'app',
      'postgresql://u:p@ep-cool.neon.tech/neondb?uselibpqcompat=true&sslmode=require',
      {}
    );
    const client = new Client(cfg);
    expect(getDriverSsl(client)).toEqual({ rejectUnauthorized: true });
  });

  it('enforces verified TLS on actual pg.Client for sslmode=require and verify-full', () => {
    for (const mode of ['require', 'verify-ca', 'verify-full']) {
      const cfg = buildPoolConfig('app', `postgresql://u:p@ep-cool.neon.tech/neondb?sslmode=${mode}`, {});
      const client = new Client(cfg);
      expect(getDriverSsl(client)).toEqual({ rejectUnauthorized: true });
    }
  });

  it('preserves custom CA certificates on actual pg.Client', () => {
    const fakeCa = '-----BEGIN CERTIFICATE-----\nTESTCA\n-----END CERTIFICATE-----';
    const cfg = buildPoolConfig('app', 'postgresql://u:p@oci-pg.example.com/gymniti?sslmode=verify-full', {
      DATABASE_SSL_CA: fakeCa,
    });
    const client = new Client(cfg);
    expect(getDriverSsl(client)).toEqual({ rejectUnauthorized: true, ca: fakeCa });
  });

  it('rejects insecure TLS disable on cloud/Netlify or remote production hosts', () => {
    expect(() =>
      buildPoolConfig('app', 'postgresql://u:p@ep-cool.neon.tech/neondb?sslmode=disable', {
        NETLIFY: 'true',
      })
    ).toThrow(/Insecure PostgreSQL TLS/);

    expect(() =>
      buildPoolConfig('app', 'postgresql://u:p@ep-cool.neon.tech/neondb?sslmode=require', {
        NETLIFY: 'true',
        DATABASE_SSL_REJECT_UNAUTHORIZED: 'false',
      })
    ).toThrow(/DATABASE_SSL_REJECT_UNAUTHORIZED=false is forbidden/);

    expect(() =>
      buildPoolConfig('app', 'postgresql://u:p@remote.example.com/gymniti', {
        NODE_ENV: 'production',
        DATABASE_SSL: 'false',
      })
    ).toThrow(/Insecure PostgreSQL TLS/);
  });

  it('allows explicit TLS disable on internal Docker / localhost networks', () => {
    const cfg = buildPoolConfig('app', 'postgresql://u:p@postgres:5432/smart_gym_manager', {
      NODE_ENV: 'production',
      DATABASE_SSL: 'false',
    });
    const client = new Client(cfg);
    expect(getDriverSsl(client)).toBe(false);
    expect(resolveSslConfig('postgresql://u:p@localhost:5432/db', { DATABASE_SSL: 'false' })).toBe(false);
  });

  it('uses smaller pool caps in serverless (Netlify) environments', () => {
    expect(resolvePoolMax('app', { NETLIFY: 'true' })).toBe(2);
    expect(resolvePoolMax('worker', { NETLIFY: 'true' })).toBe(1);
    expect(resolvePoolMax('app', {})).toBe(10);
    expect(resolvePoolMax('app', { DB_POOL_MAX_APP: '6' })).toBe(6);
  });
});
