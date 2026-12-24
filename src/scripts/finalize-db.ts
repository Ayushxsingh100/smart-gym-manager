/**
 * Privileged Post-Migration Finalization Script (Third Independent Audit — Task 1).
 *
 * Uses setup-only DATABASE_URL_ADMIN (never exposed to runtime web app or worker) to:
 *   1. Explicitly revoke temporary CREATE on schema `public` from `sgm_definer` (and `PUBLIC`).
 *   2. Assert `has_schema_privilege('sgm_definer', 'public', 'CREATE')` is FALSE (fails loudly if not!).
 *   3. Assert all 6 roles (`sgm_definer`, `sgm_migrator`, `sgm_app`, `sgm_auth`, `sgm_worker`,
 *      `sgm_provision`) are strictly `NOSUPERUSER` and `NOBYPASSRLS`, and `sgm_definer` is `NOLOGIN`.
 *   4. Verify all 5 SECURITY DEFINER functions are owned by `sgm_definer` and PUBLIC lacks EXECUTE.
 *
 * Always run after `npm run db:bootstrap` and `npm run db:migrate`.
 * Safe and idempotent to run repeatedly.
 */
import { Pool } from 'pg';
import { buildPoolConfig } from '../lib/db';
import { loadEnvFile } from '../lib/env';

loadEnvFile();

async function main() {
  const adminUrl = process.env.DATABASE_URL_ADMIN;
  if (!adminUrl) {
    throw new Error('DATABASE_URL_ADMIN is required for post-migration finalization (setup-only).');
  }

  const pool = new Pool({ ...buildPoolConfig('admin', adminUrl), max: 1 });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Remove temporary CREATE privilege granted during db:bootstrap for ALTER FUNCTION ... OWNER TO
    await client.query('REVOKE CREATE ON SCHEMA public FROM sgm_definer');
    await client.query('REVOKE CREATE ON SCHEMA public FROM PUBLIC');

    // Assert removal actually succeeded
    const createCheck = await client.query(
      "SELECT pg_catalog.has_schema_privilege('sgm_definer', 'public', 'CREATE') AS can_create"
    );
    if (Boolean(createCheck.rows[0]?.can_create)) {
      throw new Error('Post-migration check failed: sgm_definer STILL has CREATE on schema public');
    }
    console.log('[finalize] Verified: sgm_definer does NOT have CREATE on schema public');

    // Assert all 6 roles stay NOSUPERUSER NOBYPASSRLS (and sgm_definer is NOLOGIN)
    const rolesRes = await client.query(
      `SELECT rolname, rolcanlogin, rolsuper, rolbypassrls
       FROM pg_catalog.pg_roles
       WHERE rolname IN ('sgm_definer', 'sgm_migrator', 'sgm_app', 'sgm_auth', 'sgm_worker', 'sgm_provision')
       ORDER BY rolname`
    );
    if (rolesRes.rowCount !== 6) {
      throw new Error(`Expected 6 Smart Gym roles, found ${rolesRes.rowCount}`);
    }
    for (const r of rolesRes.rows) {
      if (r.rolsuper) throw new Error(`Role ${r.rolname} must NOT be SUPERUSER`);
      if (r.rolbypassrls) throw new Error(`Role ${r.rolname} must NOT have BYPASSRLS`);
      if (r.rolname === 'sgm_definer' && r.rolcanlogin) {
        throw new Error('Role sgm_definer must remain NOLOGIN');
      }
    }
    console.log('[finalize] Verified: all 6 roles are NOSUPERUSER NOBYPASSRLS; sgm_definer is NOLOGIN');

    // Verify all 5 SECURITY DEFINER functions are owned by sgm_definer and not PUBLIC-executable
    const fnRes = await client.query(
      `SELECT p.proname, pg_catalog.pg_get_userbyid(p.proowner) AS owner_name,
              pg_catalog.has_function_privilege('public', p.oid, 'EXECUTE') AS public_exec
       FROM pg_catalog.pg_proc p
       JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'public'
         AND p.proname IN (
           'auth_lookup_user_by_email',
           'auth_lookup_session',
           'auth_lookup_action_token',
           'worker_list_gyms_for_scheduling',
           'worker_cleanup_expired_sessions'
         )
       ORDER BY p.proname`
    );
    if (fnRes.rowCount !== 5) {
      throw new Error(`Expected 5 SECURITY DEFINER functions, found ${fnRes.rowCount}`);
    }
    for (const fn of fnRes.rows) {
      if (fn.owner_name !== 'sgm_definer') {
        throw new Error(`Function ${fn.proname} must be owned by sgm_definer (found ${fn.owner_name})`);
      }
      if (fn.public_exec) {
        throw new Error(`Function ${fn.proname} must NOT be executable by PUBLIC`);
      }
    }
    console.log('[finalize] Verified: all 5 SECURITY DEFINER functions owned by sgm_definer, PUBLIC EXECUTE revoked');

    await client.query('COMMIT');
    console.log('[finalize] OK');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error('[finalize] Failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
