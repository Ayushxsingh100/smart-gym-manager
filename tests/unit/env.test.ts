import { describe, expect, it } from 'vitest';
import { assertSafeTestDatabaseUrl } from '@/lib/env';

describe('env safety guards (Fix 4)', () => {
  it('accepts database names ending with _test', () => {
    expect(() =>
      assertSafeTestDatabaseUrl('postgresql://u:p@localhost:5432/smart_gym_manager_test', 'TEST_URL')
    ).not.toThrow();
  });

  it('rejects non-test database names to protect real data', () => {
    const prev = process.env.ALLOW_TEST_DB;
    delete process.env.ALLOW_TEST_DB;
    try {
      expect(() =>
        assertSafeTestDatabaseUrl('postgresql://u:p@localhost:5432/smart_gym_manager', 'APP_URL')
      ).toThrow(/Refusing to run tests/i);
      expect(() =>
        assertSafeTestDatabaseUrl('postgresql://u:p@localhost:5432/production', 'APP_URL')
      ).toThrow(/Refusing to run tests/i);
    } finally {
      if (prev !== undefined) process.env.ALLOW_TEST_DB = prev;
    }
  });
});
