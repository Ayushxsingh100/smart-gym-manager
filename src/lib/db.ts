import { Pool, types, type PoolClient } from 'pg';

// P0 fix: Return PostgreSQL DATE columns (OID 1082) verbatim as 'YYYY-MM-DD'
// strings instead of JS Date objects in local timezone (prevents String(d).slice(0,10)
// returning "Mon Dec 21" and prevents UTC off-by-one shifts).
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
  const pool = new Pool({
    connectionString,
    max: role === 'app' ? 10 : 4,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
  });
  pools[role] = pool;
  return pool;
}

/**
 * Executes a callback inside an explicit transaction with transaction-local
 * tenant context (`app.current_gym_id`) bound to the SAME checked-out client.
 * Prevents pooled connection tenant-context leakage.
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
