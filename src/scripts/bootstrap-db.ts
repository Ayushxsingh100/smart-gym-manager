/**
 * Database Bootstrap Script (Fix 3 — Reproducible setup separating admin credentials).
 *
 * Uses setup-only DATABASE_URL_ADMIN (never exposed to runtime web app!) to:
 *   1. Create least-privilege role sgm_migrator (if missing)
 *   2. Create sgm_app, sgm_auth, sgm_worker, sgm_provision (if missing)
 *   3. Set role passwords from env vars (SGM_MIGRATOR_PASSWORD, etc.) without logging them
 *   4. Grant DDL ownership/CREATE on public schema strictly to sgm_migrator
 *
 * Usage:
 *   DATABASE_URL_ADMIN=postgresql://postgres:...@localhost:5432/smart_gym_manager \
 *   SGM_MIGRATOR_PASSWORD=... SGM_APP_PASSWORD=... SGM_AUTH_PASSWORD=... \
 *   SGM_WORKER_PASSWORD=... SGM_PROVISION_PASSWORD=... \
 *   npm run db:bootstrap
 */
import { Pool } from 'pg';
import { loadEnvFile } from '../lib/env';

loadEnvFile();

const ROLES = [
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

  const pool = new Pool({ connectionString: adminUrl, max: 1 });
  const client = await pool.connect();
  try {
    const dbRes = await client.query('SELECT current_database() AS db');
    const dbName = String(dbRes.rows[0]!.db);
    console.log(`[bootstrap] Connected to database: ${dbName}`);

    // Create roles safely if absent (never superuser, never BYPASSRLS)
    for (const r of ROLES) {
      const exists = await client.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [r.name]);
      if (!exists.rowCount) {
        await client.query(
          `CREATE ROLE ${r.name} LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT`
        );
        console.log(`[bootstrap] Created role ${r.name}`);
      } else {
        console.log(`[bootstrap] Role ${r.name} already exists`);
      }

      const pw = process.env[r.pwEnv];
      if (pw && !pw.includes('CHANGE_ME')) {
        // Safely quote password via format('%L') through server function
        const quoted = await client.query('SELECT format(\'ALTER ROLE %I WITH PASSWORD %L\', $1::text, $2::text) AS stmt', [
          r.name,
          pw,
        ]);
        await client.query(String(quoted.rows[0]!.stmt));
        console.log(`[bootstrap] Updated password for ${r.name} (value redacted)`);
      } else {
        console.log(`[bootstrap] Password unchanged for ${r.name} (${r.pwEnv} not set)`);
      }
    }

    // Grant sgm_migrator schema privileges for running migrations & owning SECURITY DEFINER functions
    await client.query('GRANT USAGE, CREATE ON SCHEMA public TO sgm_migrator');
    await client.query(`GRANT CONNECT ON DATABASE "${dbName.replace(/"/g, '""')}" TO sgm_migrator, sgm_app, sgm_auth, sgm_worker, sgm_provision`);
    await client.query('CREATE EXTENSION IF NOT EXISTS btree_gist');
    console.log('[bootstrap] Granted schema/connect privileges and ensured btree_gist extension');
    console.log('[bootstrap] Next step: run `npm run db:migrate` using DATABASE_URL_MIGRATOR.');
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error('[bootstrap] Failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
