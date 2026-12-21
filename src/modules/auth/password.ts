import crypto from 'node:crypto';

/**
 * Q-07 Approved Password Hashing:
 * - Asynchronous node:crypto scrypt (never scryptSync)
 * - OWASP-aligned parameters (NEVER default to N=16384,r=8,p=1)
 *   Default: N=32768, r=8, p=3 (~32 MiB per hash, ~3x CPU cost vs p=1)
 *   Configurable via env SCRYPT_N, SCRYPT_R, SCRYPT_P for target host calibration.
 * - Versioned hash string: scrypt$v=1$N=<N>,r=<r>,p=<p>$<salt_b64>$<hash_b64>
 * - Constant-time comparison via crypto.timingSafeEqual
 * - Bounded concurrency semaphore to prevent memory/CPU exhaustion DoS
 */

export interface ScryptParams {
  N: number;
  r: number;
  p: number;
  keylen: number;
}

const DEFAULT_KEYLEN = 64;
const SALT_BYTES = 16;

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const n = Number.parseInt(raw, 10);
  if (!Number.isInteger(n) || n <= 0) return fallback;
  return n;
}

export function getConfiguredScryptParams(): ScryptParams {
  const N = parsePositiveInt(process.env.SCRYPT_N, 32768);
  const r = parsePositiveInt(process.env.SCRYPT_R, 8);
  const p = parsePositiveInt(process.env.SCRYPT_P, 3);

  // Guard against accidental weak default N=16384, r=8, p=1
  if (N === 16384 && r === 8 && p === 1) {
    throw new Error('Weak scrypt default N=16384,r=8,p=1 is disallowed by Phase 0.1 policy');
  }
  return { N, r, p, keylen: DEFAULT_KEYLEN };
}

class AsyncSemaphore {
  private active = 0;
  private readonly queue: Array<() => void> = [];

  constructor(private readonly maxConcurrent: number) {
    if (maxConcurrent < 1) {
      throw new Error('Semaphore maxConcurrent must be >= 1');
    }
  }

  async acquire(): Promise<() => void> {
    if (this.active < this.maxConcurrent) {
      this.active += 1;
      return () => this.release();
    }
    return new Promise<() => void>((resolve) => {
      this.queue.push(() => {
        this.active += 1;
        resolve(() => this.release());
      });
    });
  }

  private release(): void {
    this.active -= 1;
    const next = this.queue.shift();
    if (next) {
      next();
    }
  }

  getActiveCount(): number {
    return this.active;
  }
}

let semaphoreInstance: AsyncSemaphore | null = null;
function getSemaphore(): AsyncSemaphore {
  if (!semaphoreInstance) {
    const max = parsePositiveInt(process.env.SCRYPT_MAX_CONCURRENCY, 2);
    semaphoreInstance = new AsyncSemaphore(max);
  }
  return semaphoreInstance;
}

export function resetConcurrencySemaphoreForTests(maxConcurrent: number): void {
  semaphoreInstance = new AsyncSemaphore(maxConcurrent);
}

function scryptAsync(password: string, salt: Buffer, params: ScryptParams): Promise<Buffer> {
  const maxmem = 128 * params.N * params.r * 2;
  return new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(
      password,
      salt,
      params.keylen,
      { N: params.N, r: params.r, p: params.p, maxmem },
      (err, derivedKey) => {
        if (err) return reject(err);
        resolve(derivedKey);
      }
    );
  });
}

export async function hashPassword(password: string, overrideParams?: ScryptParams): Promise<string> {
  const params = overrideParams ?? getConfiguredScryptParams();
  const salt = crypto.randomBytes(SALT_BYTES);
  const release = await getSemaphore().acquire();
  try {
    const hash = await scryptAsync(password, salt, params);
    return `scrypt$v=1$N=${params.N},r=${params.r},p=${params.p}$${salt.toString('base64')}$${hash.toString('base64')}`;
  } finally {
    release();
  }
}

export async function verifyPassword(password: string, encoded: string): Promise<boolean> {
  const parts = encoded.split('$');
  if (parts.length !== 5 || parts[0] !== 'scrypt' || parts[1] !== 'v=1') {
    return false;
  }
  const paramStr = parts[2]!;
  const match = /^N=(\d+),r=(\d+),p=(\d+)$/.exec(paramStr);
  if (!match) {
    return false;
  }
  const N = Number.parseInt(match[1]!, 10);
  const r = Number.parseInt(match[2]!, 10);
  const p = Number.parseInt(match[3]!, 10);
  const salt = Buffer.from(parts[3]!, 'base64');
  const expected = Buffer.from(parts[4]!, 'base64');
  if (salt.length < 16 || expected.length === 0) {
    return false;
  }

  const release = await getSemaphore().acquire();
  try {
    const derived = await scryptAsync(password, salt, { N, r, p, keylen: expected.length });
    if (derived.length !== expected.length) {
      return false;
    }
    return crypto.timingSafeEqual(derived, expected);
  } finally {
    release();
  }
}
