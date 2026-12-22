import { describe, expect, it } from 'vitest';
import {
  getConfiguredScryptParams,
  hashPassword,
  resetConcurrencySemaphoreForTests,
  verifyPassword,
} from '@/modules/auth/password';

describe('async scrypt password hashing (Q-07)', () => {
  it('defaults away from weak N=16384,r=8,p=1', () => {
    const params = getConfiguredScryptParams();
    expect(params).toEqual({ N: 32768, r: 8, p: 3, keylen: 64 });
  });

  it('rejects explicitly configured weak N=16384,r=8,p=1', () => {
    const prevN = process.env.SCRYPT_N;
    const prevR = process.env.SCRYPT_R;
    const prevP = process.env.SCRYPT_P;
    process.env.SCRYPT_N = '16384';
    process.env.SCRYPT_R = '8';
    process.env.SCRYPT_P = '1';
    try {
      expect(() => getConfiguredScryptParams()).toThrow(/disallowed/i);
    } finally {
      if (prevN === undefined) delete process.env.SCRYPT_N; else process.env.SCRYPT_N = prevN;
      if (prevR === undefined) delete process.env.SCRYPT_R; else process.env.SCRYPT_R = prevR;
      if (prevP === undefined) delete process.env.SCRYPT_P; else process.env.SCRYPT_P = prevP;
    }
  });

  it('hashes and verifies with versioned scrypt format under bounded concurrency', async () => {
    resetConcurrencySemaphoreForTests(2);
    const encoded = await hashPassword('StrongGymOwner#2026', { N: 32768, r: 8, p: 3, keylen: 64 });
    expect(encoded.startsWith('scrypt$v=1$N=32768,r=8,p=3$')).toBe(true);
    const [ok, wrong] = await Promise.all([
      verifyPassword('StrongGymOwner#2026', encoded),
      verifyPassword('WrongPassword#2026', encoded),
    ]);
    expect(ok).toBe(true);
    expect(wrong).toBe(false);
  }, 15_000);
});
