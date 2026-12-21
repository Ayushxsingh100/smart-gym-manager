# After Owner Setup — Resume Verification Prompt

*Paste this prompt once Categories A–C of `docs/OWNER_FINAL_CHECKLIST.md` are complete:*

```text
SMART GYM MANAGER V1.0 — LIVE VERIFICATION & ACCEPTANCE

I have completed Categories A, B, and C of docs/OWNER_FINAL_CHECKLIST.md:
- PostgreSQL 16 is installed locally.
- `smart_gym_manager` and `smart_gym_manager_test` are created.
- `.env` is configured with real local passwords (`INTEGRATION_ENABLED=false`).
- Role passwords have been applied.

Resume from the latest commit on `main`. Do NOT rebuild working modules.

Execute in order:
1. Run `npm run env:check` and confirm exit code 0.
2. Run `npm run db:migrate` against both `smart_gym_manager` and `smart_gym_manager_test`.
   Verify all 16 tables, `btree_gist`, `EXCLUDE` overlap guard, `FORCE RLS`,
   `v_memberships_effective` (`security_invoker=true`), and `worker_*` functions.
3. Run `npm run test:integration` using the restricted runtime roles and fix any
   real SQL, grant, RLS, concurrency, fencing, or financial defects found.
4. Run `npm run demo:seed -- --confirm-demo` against the dev DB, start `npm run dev`
   and `npx tsx src/worker-main.ts`, execute browser E2E Scenarios 1–10 on mobile
   (`360px`) and desktop viewports, and capture actual screenshots.
5. Run the disposable `pg_dump` / `pg_restore` drill (Scenario 10) and verify
   matching table counts, memberships, and payment totals.
6. Re-run `npm run typecheck`, `npm run test:unit`, `npm run build`, and
   `npm audit --omit=dev`.
7. Update `docs/FINAL_COMPLETION_TRACKER.md`, `docs/FINAL_PRODUCT_COMPLETION_REPORT.md`,
   and `docs/RELEASE_CHECKLIST.md` with actual evidence.
8. Commit cleanly and STOP for final independent reviewer sign-off.
```
