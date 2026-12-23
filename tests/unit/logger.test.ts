import { describe, expect, it } from 'vitest';
import { redactValue } from '@/lib/logger';

describe('structured logger redaction', () => {
  it('redacts sensitive object keys recursively', () => {
    const out = redactValue({
      user: 'owner@gym.local',
      password: 'super-secret-password',
      nested: {
        token: 'opaque-token',
        DATABASE_URL_APP: 'postgresql://sgm_app:pw@host/db',
        safeCount: 3,
      },
    }) as Record<string, unknown>;

    expect(out.user).toBe('owner@gym.local');
    expect(out.password).toBe('[REDACTED]');
    const nested = out.nested as Record<string, unknown>;
    expect(nested.token).toBe('[REDACTED]');
    expect(nested.DATABASE_URL_APP).toBe('[REDACTED]');
    expect(nested.safeCount).toBe(3);
  });

  it('redacts passwords inside embedded postgres URLs', () => {
    const out = redactValue('Connection failed for postgresql://sgm_app:mySecret123@db.neon.tech/neondb');
    expect(out).toBe('Connection failed for postgresql://sgm_app:[REDACTED]@db.neon.tech/neondb');
  });

  it('redacts error messages safely', () => {
    const err = new Error('boom postgresql://postgres:topSecret@host:5432/db');
    const out = redactValue(err) as { name: string; message: string };
    expect(out.name).toBe('Error');
    expect(out.message).not.toContain('topSecret');
    expect(out.message).toContain('[REDACTED]');
  });
});
