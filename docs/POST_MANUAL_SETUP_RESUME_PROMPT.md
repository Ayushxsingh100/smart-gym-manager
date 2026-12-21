# Post-Manual-Setup Resume Prompt

*Copy and paste this prompt to resume verification immediately after completing Category A in `docs/OWNER_MANUAL_ACTIONS.md`:*

```text
SMART GYM MANAGER — POST-MANUAL-SETUP VERIFICATION

I have installed PostgreSQL 16 locally, created
`smart_gym_manager` and `smart_gym_manager_test`,
configured `.env` with real local passwords, and
applied role passwords.

Resume from the latest commit on `main`.

Execute in order:
1. Run `npm run env:check` and verify OK.
2. Run `npm run db:migrate` against dev and test DBs.
   Verify all 16 tables, `btree_gist`, `EXCLUDE`
   overlap guard, `FORCE RLS`, and
   `v_memberships_effective` (`security_invoker=true`).
3. Run `npm run test:integration` and fix any real
   SQL/grant/RLS/concurrency defects discovered.
4. Run `npm run demo:seed -- --confirm-demo` against
   the dev DB, run the web app + `worker-main.ts`,
   and execute browser E2E Scenarios 1–8 on mobile
   (`360px`) and desktop viewports with screenshots.
5. Run the disposable `pg_dump` / `pg_restore` drill
   from `docs/BACKUP_AND_RESTORE.md`.
6. Re-run `npm run typecheck`, `npm run test:unit`,
   `npm run build`, and `npm audit --omit=dev`.
7. Update `docs/RELEASE_CHECKLIST.md` and produce
   the final live-verified acceptance report.
8. Commit cleanly and STOP for final reviewer sign-off.
```
