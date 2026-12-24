import { Pool, types, type PoolClient, type PoolConfig } from 'pg';

// Return PostgreSQL DATE columns (OID 1082) verbatim as 'YYYY-MM-DD'
// strings instead of JS Date objects in local timezone (prevents UTC off-by-one shifts).
types.setTypeParser(1082, (val: string) => val);

export type DbRoleName = 'app' | 'auth' | 'worker' | 'provision' | 'migrator' | 'admin';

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
    case 'admin':
      return 'DATABASE_URL_ADMIN';
  }
}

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

const SSL_PARAM_PATTERN = /^(ssl|sslmode|sslcert|sslkey|sslrootcert|sslcrl|uselibpqcompat)$/i;

/**
 * Explicitly parses a PostgreSQL DSN into structured fields without passing
 * `connectionString` to `pg` (so `pg-connection-string` can NEVER silently override
 * `ssl` via `ssl=false`, `ssl=0`, `uselibpqcompat=true`, duplicates, or URL-encoded keys).
 *
 * Preserves benign provider options (e.g., Neon `options=endpoint=...`, `application_name`).
 */
export function parsePostgresDsn(connectionString: string): {
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
  options?: string;
  application_name?: string;
  sslDisabledByUrl: boolean;
  sslRequestedByUrl: boolean;
} {
  let parsed: URL;
  try {
    parsed = new URL(connectionString);
  } catch {
    throw new Error('Invalid PostgreSQL connection URL format.');
  }
  if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
    throw new Error('Unsupported database URL protocol (expected postgres:// or postgresql://).');
  }

  let sslDisabledByUrl = false;
  let sslRequestedByUrl = false;
  let options: string | undefined;
  let application_name: string | undefined;

  for (const [rawKey, rawVal] of parsed.searchParams.entries()) {
    let key = rawKey;
    try {
      key = decodeURIComponent(rawKey);
    } catch {
      // keep rawKey
    }
    const lowerKey = key.trim().toLowerCase();
    const lowerVal = rawVal.trim().toLowerCase();

    if (SSL_PARAM_PATTERN.test(lowerKey)) {
      if (lowerKey === 'ssl' && (lowerVal === 'false' || lowerVal === '0' || lowerVal === 'no' || lowerVal === 'off')) {
        sslDisabledByUrl = true;
      } else if (lowerKey === 'sslmode' && lowerVal === 'disable') {
        sslDisabledByUrl = true;
      } else if (
        lowerKey === 'sslmode' &&
        (lowerVal === 'require' || lowerVal === 'verify-ca' || lowerVal === 'verify-full' || lowerVal === 'prefer')
      ) {
        sslRequestedByUrl = true;
      } else if (lowerKey === 'ssl' && (lowerVal === 'true' || lowerVal === '1' || lowerVal === 'yes' || lowerVal === 'on')) {
        sslRequestedByUrl = true;
      }
      continue;
    }

    if (lowerKey === 'options' && rawVal.trim()) {
      options = rawVal;
    } else if (lowerKey === 'application_name' && rawVal.trim()) {
      application_name = rawVal;
    }
  }

  const database = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));
  if (!database) {
    throw new Error('PostgreSQL connection URL is missing a database name.');
  }

  return {
    host: parsed.hostname,
    port: parsed.port ? Number.parseInt(parsed.port, 10) : 5432,
    database,
    user: decodeURIComponent(parsed.username),
    password: decodeURIComponent(parsed.password),
    ...(options ? { options } : {}),
    ...(application_name ? { application_name } : {}),
    sslDisabledByUrl,
    sslRequestedByUrl,
  };
}

/**
 * Determines provider-independent, fail-closed TLS configuration for PostgreSQL.
 * Supports Neon, AWS RDS, OCI self-managed PostgreSQL, Docker, and localhost.
 * Rejects ANY attempt to disable TLS or certificate verification on cloud/remote prod hosts.
 */
export function resolveSslConfig(
  connectionString: string,
  env: Record<string, string | undefined> = process.env
): PoolConfig['ssl'] {
  const dsn = parsePostgresDsn(connectionString);
  const explicit = (env.DATABASE_SSL ?? '').trim().toLowerCase();
  const allowInsecure = (env.DATABASE_SSL_REJECT_UNAUTHORIZED ?? '').trim().toLowerCase() === 'false';
  const isCloud = env.NETLIFY === 'true' || env.SERVERLESS === 'true';
  const isRemoteHost = Boolean(dsn.host && !isLocalHostname(dsn.host));

  const disablingTls =
    explicit === 'false' ||
    explicit === 'disable' ||
    explicit === 'off' ||
    dsn.sslDisabledByUrl;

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
    dsn.sslRequestedByUrl;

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
 * Serverless runtimes (e.g., Netlify Functions) default to smaller pools (max 2 app, 1 others)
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
    admin: 'DB_POOL_MAX_ADMIN',
  };
  const override = Number.parseInt(env[roleEnvMap[role]] ?? '', 10);
  if (Number.isInteger(override) && override >= 1 && override <= 50) {
    return override;
  }
  const isServerless = env.NETLIFY === 'true' || env.SERVERLESS === 'true';
  if (isServerless) {
    return role === 'app' ? 2 : 1;
  }
  return role === 'app' ? 10 : role === 'admin' ? 1 : 4;
}

/**
 * Builds an explicit PoolConfig WITHOUT `connectionString`, preventing `pg` from
 * re-parsing URL query parameters to override verified TLS settings.
 */
export function buildPoolConfig(
  role: DbRoleName,
  connectionString: string,
  env: Record<string, string | undefined> = process.env,
  overrides: { connectionTimeoutMillis?: number; statementTimeoutMs?: number; queryTimeoutMs?: number } = {}
): PoolConfig {
  const dsn = parsePostgresDsn(connectionString);
  const ssl = resolveSslConfig(connectionString, env);
  const isServerless = env.NETLIFY === 'true' || env.SERVERLESS === 'true';

  return {
    host: dsn.host,
    port: dsn.port,
    database: dsn.database,
    user: dsn.user,
    password: dsn.password,
    ...(dsn.options ? { options: dsn.options } : {}),
    ...(dsn.application_name ? { application_name: dsn.application_name } : {}),
    max: resolvePoolMax(role, env),
    idleTimeoutMillis: isServerless ? 10_000 : 30_000,
    connectionTimeoutMillis: overrides.connectionTimeoutMillis ?? (isServerless ? 5_000 : 8_000),
    ...(overrides.statementTimeoutMs ? { statement_timeout: overrides.statementTimeoutMs } : {}),
    ...(overrides.queryTimeoutMs ? { query_timeout: overrides.queryTimeoutMs } : {}),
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
