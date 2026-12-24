import { Pool, types, type PoolClient, type PoolConfig } from 'pg';

// Return PostgreSQL DATE columns (OID 1082) verbatim as 'YYYY-MM-DD'
// strings instead of JS Date objects in local timezone (prevents UTC off-by-one shifts).
types.setTypeParser(1082, (val: string) => val);

export type DbRoleName = 'app' | 'auth' | 'worker' | 'provision' | 'migrator';

const pools: Partial<Record<DbRoleName, Pool>> = {};

function getEnvKey(role: DbRoleName): string {
  switch (role) {
    case 'app':
      return 'DATABASE_URL_APP';
    case 'auth':
      return 'DATABASE_URL_AUTH';
    case 'worker':
      return 'DATABASE_URL_WORKER';
    case 'provision':
      return 'DATABASE_URL_PROVISION';
    case 'migrator':
      return 'DATABASE_URL_MIGRATOR';
  }
}

/**
 * Determines provider-independent TLS configuration for PostgreSQL connections.
 * Supports Neon, AWS RDS, OCI self-managed PostgreSQL, Docker, and localhost.
 */
export function resolveSslConfig(
  connectionString: string,
  env: Record<string, string | undefined> = process.env
): PoolConfig['ssl'] {
  const explicit = (env.DATABASE_SSL ?? '').trim().toLowerCase();
  if (explicit === 'false' || explicit === 'disable' || explicit === 'off') {
    return false;
  }

  let urlSslMode = '';
  try {
    const parsed = new URL(connectionString);
    urlSslMode = (parsed.searchParams.get('sslmode') ?? '').toLowerCase();
  } catch {
    // Ignore parse errors; caller validation will surface invalid DSNs safely
  }

  const shouldEnable =
    explicit === 'true' ||
    explicit === 'require' ||
    explicit === 'verify-full' ||
    urlSslMode === 'require' ||
    urlSslMode === 'verify-ca' ||
    urlSslMode === 'verify-full';

  if (!shouldEnable) {
    return undefined;
  }

  const ca = env.DATABASE_SSL_CA?.trim();
  // Fail-closed TLS: always verify server certificates by default (works with Neon, RDS, OCI Let's Encrypt).
  // Only disable verification if explicitly opted out via DATABASE_SSL_REJECT_UNAUTHORIZED=false.
  const allowInsecure = (env.DATABASE_SSL_REJECT_UNAUTHORIZED ?? '').trim().toLowerCase() === 'false';
  const rejectUnauthorized = !allowInsecure;

  return {
    rejectUnauthorized,
    ...(ca ? { ca } : {}),
  };
}

/**
 * Computes safe pool max size per role.
 * Serverless runtimes (e.g., Netlify Functions) default to smaller pools (max 2)
 * to avoid exhausting managed PostgreSQL / PgBouncer connections under concurrency.
 */
export function resolvePoolMax(
  role: DbRoleName,
  env: Record<string, string | undefined> = process.env
): number {
  const roleEnvMap: Record<DbRoleName, string> = {
    app: 'DB_POOL_MAX_APP',
    auth: 'DB_POOL_MAX_AUTH',
    worker: 'DB_POOL_MAX_WORKER',
    provision: 'DB_POOL_MAX_PROVISION',
    migrator: 'DB_POOL_MAX_MIGRATOR',
  };
  const override = Number.parseInt(env[roleEnvMap[role]] ?? '', 10);
  if (Number.isInteger(override) && override >= 1 && override <= 50) {
    return override;
  }
  const isServerless = env.NETLIFY === 'true' || env.SERVERLESS === 'true';
  if (isServerless) {
    return role === 'app' ? 2 : 1;
  }
  return role === 'app' ? 10 : 4;
}

export function buildPoolConfig(
  role: DbRoleName,
  connectionString: string,
  env: Record<string, string | undefined> = process.env
): PoolConfig {
  const ssl = resolveSslConfig(connectionString, env);
  return {
    connectionString,
    max: resolvePoolMax(role, env),
    idleTimeoutMillis: env.NETLIFY === 'true' ? 10_000 : 30_000,
    connectionTimeoutMillis: 8_000,
    ...(ssl !== undefined ? { ssl } : {}),
  };
}

export function getPool(role: DbRoleName): Pool {
  const existing = pools[role];
  if (existing) {
    return existing;
  }
  const envKey = getEnvKey(role);
  const connectionString = process.env[envKey];
  if (!connectionString) {
    throw new Error(`Missing required environment variable: ${envKey}`);
  }
  const pool = new Pool(buildPoolConfig(role, connectionString));
  pools[role] = pool;
  return pool;
}

/**
 * Executes a callback inside an explicit transaction with transaction-local
 * tenant context (`app.current_gym_id`) bound to the SAME checked-out client.
 * Compatible with PgBouncer / Neon transaction-mode pooling and prevents
 * pooled connection tenant-context leakage.
 */
export async function withTenantTx<T>(
  role: 'app' | 'worker' | 'provision',
  gymId: string,
  fn: (client: PoolClient) => Promise<T>
): Promise<T> {
  if (!gymId) {
    throw new Error('gymId is required for tenant-scoped database transaction');
  }
  const client = await getPool(role).connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.current_gym_id', $1, true)", [gymId]);
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

export async function closeAllPools(): Promise<void> {
  const closing = Object.values(pools)
    .filter((p): p is Pool => Boolean(p))
    .map((p) => p.end());
  await Promise.all(closing);
  for (const key of Object.keys(pools) as DbRoleName[]) {
    delete pools[key];
  }
}
