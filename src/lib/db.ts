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

const SSL_QUERY_PARAMS = ['sslmode', 'uselibpqcompat', 'sslcert', 'sslkey', 'sslrootcert'] as const;

function isLocalHostname(hostname: string): boolean {
  const h = hostname.toLowerCase();
  return (
    h === 'localhost' ||
    h === '127.0.0.1' ||
    h === '::1' ||
    h === '[::1]' ||
    h === 'postgres' ||
    h === 'db' ||
    h.endsWith('.local') ||
    h.endsWith('.internal')
  );
}

/**
 * Strips SSL-related query parameters from a PostgreSQL connection URL so
 * `pg-connection-string` cannot silently override our explicit verified `ssl` config
 * (e.g., `?uselibpqcompat=true&sslmode=require` overriding `rejectUnauthorized: true`).
 */
export function stripSslQueryParams(connectionString: string): {
  sanitizedUrl: string;
  urlSslMode: string;
  urlUsesLibpqCompat: boolean;
  hostname: string;
} {
  let urlSslMode = '';
  let urlUsesLibpqCompat = false;
  let hostname = '';
  let sanitizedUrl = connectionString;

  try {
    const parsed = new URL(connectionString);
    hostname = parsed.hostname;
    urlSslMode = (parsed.searchParams.get('sslmode') ?? '').toLowerCase();
    urlUsesLibpqCompat = (parsed.searchParams.get('uselibpqcompat') ?? '').toLowerCase() === 'true';
    for (const key of SSL_QUERY_PARAMS) {
      parsed.searchParams.delete(key);
    }
    sanitizedUrl = parsed.toString();
  } catch {
    // Caller validation surfaces malformed DSNs safely without logging credentials
  }

  return { sanitizedUrl, urlSslMode, urlUsesLibpqCompat, hostname };
}

/**
 * Determines provider-independent, fail-closed TLS configuration for PostgreSQL.
 * Supports Neon, AWS RDS, OCI self-managed PostgreSQL, Docker, and localhost.
 * Rejects insecure TLS configurations on cloud deployments or remote hosts.
 */
export function resolveSslConfig(
  connectionString: string,
  env: Record<string, string | undefined> = process.env
): PoolConfig['ssl'] {
  const { urlSslMode, hostname } = stripSslQueryParams(connectionString);
  const explicit = (env.DATABASE_SSL ?? '').trim().toLowerCase();
  const allowInsecure = (env.DATABASE_SSL_REJECT_UNAUTHORIZED ?? '').trim().toLowerCase() === 'false';
  const isCloud = env.NETLIFY === 'true' || env.SERVERLESS === 'true';
  const isRemoteHost = Boolean(hostname && !isLocalHostname(hostname));

  // Reject explicit insecure TLS disable on cloud/serverless or remote production hosts
  const disablingTls =
    explicit === 'false' || explicit === 'disable' || explicit === 'off' || urlSslMode === 'disable';

  if (disablingTls) {
    if (isCloud || (env.NODE_ENV === 'production' && isRemoteHost)) {
      throw new Error('Insecure PostgreSQL TLS configuration is forbidden on cloud or remote production hosts.');
    }
    return false;
  }

  const shouldEnable =
    isCloud ||
    isRemoteHost ||
    explicit === 'true' ||
    explicit === 'require' ||
    explicit === 'verify-full' ||
    urlSslMode === 'require' ||
    urlSslMode === 'verify-ca' ||
    urlSslMode === 'verify-full' ||
    urlSslMode === 'prefer';

  if (!shouldEnable) {
    return undefined;
  }

  if (allowInsecure && (isCloud || (env.NODE_ENV === 'production' && isRemoteHost))) {
    throw new Error('DATABASE_SSL_REJECT_UNAUTHORIZED=false is forbidden on cloud or remote production hosts.');
  }

  const ca = env.DATABASE_SSL_CA?.trim();
  return {
    rejectUnauthorized: !allowInsecure,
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
  env: Record<string, string | undefined> = process.env,
  overrides: { connectionTimeoutMillis?: number; statementTimeoutMs?: number } = {}
): PoolConfig {
  const { sanitizedUrl } = stripSslQueryParams(connectionString);
  const ssl = resolveSslConfig(connectionString, env);
  return {
    connectionString: sanitizedUrl,
    max: resolvePoolMax(role, env),
    idleTimeoutMillis: env.NETLIFY === 'true' || env.SERVERLESS === 'true' ? 10_000 : 30_000,
    connectionTimeoutMillis: overrides.connectionTimeoutMillis ?? 8_000,
    ...(overrides.statementTimeoutMs ? { statement_timeout: overrides.statementTimeoutMs } : {}),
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
