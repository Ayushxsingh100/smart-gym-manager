# Security & Dependency Audit — Smart Gym Manager V1 (Third Audit Update)

> Internal engineering audit — **NOT** a formal security certification or third-party pentest.

- **`npm audit` / `npm audit --omit=dev`:** **`found 0 vulnerabilities`**.
- **Migration 006 Hardening:** `REVOKE`/`GRANT` execute **before** `ALTER FUNCTION ... OWNER TO sgm_definer`. Explicit privileged `npm run db:finalize` revokes `CREATE` on `public` from `sgm_definer` and `PUBLIC` and **fails loudly** unless `has_schema_privilege('sgm_definer', 'public', 'CREATE') === false`.
- **Financial Idempotency Under Lock Contention:** All 3 mutations (`recordManualPayment`, `reversePayment`, `renewMembership`) re-verify canonical SHA-256 `request_fingerprint` **after** acquiring `FOR UPDATE` row locks. Legacy `NULL` fingerprint rows fail closed with `ConflictError` (`HTTP 409`).
- **E2E Runtime Isolation:** `playwright.config.ts` overrides inherited shell DB URLs with `.env.test` before `webServer` starts, verifies all DB URLs end with `_test`, and passes only `DATABASE_URL_APP` and `DATABASE_URL_AUTH` to the web server.
- **Licenses (`package-lock.json`, 207 entries):** 0 GPL/AGPL/SSPL/BUSL/UNKNOWN; 14 optional `@img/sharp-*` (`LGPL-3.0-or-later`) documented in `THIRD_PARTY_NOTICES.md`.
