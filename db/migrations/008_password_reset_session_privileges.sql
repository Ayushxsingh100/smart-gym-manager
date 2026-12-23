-- Smart Gym Manager — Migration 008: Password Reset Session Revocation Privileges
-- Forward-only corrective migration (Final Targeted Remediation — Task 1).
--
-- Problem fixed:
--   POST /api/v1/auth/reset-password runs inside withTenantTx('provision', ...) and executes:
--     UPDATE sessions SET revoked_at = NOW()
--     WHERE gym_id = $1 AND user_id = $2 AND revoked_at IS NULL
--   Migration 002 granted UPDATE on public.sessions to sgm_provision without SELECT on the
--   WHERE-clause columns, causing PostgreSQL error 42501 (permission denied for table sessions)
--   during password reset.
--
-- Minimal least-privilege fix:
--   Grant column-level SELECT ONLY on (gym_id, user_id, revoked_at).
--   Does NOT grant access to token_hash or any other session column.
--   Preserves existing FORCE ROW LEVEL SECURITY and tenant isolation policies.

GRANT SELECT (gym_id, user_id, revoked_at)
ON public.sessions
TO sgm_provision;
