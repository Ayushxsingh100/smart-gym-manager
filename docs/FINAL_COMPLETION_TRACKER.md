# Smart Gym Manager V1.0 — Final Completion Tracker

- **Date:** 2026-12-22
- **Starting Commit:** `1baf43b` (branch `main`)
- **Expenditure:** **₹0**

| Task ID | Priority | Description | Related FR | Status | Evidence / Blocker |
|---|---|---|---|---|---|
| **FIN-01** | P0 | Fix `pg` DATE OID 1082 parser returning JS `Date` instead of `'YYYY-MM-DD'` | FR-08, FR-09, FR-17–FR-32 | FIXED | `src/lib/db.ts` (`types.setTypeParser(1082, (v) => v)`); verified by `tsc` + build |
| **FIN-02** | P0 | Fix `sgm_worker` RLS blocking `enqueueMissingDailyJobs` & `session_cleanup` | WF-1, WF-4 | FIXED | `db/migrations/004_worker_scheduling_and_grants.sql` + `src/automation/worker.ts` |
| **FIN-03** | P1 | Fix `/members/[memberId]` displaying `scheduled` period instead of active `currentMembership` | FR-09, FR-10, FR-15 | FIXED | `src/app/members/[memberId]/page.tsx` now displays both Current and Upcoming Scheduled cards |
| **FIN-04** | P1 | Reject empty CSV on `commitMemberCsvImport` | FR-11 | FIXED | `src/modules/members/service.ts` checks `preview.totalRows === 0` |
| **FIN-05** | P2 | Raise CSV member export limit safely (`5000`) while keeping list UI bounded (`500`) | FR-11 | FIXED | `src/modules/members/service.ts`, `src/app/api/v1/members/export/route.ts` |
| **FIN-06** | P2 | Remove duplicate logout button on `/setup` | FR-03 | FIXED | `src/app/setup/page.tsx` (single logout in `AppNav`) |
| **FIN-07** | P0 | Install PostgreSQL 15+ locally & configure `.env` | All DB FRs | MANUAL_ACTION_REQUIRED | Owner must run `OWNER_FINAL_CHECKLIST.md` Category A–C |
| **FIN-08** | P0 | Run migrations `001`–`004`, RLS/DB integration tests, E2E Scenarios 1–10 & backup restore drill | Gates 4–10, 15 | BLOCKED | Blocked by `FIN-07` |
| **FIN-09** | P1 | Verify `typecheck`, `test:unit`, `build` after final fixes | Gates 8, 11 | VERIFIED | `tsc` 0 errors, `43/43` unit tests PASS, `next build` PASS (35 routes/pages) |
| **FIN-10** | P1 | Evaluate residual advisories (`next@16`, `vitest@5`) & commercial hosting | Gate 13, 20 | MANUAL_ACTION_REQUIRED | See `OWNER_FINAL_CHECKLIST.md` Category E–F |
