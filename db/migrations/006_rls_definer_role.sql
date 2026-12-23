-- Smart Gym Manager — Migration 006: Least-Privilege Non-Login RLS Definer Role
-- Forward-only corrective migration (Second Independent Audit — Section 3).
--
-- Problem fixed:
--   Bootstrap creates sgm_migrator with NOBYPASSRLS. Because tenant tables use
--   FORCE ROW LEVEL SECURITY, SECURITY DEFINER functions owned by sgm_migrator
--   returned 0 rows for pre-tenant auth lookups and worker gym scheduling.
--
-- Solution (zero BYPASSRLS anywhere, all 4 runtime roles stay NOSUPERUSER NOBYPASSRLS):
--   Transfer ownership of the 5 narrow SECURITY DEFINER functions to a dedicated
--   NOLOGIN, NOSUPERUSER, NOBYPASSRLS role (`sgm_definer`) with:
--     - Column-level SELECT grants ONLY on the exact needed columns
--     - Explicit RLS policies scoped strictly `TO sgm_definer`
--     - `SET search_path = pg_catalog, public` and schema-qualified SQL objects
--     - `REVOKE ALL FROM PUBLIC`, granted ONLY to `sgm_auth` / `sgm_worker`
--   Supports BOTH fresh installs (run by sgm_migrator after db:bootstrap) and
--   upgrades of databases already migrated through 005.

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'sgm_definer') THEN
        -- Fails cleanly only if run by non-CREATEROLE without running db:bootstrap first
        CREATE ROLE sgm_definer NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
    END IF;
END
$$;

-- Ensure sgm_definer cannot bypass RLS or log in even if pre-existing
-- (only altered if current user has CREATEROLE / superuser; db:bootstrap enforces this too)
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = current_user AND (rolsuper OR rolcreaterole)) THEN
        ALTER ROLE sgm_definer NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
    END IF;
END
$$;

-- Minimal schema & column-level table privileges for sgm_definer
GRANT USAGE ON SCHEMA public TO sgm_definer;

-- Temporarily allow CREATE on public only if needed for ALTER FUNCTION ... OWNER TO
-- (revoked immediately at the end of this migration).
DO $$
BEGIN
    IF NOT pg_catalog.has_schema_privilege('sgm_definer', 'public', 'CREATE') THEN
        BEGIN
            GRANT CREATE ON SCHEMA public TO sgm_definer;
        EXCEPTION WHEN insufficient_privilege THEN
            NULL;
        END;
    END IF;
END
$$;

REVOKE ALL ON TABLE public.gyms, public.users, public.sessions, public.password_action_tokens FROM sgm_definer;

GRANT SELECT (id, timezone) ON public.gyms TO sgm_definer;
GRANT SELECT (id, gym_id, email, full_name, password_hash, role, is_active, failed_login_count, locked_until)
    ON public.users TO sgm_definer;
GRANT SELECT (id, user_id, gym_id, token_hash, expires_at, revoked_at)
    ON public.sessions TO sgm_definer;
GRANT DELETE ON public.sessions TO sgm_definer;
GRANT SELECT (id, gym_id, user_id, purpose, token_hash, expires_at, used_at)
    ON public.password_action_tokens TO sgm_definer;

-- Explicit narrow permissive RLS policies scoped strictly TO sgm_definer
-- (existing tenant policies for sgm_app / sgm_auth / sgm_worker / sgm_provision are untouched)
DROP POLICY IF EXISTS gyms_definer_schedule_read ON public.gyms;
CREATE POLICY gyms_definer_schedule_read ON public.gyms
    FOR SELECT TO sgm_definer
    USING (true);

DROP POLICY IF EXISTS users_definer_auth_read ON public.users;
CREATE POLICY users_definer_auth_read ON public.users
    FOR SELECT TO sgm_definer
    USING (true);

DROP POLICY IF EXISTS sessions_definer_auth_read ON public.sessions;
CREATE POLICY sessions_definer_auth_read ON public.sessions
    FOR SELECT TO sgm_definer
    USING (true);

DROP POLICY IF EXISTS sessions_definer_expired_delete ON public.sessions;
CREATE POLICY sessions_definer_expired_delete ON public.sessions
    FOR DELETE TO sgm_definer
    USING (expires_at < pg_catalog.now());

DROP POLICY IF EXISTS pat_definer_auth_read ON public.password_action_tokens;
CREATE POLICY pat_definer_auth_read ON public.password_action_tokens
    FOR SELECT TO sgm_definer
    USING (used_at IS NULL AND expires_at > pg_catalog.now());

