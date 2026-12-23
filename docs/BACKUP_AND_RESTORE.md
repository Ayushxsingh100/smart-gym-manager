# Backup & Disaster Recovery Procedure (Final Targeted Remediation)

> **Critical Security Rules:**
> 1. **Never dump with a `NOBYPASSRLS` role:** All runtime and migration roles are strictly `NOBYPASSRLS` under `FORCE ROW LEVEL SECURITY`, so they would silently omit tenant rows. Use an **operator-only privileged backup connection** (`DATABASE_URL_ADMIN`, or a dedicated operator-only backup role with `BYPASSRLS` + `pg_read_all_data` — never exposed to Next.js or the background worker).
> 2. **Never discard ownership or privileges during backup/restore:** Do **NOT** pass `--no-owner` or `--no-privileges` to `pg_dump` or `pg_restore`. Doing so strips `sgm_definer` ownership of the 5 `SECURITY DEFINER` functions, strips column-level grants (`sessions` for `sgm_provision`, `gyms`/`users`/`sessions`/`password_action_tokens` for `sgm_definer`), strips `sgm_worker` `INSERT` on `follow_up_tasks`, and strips `REVOKE EXECUTE ... FROM PUBLIC`.

- **Cost:** ₹0 (PostgreSQL `pg_dump` / `pg_restore` + optional `age`/`gpg` encryption).
- **Execution status on this Windows machine:** **BLOCKED — NOT YET EXECUTED** (`psql`, `pg_dump`, `pg_restore`, and PostgreSQL 16 are not installed locally).

---

## 1. Full-Fidelity Backup (Preserves Schema Ownership, Function Ownership, Grants & RLS)

```powershell
# Operator-only privileged connection — NEVER commit .dump files or expose credentials
$env:DATABASE_URL_ADMIN="postgresql://postgres:<admin_pw>@localhost:5432/smart_gym_manager"
$stamp = Get-Date -Format 'yyyy-MM-dd'

# Full-fidelity custom-format backup (retains owners, GRANT/REVOKE, RLS policies, views, triggers, indexes)
pg_dump --format=custom --no-tablespaces --file="sgm_$stamp.dump" "$env:DATABASE_URL_ADMIN"
```

- **Note on roles:** `pg_dump` captures database-level objects, ownership, grants, and RLS policies referencing roles (`sgm_app`, `sgm_auth`, `sgm_worker`, `sgm_provision`, `sgm_migrator`, `sgm_definer`). Cluster-level role creation + passwords are reconstructed cleanly via `npm run db:bootstrap` (avoiding storing password hashes inside backup files).
- Encrypt off-host backups with `age` or `gpg`. Recommended retention: 30 daily + 12 monthly backups.

---

## 2. Full-Fidelity Restore Drill (Clean Disposable Database Only)

> **Safety:** Never restore into a live or unrelated database. Always restore into a newly created disposable database.

```powershell
# 1. Create clean disposable target database (drop only if recreating a prior drill DB)
psql -U postgres -c "DROP DATABASE IF EXISTS sgm_restore_test;"
psql -U postgres -c "CREATE DATABASE sgm_restore_test;"

# 2. Bootstrap the 6 least-privilege roles (NOSUPERUSER NOBYPASSRLS; sgm_definer NOLOGIN)
#    and btree_gist extension on the clean target DB
$env:DATABASE_URL_ADMIN="postgresql://postgres:<admin_pw>@localhost:5432/sgm_restore_test"
npm run db:bootstrap

# 3. Restore WITH ownership, privileges, RLS policies, views, triggers, and data intact
pg_restore --exit-on-error --no-tablespaces --dbname="$env:DATABASE_URL_ADMIN" "sgm_$stamp.dump"

# 4. Run privileged post-migration finalization to revoke temporary CREATE on schema public
#    from sgm_definer and assert role/function security invariants
npm run db:finalize
```

