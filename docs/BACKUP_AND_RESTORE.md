# Backup & Disaster Recovery Procedure

- **Cost:** ₹0 (uses built-in PostgreSQL `pg_dump` / `pg_restore` + optional `age`/`gpg` encryption).
- **Execution status:** **NOT YET EXECUTED** (PostgreSQL CLI tools are not installed on this Windows machine).

## 1. Daily Backup Command
```powershell
pg_dump --format=custom --no-owner --file="sgm_$(Get-Date -Format 'yyyy-MM-dd').dump" "$env:DATABASE_URL_MIGRATOR"
```
- **Encrypt before off-host storage** using `age` or `gpg` (never store plaintext dumps in public buckets or commit `.dump` files to Git; `.dump` is gitignored).
- **Recommended retention:** 30 daily backups + 12 monthly backups.
- **Estimated size:** ~5–20 MB/year per 500-member local gym (structured text/integer rows + logo ≤ 256 KB).

## 2. Restore Drill (Disposable Database Only)
```powershell
psql -U postgres -c "CREATE DATABASE sgm_restore_test;"
pg_restore --clean --if-exists --dbname=sgm_restore_test sgm_YYYY-MM-DD.dump
# Verify table counts and financial ledger totals match source
psql -U postgres -d sgm_restore_test -c "SELECT table_name FROM information_schema.tables WHERE table_schema='public' ORDER BY 1;"
psql -U postgres -d sgm_restore_test -c "SELECT entry_type, COUNT(*), SUM(amount_paise) FROM payment_records GROUP BY entry_type;"
```
- Never run `pg_restore --clean` against an unrelated or live production database.
