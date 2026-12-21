# Mission 3.0 Progress Tracker

- **Baseline Commit:** `c3de951` (branch `main`, clean tree)
- **PostgreSQL Status:** BLOCKED (not installed locally; owner install required)
- **Budget:** ₹0

| Task | Status | Notes |
|---|---|---|
| Baseline & static red-team review | In progress | Caught potential RLS bypass on `v_memberships_effective` (missing `security_invoker = true`) |
| Fix `v_memberships_effective` RLS (`security_invoker = true`) | Pending | Migration 003 + update 001 comment/safety |
| Safe repeatable demo seed script (`src/scripts/seed-demo.ts`) | Pending | 100% fictional Indian gym dataset |
| Mission 3.0 final deliverables & manuals | Pending | 8 required docs |
| Final `typecheck`, `test:unit`, `build`, commit & review zip | Pending | |
