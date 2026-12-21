-- Smart Gym Manager — Migration 003: Enforce security_invoker on v_memberships_effective
-- P0 Security Fix (Mission 3.0 red-team review):
-- In PostgreSQL 15+, views default to running with the view owner's permissions,
-- which could bypass Row-Level Security (RLS) when queried by sgm_app or sgm_worker.
-- Setting security_invoker = true ensures RLS policies on underlying tables
-- (memberships, gyms) are strictly enforced for the calling role.

ALTER VIEW v_memberships_effective SET (security_invoker = true);
