# Neon Managed PostgreSQL Setup Guide (₹0 Pilot)

> **Vendor Lock-In Rule:** GymNiti uses standard PostgreSQL 16 (`pg` driver, `btree_gist`, `FORCE RLS`). Zero Neon-proprietary SDKs or APIs are used anywhere in the application.

## 1. Create Free Project (No Credit Card Required)
1. Sign in at https://neon.tech and create a **Free** project.
2. Choose **PostgreSQL 16**.
3. Select the closest region to Indian customers (e.g., **Singapore `ap-southeast-1`** — verify available regions in Neon console).
4. Copy **both** connection strings from the dashboard:
   - **DIRECT** connection (NO `-pooler`): used for `db:bootstrap`, `db:migrate`, `db:finalize`, `db:verify`, `pg_dump`, and `pg_restore`.
   - **POOLED** connection (WITH `-pooler`, PgBouncer transaction mode): used for runtime `DATABASE_URL_APP`, `DATABASE_URL_AUTH`, `DATABASE_URL_PROVISION`, and `DATABASE_URL_WORKER`.

## 2. Bootstrap Least-Privilege Roles & Extensions
Neon's default project role (`neondb_owner`) has `CREATEROLE` and can create the 6 least-privilege roles (`sgm_definer`, `sgm_migrator`, `sgm_app`, `sgm_auth`, `sgm_worker`, `sgm_provision`) and enable `btree_gist`.

```powershell
# Use Neon DIRECT connection URL (never -pooler!)
$env:DATABASE_URL_ADMIN="postgresql://neondb_owner:<pw>@ep-xxxx.ap-southeast-1.aws.neon.tech/neondb?sslmode=require"
$env:SGM_MIGRATOR_PASSWORD="<strong-random-pw>"
$env:SGM_APP_PASSWORD="<strong-random-pw>"
$env:SGM_AUTH_PASSWORD="<strong-random-pw>"
$env:SGM_WORKER_PASSWORD="<strong-random-pw>"
$env:SGM_PROVISION_PASSWORD="<strong-random-pw>"

npm run db:bootstrap
```

*(Replace `ep-xxxx...` with your pooled host when setting runtime URLs in Netlify!)*

## 3. Apply Migrations (`001`–`008`), Finalize & Verify
```powershell
$env:DATABASE_URL_MIGRATOR="postgresql://sgm_migrator:<pw>@ep-xxxx.ap-southeast-1.aws.neon.tech/neondb?sslmode=require"
npm run db:migrate
npm run db:finalize
npm run db:verify
```

Expected output: `[verify-db] ALL CHECKS PASSED` (16 tables, 8 migrations, `FORCE RLS`, `security_invoker=true`, all 6 roles `NOSUPERUSER NOBYPASSRLS`, `sgm_definer` `CREATE` revoked, `sgm_provision` denied `token_hash`).

## 4. Connection Pooling & RLS Compatibility
- Neon's `-pooler` runs in **transaction mode**.
- GymNiti's `withTenantTx()` executes `BEGIN` → `SELECT set_config('app.current_gym_id', $1, true)` → queries → `COMMIT` on the **same checked-out client**, which is 100% safe under transaction-mode pooling.
- `DATABASE_URL_*` URLs containing `?sslmode=require` or `?sslmode=verify-full` automatically enable TLS in `src/lib/db.ts`.
- On Netlify (`NETLIFY=true`), `src/lib/db.ts` caps `max` connections to **`2`** (`app`) / **`1`** (`auth`, `worker`, `provision`) automatically.

## 5. Free-Tier Monitoring & Mandatory External Backups
- Check **Neon Console → Usage** weekly (keep CU-hours < 70/100, storage < 700 MB/1 GB, egress < 3.5/5 GB).
- Because Neon Free provides only **6-hour PITR** and no scheduled backups, run `scripts/backup-db.ps1` (or `scripts/backup-db.sh`) daily/weekly using the **DIRECT** `DATABASE_URL_ADMIN` URL and store encrypted archives off-host.
