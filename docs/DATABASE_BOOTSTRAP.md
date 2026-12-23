# Reproducible Database Bootstrap & Finalization Procedure

Smart Gym Manager strictly separates **setup-only privileged credentials** (`DATABASE_URL_ADMIN`) from **runtime least-privilege roles** (`sgm_app`, `sgm_auth`, `sgm_worker`, `sgm_provision`).

## Fresh Install or Upgrade Through `005`
```powershell
# 1. Create isolated dev and test databases (as postgres admin)
psql -U postgres -c "CREATE DATABASE smart_gym_manager;"
psql -U postgres -c "CREATE DATABASE smart_gym_manager_test;"

# 2. Configure .env (from .env.example) and .env.test (from .env.test.example)
# 3. Bootstrap -> Migrate (001–007) -> Finalize (dev DB)
npm run db:bootstrap
npm run db:migrate
npm run db:finalize

# 4. Repeat for isolated test DB
$env:SGM_ENV_FILE=".env.test"
npm run db:bootstrap
npm run db:migrate
npm run db:finalize
Remove-Item Env:SGM_ENV_FILE
```

## What `npm run db:finalize` Verifies & Enforces
1. Runs `REVOKE CREATE ON SCHEMA public FROM sgm_definer;` and `FROM PUBLIC;`.
2. Asserts `has_schema_privilege('sgm_definer', 'public', 'CREATE')` is **`false`**.
3. Asserts all 6 roles (`sgm_definer`, `sgm_migrator`, `sgm_app`, `sgm_auth`, `sgm_worker`, `sgm_provision`) are `NOSUPERUSER NOBYPASSRLS`, and `sgm_definer` is `NOLOGIN`.
4. Asserts all 5 `SECURITY DEFINER` functions are owned by `sgm_definer` with `PUBLIC EXECUTE` revoked.

*Safe and idempotent to run after every bootstrap/migration cycle.*
