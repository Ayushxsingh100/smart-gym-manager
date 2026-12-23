# Security & Dependency Audit — Smart Gym Manager V1 (Updated 2026-12-23)

> Internal engineering audit — **NOT** a third-party penetration test or formal certification.

- **`npm audit`:** **`found 0 vulnerabilities`** (down from 5 at `db9b5d0`)
- **`npm audit --omit=dev`:** **`found 0 vulnerabilities`** (down from 2 at `db9b5d0`)
- **Remediation:** Upgraded `next` → `16.5.3` and `vitest` → `5.1.2` (zero blind `--force`).
- **Database RLS & Definer Hardening (`006_rls_definer_role.sql`):** All 6 roles (`sgm_definer`, `sgm_migrator`, `sgm_app`, `sgm_auth`, `sgm_worker`, `sgm_provision`) are strictly `NOSUPERUSER NOBYPASSRLS`. `sgm_definer` is `NOLOGIN` with column-level `SELECT` grants + explicit narrow RLS policies strictly on `gyms`, `users`, `sessions`, and `password_action_tokens`, `SET search_path = pg_catalog, public`, and schema-qualified table references.
- **Canonical Idempotency (`007_idempotency_fingerprints.sql`):** SHA-256 request fingerprints prevent reused idempotency keys from accepting mutated payment, reversal, or renewal payloads (`409 Conflict`).
- **License Scan (`package-lock.json`, 207 entries):** `MIT` (150), `Apache-2.0` (21), `MPL-2.0` (12), `ISC` (5), `0BSD` (2), `CC-BY-4.0` (1), `BlueOak-1.0.0` (1), `BSD-3-Clause` (1), optional `@img/sharp-*` (`LGPL-3.0-or-later`, 14). **0 GPL / AGPL / SSPL / BUSL / UNKNOWN.**
- **Backup Correction:** `docs/BACKUP_AND_RESTORE.md` uses operator-only privileged credentials (`DATABASE_URL_ADMIN` / dedicated backup role) rather than `NOBYPASSRLS` `sgm_migrator`.
