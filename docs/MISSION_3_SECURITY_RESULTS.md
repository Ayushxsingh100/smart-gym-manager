# Mission 3.0 — Security Red-Team Review Results

- **Date:** 2026-12-22
- **Method:** Authorized local static red-team review (no live PostgreSQL / no third-party targets).

## Findings
1. **[FIXED — P0 CRITICAL] `v_memberships_effective` RLS bypass risk (`M3-01`):** View lacked `WITH (security_invoker = true)`. Fixed in `001_initial_schema.sql` and forward-only `003_security_invoker_view.sql`.
2. **[PASS — Static] Hardcoded Windows paths:** Zero `C:\`, `E:\`, `c:/`, or `e:/` strings found in `src/` or `db/`.
3. **[PASS — Static] `SECURITY DEFINER` auth lookup functions:** `auth_lookup_user_by_email`, `auth_lookup_session`, and `auth_lookup_action_token` all set `search_path = public`, revoke from `PUBLIC`, and grant execute exclusively to `sgm_auth`.
4. **[PASS — Static] Concurrent token consumption:** `/api/v1/auth/setup-password` and `/api/v1/auth/reset-password` atomically execute `UPDATE ... WHERE used_at IS NULL AND expires_at > NOW()` and check `rowCount === 1`.
5. **[PASS — Static] Payment/renewal immutability & authority:** `trg_payment_records_immutable` blocks `UPDATE`/`DELETE`; `chk_v1_standalone_only`, `chk_v1_fee_standalone_authority`, and `chk_v1_payment_standalone_authority` enforce standalone authority at DB level.
6. **[PASS — Static] Zero secrets / `.env` committed:** `.env` gitignored; `.env.example` holds placeholders only.
7. **[OPEN — Tracked] Residual `npm audit` findings:** Runtime (`--omit=dev`): 1 moderate (`next@15.5.31`), 1 high transitive (`postcss` via `next`); 0 critical, 0 direct high (`zod` upgraded to v4). Dev-only: `vitest@3.2.7` / `tinypool` (crit).

*Not a third-party penetration test or production security certification.*
