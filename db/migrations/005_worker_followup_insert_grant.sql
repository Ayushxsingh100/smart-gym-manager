-- Smart Gym Manager — Migration 005: Fix sgm_worker INSERT Privilege on follow_up_tasks
-- Forward-only corrective migration (Independent Audit Finding — Fix 1).
-- Grants the minimum necessary INSERT privilege on follow_up_tasks to sgm_worker
-- while strictly preserving FORCE ROW LEVEL SECURITY (no BYPASSRLS, no superuser).

GRANT INSERT ON follow_up_tasks TO sgm_worker;
