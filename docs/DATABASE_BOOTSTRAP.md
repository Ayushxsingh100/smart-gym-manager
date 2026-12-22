# Reproducible Database Bootstrap Procedure (Fix 3)

Smart Gym Manager strictly separates **setup-only privileged credentials** from **runtime least-privilege roles**. Never expose `DATABASE_URL_ADMIN` or `DATABASE_URL_MIGRATOR` to the production Next.js web application.

## Role Separation
- **`DATABASE_URL_ADMIN` (setup-only):** Used **once** per database by `npm run db:bootstrap` to create roles, assign passwords, grant `CONNECT`/`CREATE`, and enable `btree_gist`.
- **`sgm_migrator` (migration-only):** Runs `db/migrations/*.sql` (`001`–`005`).
  > **Important PostgreSQL RLS note:** Because `002_roles_and_rls.sql` enables `FORCE ROW LEVEL SECURITY`, narrow `SECURITY DEFINER` lookup functions (`auth_lookup_*`, `worker_list_gyms_for_scheduling`, `worker_cleanup_expired_sessions`) must be owned by a role permitted to read the underlying tables under `FORCE RLS` (for example, when bootstrapped by `postgres` superuser, or an explicit `BYPASSRLS` non-runtime owner). **All 4 runtime roles (`sgm_app`, `sgm_auth`, `sgm_worker`, `sgm_provision`) ALWAYS remain `NOSUPERUSER NOBYPASSRLS`.**
- **`sgm_app`:** Web runtime (strictly subject to RLS).
- **`sgm_auth`:** Pre-tenant auth lookup functions + `login_rate_limits` only.
- **`sgm_worker`:** Background job queue + `follow_up_tasks` (`SELECT, INSERT, UPDATE`) + `memberships`/`daily_business_summaries` + narrow `worker_*` functions.
- **`sgm_provision`:** Operator CLI (`provision-gym.ts`, `seed-demo.ts`).

## Bootstrap Steps (Dev & Test Databases)
```powershell
# 1. Create isolated databases as postgres admin
psql -U postgres -c "CREATE DATABASE smart_gym_manager;"
psql -U postgres -c "CREATE DATABASE smart_gym_manager_test;"

# 2. Configure .env (copy from .env.example) and .env.test (copy from .env.test.example)
# 3. Bootstrap roles & passwords (dev)
$env:DATABASE_URL_ADMIN="postgresql://postgres:<admin_pw>@localhost:5432/smart_gym_manager"
$env:SGM_MIGRATOR_PASSWORD="<pw>"
$env:SGM_APP_PASSWORD="<pw>"
$env:SGM_AUTH_PASSWORD="<pw>"
$env:SGM_WORKER_PASSWORD="<pw>"
$env:SGM_PROVISION_PASSWORD="<pw>"
npm run db:bootstrap

# 4. Run migrations 001–005 (dev)
npm run db:migrate

# 5. Repeat bootstrap + migrate for test DB
$env:SGM_ENV_FILE=".env.test"
$env:DATABASE_URL_ADMIN="postgresql://postgres:<admin_pw>@localhost:5432/smart_gym_manager_test"
npm run db:bootstrap
npm run db:migrate
```
