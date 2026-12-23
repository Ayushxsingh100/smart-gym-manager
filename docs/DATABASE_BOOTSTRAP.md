# Reproducible Database Bootstrap Procedure (Second Independent Audit Update)

Smart Gym Manager strictly separates **setup-only privileged credentials** from **runtime least-privilege roles**. Never expose `DATABASE_URL_ADMIN` or `DATABASE_URL_MIGRATOR` to the production Next.js web application or worker.

## Role Architecture (Zero `BYPASSRLS` Anywhere)
- **`DATABASE_URL_ADMIN` (setup-only):** Used **once** per database by `npm run db:bootstrap` to create roles, assign passwords, grant `CONNECT`/`CREATE`, and ensure `btree_gist`.
- **`sgm_definer` (`NOLOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT`):** Dedicated non-login owner of the **5 narrow `SECURITY DEFINER` functions** (`auth_lookup_user_by_email`, `auth_lookup_session`, `auth_lookup_action_token`, `worker_list_gyms_for_scheduling`, `worker_cleanup_expired_sessions`). Holds **column-level SELECT grants** + explicit narrow RLS policies strictly `TO sgm_definer` on `gyms`, `users`, `sessions`, and `password_action_tokens` only. Zero access to members, memberships, fees, payments, follow-ups, reports, or audit logs.
- **`sgm_migrator` (`LOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT`):** Runs `db/migrations/*.sql` (`001`–`007`). Granted non-inherited `SET` membership in `sgm_definer` strictly so migration `006` can run `ALTER FUNCTION ... OWNER TO sgm_definer`.
- **`sgm_app`, `sgm_auth`, `sgm_worker`, `sgm_provision`:** All 4 runtime roles stay strictly **`LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT`**.

## Bootstrap & Migrate (Fresh Install or Upgrade Through `005`)
```powershell
# 1. Create isolated dev and test databases as postgres admin
psql -U postgres -c "CREATE DATABASE smart_gym_manager;"
psql -U postgres -c "CREATE DATABASE smart_gym_manager_test;"

# 2. Copy .env.example -> .env and .env.test.example -> .env.test, set real passwords
#    (including SGM_MIGRATOR_PASSWORD, SGM_APP_PASSWORD, SGM_AUTH_PASSWORD,
#     SGM_WORKER_PASSWORD, SGM_PROVISION_PASSWORD, and setup-only DATABASE_URL_ADMIN)

# 3. Bootstrap dev database and run migrations 001–007 as sgm_migrator
npm run db:bootstrap
npm run db:migrate

# 4. Bootstrap & migrate test database separately
$env:SGM_ENV_FILE=".env.test"
npm run db:bootstrap
npm run db:migrate
Remove-Item Env:SGM_ENV_FILE
```

## Verification Queries
```sql
SELECT rolname, rolcanlogin, rolsuper, rolbypassrls
FROM pg_roles
WHERE rolname IN ('sgm_definer', 'sgm_migrator', 'sgm_app', 'sgm_auth', 'sgm_worker', 'sgm_provision')
ORDER BY rolname;
-- Every single row must show rolsuper = f AND rolbypassrls = f; sgm_definer must show rolcanlogin = f.

SELECT version FROM schema_migrations ORDER BY version;
-- Expect 001_initial_schema.sql through 007_idempotency_fingerprints.sql.
```