### Handling Emergency `--no-owner --no-privileges` Dumps (Fallback Only)
If you ever have to restore an older archive that was created with `--no-owner --no-privileges`, **do not put it into service** until all ownership, grants, and `FORCE RLS` policies are explicitly reconstructed (re-apply the role/grant/policy/definer DDL from migrations `002`–`008` via an operator review) and `npm run db:finalize` passes. Prefer full-fidelity dumps from Section 1 so reconstruction is unnecessary.

---

## 3. Mandatory Post-Restore Verification Checklist

Run every check below against `sgm_restore_test`:

### A. Structural, Security & Ledger SQL Verification
```powershell
# 1. All migration versions present (001 through 008)
psql -U postgres -d sgm_restore_test -c "SELECT version FROM schema_migrations ORDER BY version;"

# 2. Exact financial ledger totals (must match pre-backup query identically)
psql -U postgres -d sgm_restore_test -c "SELECT entry_type, COUNT(*), SUM(amount_paise) FROM payment_records GROUP BY entry_type ORDER BY entry_type;"
psql -U postgres -d sgm_restore_test -c "SELECT status, COUNT(*), SUM(amount_due_paise), SUM(amount_paid_paise) FROM fee_obligations GROUP BY status ORDER BY status;"

# 3. Role security attributes + sgm_definer CREATE revoked
psql -U postgres -d sgm_restore_test -c "SELECT rolname, rolcanlogin, rolsuper, rolbypassrls FROM pg_catalog.pg_roles WHERE rolname LIKE 'sgm_%' ORDER BY rolname;"
psql -U postgres -d sgm_restore_test -c "SELECT pg_catalog.has_schema_privilege('sgm_definer', 'public', 'CREATE') AS definer_can_create;"

# 4. FORCE RLS enabled on all tenant tables & security_invoker on v_memberships_effective
psql -U postgres -d sgm_restore_test -c "SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relname IN ('gyms','users','sessions','password_action_tokens','membership_plans','members','memberships','fee_obligations','payment_records','follow_up_tasks','daily_business_summaries','audit_logs','integration_entity_mappings') ORDER BY c.relname;"
psql -U postgres -d sgm_restore_test -c "SELECT relname, reloptions FROM pg_catalog.pg_class WHERE relname = 'v_memberships_effective';"

# 5. Column-level session grants for sgm_provision (token_hash MUST be false!)
psql -U postgres -d sgm_restore_test -c "SELECT has_column_privilege('sgm_provision','public.sessions','gym_id','SELECT') AS gym_id, has_column_privilege('sgm_provision','public.sessions','user_id','SELECT') AS user_id, has_column_privilege('sgm_provision','public.sessions','revoked_at','SELECT') AS revoked_at, has_column_privilege('sgm_provision','public.sessions','token_hash','SELECT') AS token_hash;"

# 6. SECURITY DEFINER function ownership & PUBLIC EXECUTE revoked
psql -U postgres -d sgm_restore_test -c "SELECT p.proname, pg_get_userbyid(p.proowner) AS owner, has_function_privilege('public', p.oid, 'EXECUTE') AS public_exec FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname IN ('auth_lookup_user_by_email','auth_lookup_session','auth_lookup_action_token','worker_list_gyms_for_scheduling','worker_cleanup_expired_sessions') ORDER BY p.proname;"
```

### B. Functional Smoke Checks Against `sgm_restore_test`
1. **Owner login:** Sign in with a restored synthetic owner account via `/login` (`sgm_auth` lookup succeeds).
2. **Password reset:** Issue an `operator_reset` token, submit via `/reset-password`, confirm active session is revoked (`401` on `/api/v1/auth/me`) and new password works.
3. **Tenant isolation:** Confirm `sgm_app` returns `0` rows on `members` when `app.current_gym_id` is unset, and Gym A cannot read or mutate Gym B's member ID (`404`).
4. **Worker scheduling:** Confirm `sgm_worker` can execute `SELECT id, timezone FROM public.worker_list_gyms_for_scheduling();` and receives restored gyms.
5. **Cleanup:** Drop `sgm_restore_test` after verification completes (`DROP DATABASE sgm_restore_test;`).
