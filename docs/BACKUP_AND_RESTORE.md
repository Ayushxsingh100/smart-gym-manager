# Backup & Disaster Recovery Procedure (Second Independent Audit Update)

> **Important Security Correction:** Earlier documentation referenced `DATABASE_URL_MIGRATOR` for `pg_dump`. Because all runtime and migration roles are strictly **`NOBYPASSRLS`** and tenant tables enforce **`FORCE ROW LEVEL SECURITY`**, a `NOBYPASSRLS` role **cannot** dump every tenant's rows!  
> Backups must run using an **operator-only backup connection** (e.g., `postgres` superuser locally, or a dedicated operator-only backup role with `BYPASSRLS` + `pg_read_all_data`, **never** exposed to Next.js or the background worker).

- **Cost:** ₹0 (PostgreSQL `pg_dump` / `pg_restore` + optional `age`/`gpg` encryption).
- **Execution status:** **NOT YET EXECUTED** in this workspace (PostgreSQL CLI tools are not installed locally).

## 1. Backup Command (Operator-Only Privileged Connection)
```powershell
# Use operator-only DATABASE_URL_ADMIN (or dedicated operator backup role) — NEVER commit .dump files
pg_dump --format=custom --no-owner --no-privileges --file="sgm_$(Get-Date -Format 'yyyy-MM-dd').dump" "$env:DATABASE_URL_ADMIN"
```
- Encrypt before off-host storage (`age` or `gpg`). Recommended retention: 30 daily + 12 monthly backups.

## 2. Restore Drill (Disposable Database Only)
```powershell
# 1. Create clean disposable restore target & bootstrap roles
psql -U postgres -c "CREATE DATABASE sgm_restore_test;"
$env:DATABASE_URL_ADMIN="postgresql://postgres:<admin_pw>@localhost:5432/sgm_restore_test"
npm run db:bootstrap

# 2. Restore schema + data into the disposable DB
pg_restore --clean --if-exists --no-owner --no-privileges --dbname=sgm_restore_test sgm_YYYY-MM-DD.dump

# 3. Verify all 16 tables, schema_migrations, RLS, and exact ledger totals
psql -U postgres -d sgm_restore_test -c "SELECT version FROM schema_migrations ORDER BY version;"
psql -U postgres -d sgm_restore_test -c "SELECT entry_type, COUNT(*), SUM(amount_paise) FROM payment_records GROUP BY entry_type;"
psql -U postgres -d sgm_restore_test -c "SELECT rolname, rolsuper, rolbypassrls FROM pg_roles WHERE rolname LIKE 'sgm_%' ORDER BY rolname;"
```
- Also verify application login using a restored synthetic account and confirm `sgm_app` still sees 0 rows without `app.current_gym_id` set.
- Never run `pg_restore --clean` against a live or unrelated database.
