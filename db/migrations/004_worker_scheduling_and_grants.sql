-- Smart Gym Manager — Migration 004: Narrow SECURITY DEFINER Worker Functions
-- Fixes P0 RLS bug caught during final autonomous audit:
-- sgm_worker runs under FORCE ROW LEVEL SECURITY. Listing gyms to schedule daily
-- 08:00 IST jobs and deleting expired sessions across gyms require narrow
-- SECURITY DEFINER functions that return minimal non-PII data only.

CREATE OR REPLACE FUNCTION worker_list_gyms_for_scheduling()
RETURNS TABLE (id UUID, timezone TEXT)
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
    SELECT g.id, g.timezone FROM gyms g;
$$;

CREATE OR REPLACE FUNCTION worker_cleanup_expired_sessions()
RETURNS INTEGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    deleted_count INTEGER;
BEGIN
    DELETE FROM sessions WHERE expires_at < NOW();
    GET DIAGNOSTICS deleted_count = ROW_COUNT;
    RETURN deleted_count;
END;
$$;

REVOKE ALL ON FUNCTION worker_list_gyms_for_scheduling() FROM PUBLIC;
REVOKE ALL ON FUNCTION worker_cleanup_expired_sessions() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION worker_list_gyms_for_scheduling() TO sgm_worker;
GRANT EXECUTE ON FUNCTION worker_cleanup_expired_sessions() TO sgm_worker;
