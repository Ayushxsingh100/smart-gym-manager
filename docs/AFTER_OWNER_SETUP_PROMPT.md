# After Owner Setup — Resume Verification Prompt

*Paste this prompt after completing Steps 1–4 of `docs/OWNER_FINAL_CHECKLIST.md`:*

```text
SMART GYM MANAGER V1.0 — POST-AUDIT LIVE VERIFICATION

I have installed PostgreSQL 16 locally, created
`smart_gym_manager` and `smart_gym_manager_test`,
configured `.env` and `.env.test` (`INTEGRATION_ENABLED=false`),
bootstrapped roles with `npm run db:bootstrap`, and applied
migrations 001–007 on both databases as `sgm_migrator`.

Resume from the latest commit on `main`. Do NOT rebuild working modules.

Execute in order:
1. Run `npm run env:check` and confirm exit code 0.
2. Verify all 6 roles (`sgm_definer`, `sgm_migrator`, `sgm_app`, `sgm_auth`,
   `sgm_worker`, `sgm_provision`) are `NOSUPERUSER NOBYPASSRLS`, and
   `sgm_definer` is `NOLOGIN`. Confirm `schema_migrations` lists 001–007.
3. Run `npm run test:integration` against `smart_gym_manager_test` and
   verify ALL tests pass (including sgm_definer lookup/cleanup, D-7..D+5
   worker replay, chained daily summary, snapshot protection, scheduler
   08:00 IST gates, failed-login rate limiting, canonical idempotency,
   concurrent identical retries, and archived-member consistency).
4. Run `npm run test:e2e` across mobile-360, mobile-390, tablet-768,
   and desktop-1280 viewports. Fix any selector/race/overflow issue.
5. Run the disposable `pg_dump` / `pg_restore` drill from
   `docs/BACKUP_AND_RESTORE.md` using operator-only privileged credentials
   and verify restored counts, totals, login, and RLS isolation.
6. Run `npm run typecheck`, `npm run test:unit`, `npm run build`,
   `npm audit`, and `npm audit --omit=dev`.
7. Update `docs/FINAL_RELEASE_QUALIFICATION.md` with actual evidence,
   commit cleanly, and report status.
```
