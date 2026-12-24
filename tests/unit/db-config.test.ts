import { describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { buildPoolConfig, resolvePoolMax, resolveSslConfig } from '@/lib/db';

function getDriverSsl(client: Client): unknown {
  return (client as unknown as { connectionParameters: { ssl: unknown } }).connectionParameters.ssl;
}

describe('provider-independent PostgreSQL TLS & pool config (zero driver overrides)', () => {
  it('never passes raw connectionString to pg so URL params cannot override ssl', () => {
    const cfg = buildPoolConfig(
      'app',
      'postgresql://u:p@ep-cool.neon.tech/neondb?uselibpqcompat=true&sslmode=require&options=endpoint%3Dep-cool&application_name=gymniti',
      { NETLIFY: 'true' }
    );
    expect(cfg.connectionString).toBeUndefined();
    expect(cfg.host).toBe('ep-cool.neon.tech');
    expect(cfg.database).toBe('neondb');
    expect(cfg.options).toBe('endpoint=ep-cool');
    expect(cfg.application_name).toBe('gymniti');
    const client = new Client(cfg);
    expect(getDriverSsl(client)).toEqual({ rejectUnauthorized: true });
  });

  it('enforces verified TLS on pg.Client for ssl=true, sslmode=require, verify-ca, verify-full, and uselibpqcompat=true', () => {
    for (const query of [
      'ssl=true',
      'sslmode=require',
      'sslmode=verify-ca',
      'sslmode=verify-full',
      'uselibpqcompat=true&sslmode=require',
      'uselibpqcompat=true',
    ]) {
      const cfg = buildPoolConfig('app', `postgresql://u:p@remote.example/test?${query}`, {
        NETLIFY: 'true',
      });
      const client = new Client(cfg);
      expect(getDriverSsl(client), `Failed for ?${query}`).toEqual({ rejectUnauthorized: true });
    }
  });

  it('rejects ALL insecure TLS URL variants on cloud or remote production hosts', () => {
    const insecureUrls = [
      'postgresql://u:p@remote.example/test?ssl=false',
      'postgresql://u:p@remote.example/test?ssl=0',
      'postgresql://u:p@remote.example/test?sslmode=require&ssl=false',
      'postgresql://u:p@remote.example/test?sslmode=verify-full&sslmode=disable',
      'postgresql://u:p@remote.example/test?%73sl=false',
      'postgresql://u:p@remote.example/test?%73slmode=disable',
      'postgresql://u:p@remote.example/test?sslmode=disable',
    ];
    for (const url of insecureUrls) {
      expect(() => buildPoolConfig('app', url, { NETLIFY: 'true' }), `Should reject ${url}`).toThrow(
        /Insecure PostgreSQL TLS/
      );
      expect(
        () => buildPoolConfig('app', url, { NODE_ENV: 'production' }),
        `Should reject remote prod ${url}`
      ).toThrow(/Insecure PostgreSQL TLS/);
    }

    expect(() =>
      buildPoolConfig('app', 'postgresql://u:p@remote.example/test?sslmode=require', {
        NETLIFY: 'true',
        DATABASE_SSL_REJECT_UNAUTHORIZED: 'false',
      })
    ).toThrow(/DATABASE_SSL_REJECT_UNAUTHORIZED=false is forbidden/);
  });

  it('preserves custom CA certificates on actual pg.Client', () => {
    const fakeCa = '-----BEGIN CERTIFICATE-----\nTESTCA\n-----END CERTIFICATE-----';
    const cfg = buildPoolConfig('app', 'postgresql://u:p@oci-pg.example.com/gymniti?sslmode=verify-full', {
      DATABASE_SSL_CA: fakeCa,
    });
    const client = new Client(cfg);
    expect(getDriverSsl(client)).toEqual({ rejectUnauthorized: true, ca: fakeCa });
  });

  it('allows explicit TLS disable ONLY on local/docker internal networks', () => {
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
    expect(resolvePoolMax('admin', {})).toBe(1);
    expect(resolvePoolMax('app', { DB_POOL_MAX_APP: '6' })).toBe(6);
  });
});
