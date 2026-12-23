-- Smart Gym Manager — Migration 007: Canonical Idempotency Request Fingerprints
-- Forward-only migration (Second Independent Audit — Section 5).
-- Persists SHA-256 canonical request fingerprints so reused idempotency keys on
-- payments, reversals, and renewals reject ANY changed material request field with HTTP 409,
-- while exact matching retries (including lost-response retries and concurrent identical
-- requests) safely replay the original committed result.

ALTER TABLE public.memberships
    ADD COLUMN IF NOT EXISTS request_fingerprint TEXT;

ALTER TABLE public.payment_records
    ADD COLUMN IF NOT EXISTS request_fingerprint TEXT;
