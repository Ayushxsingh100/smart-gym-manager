-- Smart Gym Manager — Migration 002: Least-Privilege Roles & Default-Deny RLS
-- Forward-only SQL migration. Run as superuser/migrator during DB bootstrap.
-- Replace role passwords via ALTER ROLE immediately after provisioning in each environment.

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sgm_app') THEN
        CREATE ROLE sgm_app LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sgm_auth') THEN
        CREATE ROLE sgm_auth LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sgm_worker') THEN
        CREATE ROLE sgm_worker LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sgm_provision') THEN
        CREATE ROLE sgm_provision LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
    END IF;
END
$$;

-- Helper function returning NULL when app.current_gym_id is unset/blank (fail-closed)
CREATE OR REPLACE FUNCTION current_gym_id()
RETURNS UUID LANGUAGE sql STABLE AS $$
    SELECT NULLIF(current_setting('app.current_gym_id', true), '')::uuid;
$$;

-- Enable & force default-deny RLS on all tenant-scoped tables
ALTER TABLE gyms ENABLE ROW LEVEL SECURITY;
ALTER TABLE gyms FORCE ROW LEVEL SECURITY;
CREATE POLICY gyms_tenant_isolation ON gyms
    USING (id = current_gym_id())
    WITH CHECK (id = current_gym_id());

DO $$
DECLARE
    t TEXT;
    tenant_tables TEXT[] := ARRAY[
        'users',
        'password_action_tokens',
        'sessions',
        'membership_plans',
        'members',
        'memberships',
        'fee_obligations',
        'payment_records',
        'follow_up_tasks',
        'daily_business_summaries',
        'audit_logs',
        'integration_entity_mappings'
    ];
BEGIN
    FOREACH t IN ARRAY tenant_tables LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
        EXECUTE format(
            'CREATE POLICY %I ON %I USING (gym_id = current_gym_id()) WITH CHECK (gym_id = current_gym_id())',
            t || '_tenant_isolation',
            t
        );
    END LOOP;
END
$$;

-- Minimal grants for sgm_app (runtime web role; strictly subject to RLS)
GRANT USAGE ON SCHEMA public TO sgm_app;
GRANT SELECT, INSERT, UPDATE ON
    gyms, users, sessions, membership_plans, members, memberships,
    fee_obligations, follow_up_tasks, daily_business_summaries, audit_logs
    TO sgm_app;
GRANT SELECT, INSERT ON payment_records TO sgm_app; -- append-only
GRANT SELECT ON v_memberships_effective TO sgm_app;
GRANT EXECUTE ON FUNCTION current_gym_id() TO sgm_app;

-- Minimal grants for sgm_auth (pre-tenant auth lookups via narrow SECURITY DEFINER functions only)
GRANT USAGE ON SCHEMA public TO sgm_auth;
GRANT SELECT, INSERT, UPDATE ON login_rate_limits TO sgm_auth;

CREATE OR REPLACE FUNCTION auth_lookup_user_by_email(p_email TEXT)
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
) LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
    SELECT u.id, u.gym_id, u.email, u.full_name, u.password_hash, u.role, u.is_active, u.failed_login_count, u.locked_until
    FROM users u
    WHERE lower(u.email) = lower(p_email)
    LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION auth_lookup_session(p_token_hash TEXT)
RETURNS TABLE (
    session_id UUID,
    user_id UUID,
    gym_id UUID,
    email TEXT,
    full_name TEXT,
    role TEXT,
    expires_at TIMESTAMPTZ,
    revoked_at TIMESTAMPTZ
) LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
    SELECT s.id, s.user_id, s.gym_id, u.email, u.full_name, u.role, s.expires_at, s.revoked_at
    FROM sessions s
    JOIN users u ON u.gym_id = s.gym_id AND u.id = s.user_id
    WHERE s.token_hash = p_token_hash
      AND s.revoked_at IS NULL
      AND s.expires_at > NOW()
      AND u.is_active = TRUE
    LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION auth_lookup_action_token(p_token_hash TEXT, p_purpose TEXT)
RETURNS TABLE (
    token_id UUID,
    gym_id UUID,
    user_id UUID,
    purpose TEXT,
    expires_at TIMESTAMPTZ,
    used_at TIMESTAMPTZ
) LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
    SELECT t.id, t.gym_id, t.user_id, t.purpose, t.expires_at, t.used_at
    FROM password_action_tokens t
    WHERE t.token_hash = p_token_hash
      AND t.purpose = p_purpose
      AND t.used_at IS NULL
      AND t.expires_at > NOW()
    LIMIT 1;
$$;

REVOKE ALL ON FUNCTION auth_lookup_user_by_email(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION auth_lookup_session(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION auth_lookup_action_token(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auth_lookup_user_by_email(TEXT) TO sgm_auth;
GRANT EXECUTE ON FUNCTION auth_lookup_session(TEXT) TO sgm_auth;
GRANT EXECUTE ON FUNCTION auth_lookup_action_token(TEXT, TEXT) TO sgm_auth;

-- Minimal grants for sgm_worker
GRANT USAGE ON SCHEMA public TO sgm_worker;
GRANT SELECT, INSERT, UPDATE ON background_jobs, job_execution_logs TO sgm_worker;
GRANT SELECT, UPDATE ON memberships, follow_up_tasks TO sgm_worker;
GRANT SELECT, INSERT, UPDATE ON daily_business_summaries TO sgm_worker;
GRANT SELECT ON gyms, members, fee_obligations, payment_records, v_memberships_effective TO sgm_worker;
GRANT INSERT ON audit_logs TO sgm_worker;
GRANT DELETE ON sessions TO sgm_worker;
GRANT EXECUTE ON FUNCTION current_gym_id() TO sgm_worker;

-- Minimal grants for sgm_provision (operator CLI)
GRANT USAGE ON SCHEMA public TO sgm_provision;
GRANT SELECT, INSERT, UPDATE ON gyms, users, password_action_tokens, audit_logs TO sgm_provision;
GRANT UPDATE ON sessions TO sgm_provision;
GRANT EXECUTE ON FUNCTION current_gym_id() TO sgm_provision;