-- Recreate all 5 narrow SECURITY DEFINER functions with hardened search_path & schema-qualified objects
CREATE OR REPLACE FUNCTION public.auth_lookup_user_by_email(p_email TEXT)
RETURNS TABLE (
    id UUID,
    gym_id UUID,
    email TEXT,
    full_name TEXT,
    password_hash TEXT,
    role TEXT,
    is_active BOOLEAN,
    failed_login_count INTEGER,
    locked_until TIMESTAMPTZ
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
    SELECT u.id, u.gym_id, u.email, u.full_name, u.password_hash, u.role, u.is_active, u.failed_login_count, u.locked_until
    FROM public.users u
    WHERE pg_catalog.lower(u.email) = pg_catalog.lower(p_email)
    LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.auth_lookup_session(p_token_hash TEXT)
RETURNS TABLE (
    session_id UUID,
    user_id UUID,
    gym_id UUID,
    email TEXT,
    full_name TEXT,
    role TEXT,
    expires_at TIMESTAMPTZ,
    revoked_at TIMESTAMPTZ
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
    SELECT s.id, s.user_id, s.gym_id, u.email, u.full_name, u.role, s.expires_at, s.revoked_at
    FROM public.sessions s
    JOIN public.users u ON u.gym_id = s.gym_id AND u.id = s.user_id
    WHERE s.token_hash = p_token_hash
      AND s.revoked_at IS NULL
      AND s.expires_at > pg_catalog.now()
      AND u.is_active = TRUE
    LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.auth_lookup_action_token(p_token_hash TEXT, p_purpose TEXT)
RETURNS TABLE (
    token_id UUID,
    gym_id UUID,
    user_id UUID,
    purpose TEXT,
    expires_at TIMESTAMPTZ,
    used_at TIMESTAMPTZ
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
    SELECT t.id, t.gym_id, t.user_id, t.purpose, t.expires_at, t.used_at
    FROM public.password_action_tokens t
    WHERE t.token_hash = p_token_hash
      AND t.purpose = p_purpose
      AND t.used_at IS NULL
      AND t.expires_at > pg_catalog.now()
    LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.worker_list_gyms_for_scheduling()
RETURNS TABLE (id UUID, timezone TEXT)
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
    SELECT g.id, g.timezone FROM public.gyms g;
$$;

CREATE OR REPLACE FUNCTION public.worker_cleanup_expired_sessions()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    deleted_count INTEGER;
BEGIN
    DELETE FROM public.sessions WHERE expires_at < pg_catalog.now();
    GET DIAGNOSTICS deleted_count = ROW_COUNT;
    RETURN deleted_count;
END;
$$;

-- 1. Lock down EXECUTE strictly to the exact runtime caller role BEFORE transferring ownership
--    (sgm_migrator has NOINHERIT and loses ownership rights after ALTER FUNCTION ... OWNER TO).
REVOKE ALL ON FUNCTION public.auth_lookup_user_by_email(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.auth_lookup_session(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.auth_lookup_action_token(TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.worker_list_gyms_for_scheduling() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.worker_cleanup_expired_sessions() FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.auth_lookup_user_by_email(TEXT) TO sgm_auth;
GRANT EXECUTE ON FUNCTION public.auth_lookup_session(TEXT) TO sgm_auth;
GRANT EXECUTE ON FUNCTION public.auth_lookup_action_token(TEXT, TEXT) TO sgm_auth;
GRANT EXECUTE ON FUNCTION public.worker_list_gyms_for_scheduling() TO sgm_worker;
GRANT EXECUTE ON FUNCTION public.worker_cleanup_expired_sessions() TO sgm_worker;

-- 2. Transfer ownership strictly to non-login, NOBYPASSRLS sgm_definer
ALTER FUNCTION public.auth_lookup_user_by_email(TEXT) OWNER TO sgm_definer;
ALTER FUNCTION public.auth_lookup_session(TEXT) OWNER TO sgm_definer;
ALTER FUNCTION public.auth_lookup_action_token(TEXT, TEXT) OWNER TO sgm_definer;
ALTER FUNCTION public.worker_list_gyms_for_scheduling() OWNER TO sgm_definer;
ALTER FUNCTION public.worker_cleanup_expired_sessions() OWNER TO sgm_definer;

-- NOTE: Temporary CREATE privilege on schema public granted during db:bootstrap is
-- revoked explicitly by the privileged post-migration script `npm run db:finalize`
-- (using setup-only DATABASE_URL_ADMIN), which asserts has_schema_privilege = FALSE.
