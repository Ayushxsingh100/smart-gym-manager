/**
 * Database Bootstrap Script (Second Independent Audit — Section 3).
 *
 * Uses setup-only DATABASE_URL_ADMIN (never exposed to runtime web app!) to:
 *   1. Create dedicated non-login function-owner role `sgm_definer`
 *      (NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT)
 *   2. Create `sgm_migrator` (LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT)
 *      with membership in `sgm_definer` (non-inherited, SET allowed) so migration 006 can
 *      transfer SECURITY DEFINER function ownership without superuser at migration time.
 *   3. Create runtime roles `sgm_app`, `sgm_auth`, `sgm_worker`, `sgm_provision`
 *      (all strictly LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT).
 *   4. Set passwords from env vars without ever logging secret values.
 *   5. Grant CONNECT, schema privileges for `sgm_migrator`, and ensure `btree_gist`.
 *
 * Usage:
 *   npm run db:bootstrap
 */
import { Pool } from 'pg';
import { buildPoolConfig } from '../lib/db';
import { loadEnvFile } from '../lib/env';

loadEnvFile();

const LOGIN_ROLES = [
  { name: 'sgm_migrator', pwEnv: 'SGM_MIGRATOR_PASSWORD' },
  { name: 'sgm_app', pwEnv: 'SGM_APP_PASSWORD' },
  { name: 'sgm_auth', pwEnv: 'SGM_AUTH_PASSWORD' },
  { name: 'sgm_worker', pwEnv: 'SGM_WORKER_PASSWORD' },
  { name: 'sgm_provision', pwEnv: 'SGM_PROVISION_PASSWORD' },
] as const;

async function main() {
  const adminUrl = process.env.DATABASE_URL_ADMIN;
  if (!adminUrl) {
    throw new Error('DATABASE_URL_ADMIN is required for bootstrap (setup-only; never expose to web runtime).');
  }

  const pool = new Pool({ ...buildPoolConfig('admin', adminUrl), max: 1 });
  const client = await pool.connect();
  try {
    const dbRes = await client.query('SELECT current_database() AS db, current_setting(\'server_version_num\')::int AS ver');
    const dbName = String(dbRes.rows[0]!.db);
    const serverVer = Number(dbRes.rows[0]!.ver);
    console.log(`[bootstrap] Connected to database: ${dbName} (PG ${serverVer})`);

    // 1. Dedicated NOLOGIN, NOBYPASSRLS owner for narrow SECURITY DEFINER lookup/cleanup functions
    const defExists = await client.query("SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'sgm_definer'");
    if (!defExists.rowCount) {
      await client.query(
        'CREATE ROLE sgm_definer NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT'
      );
      console.log('[bootstrap] Created non-login role sgm_definer (NOBYPASSRLS)');
    } else {
      await client.query(
        'ALTER ROLE sgm_definer NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT'
      );
      console.log('[bootstrap] Verified non-login role sgm_definer (NOBYPASSRLS)');
    }

    // 2. Create/enforce least-privilege login roles (never superuser, never BYPASSRLS)
    for (const r of LOGIN_ROLES) {
      const exists = await client.query('SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = $1', [r.name]);
      if (!exists.rowCount) {
        await client.query(
          `CREATE ROLE ${r.name} LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT`
        );
        console.log(`[bootstrap] Created role ${r.name} (NOBYPASSRLS)`);
      } else {
        await client.query(
          `ALTER ROLE ${r.name} LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT`
        );
        console.log(`[bootstrap] Verified role ${r.name} (NOBYPASSRLS)`);
      }

      const pw = process.env[r.pwEnv];
      if (pw && !pw.includes('CHANGE_ME')) {
        const quoted = await client.query(
          "SELECT pg_catalog.format('ALTER ROLE %I WITH PASSWORD %L', $1::text, $2::text) AS stmt",
          [r.name, pw]
        );
        await client.query(String(quoted.rows[0]!.stmt));
        console.log(`[bootstrap] Updated password for ${r.name} (value redacted)`);
      } else {
        console.log(`[bootstrap] Password unchanged for ${r.name} (${r.pwEnv} not set)`);
      }
    }

    // 3. Allow sgm_migrator (NOINHERIT) to transfer SECURITY DEFINER function ownership to sgm_definer
    //    during migration 006. Runtime roles (app, auth, worker, provision) are NOT granted sgm_definer.
    if (serverVer >= 160000) {
      await client.query('GRANT sgm_definer TO sgm_migrator WITH INHERIT FALSE, SET TRUE');
    } else {
      await client.query('GRANT sgm_definer TO sgm_migrator');
    }
    console.log('[bootstrap] Granted non-inherited ownership transfer membership sgm_definer -> sgm_migrator');

    // 4. Schema & database privileges + btree_gist extension
    await client.query('GRANT USAGE, CREATE ON SCHEMA public TO sgm_migrator');
    await client.query('GRANT USAGE, CREATE ON SCHEMA public TO sgm_definer');
    await client.query(
      `GRANT CONNECT ON DATABASE "${dbName.replace(/"/g, '""')}" TO sgm_migrator, sgm_app, sgm_auth, sgm_worker, sgm_provision`
    );
    await client.query('CREATE EXTENSION IF NOT EXISTS btree_gist');

    console.log('[bootstrap] Granted schema/connect privileges and ensured btree_gist extension');
    console.log('[bootstrap] Next steps:');
    console.log('[bootstrap]   1. Run `npm run db:migrate` using DATABASE_URL_MIGRATOR.');
    console.log('[bootstrap]   2. Run `npm run db:finalize` using DATABASE_URL_ADMIN to revoke temporary CREATE from sgm_definer.');
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error('[bootstrap] Failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
