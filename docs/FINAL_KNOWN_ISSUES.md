# Final Known Issues & Open Items (Post-`6b9bb42` / `release/gymniti-v1`)

> Updated to reflect the remediated codebase (`6b9bb42` / `release/gymniti-v1`). Previously resolved items are listed separately at the bottom for audit continuity.

## Open Items Requiring Live Cloud / Owner Execution

| ID | Severity | Area | Description | Mitigation / Next Action |
|---|---|---|---|---|
| **KI-01** | High (Release Gate) | Cloud Staging Qualification | Live Neon Free (`neondb_owner`) compatibility for `db:bootstrap`, `db:migrate`, `db:finalize`, and `db:verify` has not yet been executed against a real managed Neon PostgreSQL 16 instance. | Follow [STAGING_QUALIFICATION_GUIDE.md](STAGING_QUALIFICATION_GUIDE.md). If Neon rejects any role/owner/grant step, report the exact PG error — never weaken RLS. |
| **KI-02** | High (Release Gate) | Local Tooling Gap | `psql`, `pg_dump`, `pg_restore`, `docker`, and `age` are not installed on the current Windows development machine. New PG regressions added in `6b9bb42` (`DB_POOL_MAX_WORKER=1`, lock-contention deadline cancellation, filtered-fee account-wide totals, `opening_balance` reversal), encrypted backup/restore drill, Docker smoke test, and E2E on `3c54097` need an environment with PG 16 + `age` + Docker. | Run in CI, a Linux/Docker box, or after installing PostgreSQL 16 client tools + `age`. |
| **KI-03** | Medium | Serverless Cold Starts | Netlify serverless functions use a default `connectionTimeoutMillis` of `5000ms` (`src/lib/db.ts`). Neon Free scales to zero when idle; first wake-up may occasionally approach or exceed 5s. | Measure actual cold-start latency during staging qualification and tune only if reproduced. |
| **KI-04** | Medium | Free-Tier Commercial Limits | Neon Free (short PITR, compute/storage caps) and Netlify Free (300 monthly credits, 1-day logs, 30s scheduled-function hard cap) are suitable for staging and a tiny pilot — not unbounded growth. | Monitor weekly usage and schedule off-host encrypted backups. Plan migration to Oracle Cloud Always Free / Docker + self-managed PostgreSQL before scaling ([ORACLE_CLOUD_MIGRATION_RUNBOOK.md](ORACLE_CLOUD_MIGRATION_RUNBOOK.md)). |
| **KI-05** | Low | Licensing | 14 optional transitive `@img/sharp-*` packages carry `LGPL-3.0-or-later` (unused by `/api/v1/gym/logo`). | Documented in `THIRD_PARTY_NOTICES.md` / `ZERO_COST_AUDIT.md`. |
| **KI-06** | Low | Legal / Privacy | DPDP Act 2023 privacy notice, member consent wording, and retention policy review remain pending before live customer onboarding. | Complete owner/legal review prior to storing real customer data. |

## Previously Resolved Items (Closed by `6b9bb42`)

- **Closed:** `postcss` / `next@15.5.31` high advisory → upgraded to `next@16.5.3` (`npm audit` & `npm audit --omit=dev`: **0 vulnerabilities**).
- **Closed:** `vitest@3.2.7` / `tinypool` critical dev advisory → upgraded to `vitest@5.1.2` (**0 vulnerabilities**).
- **Closed:** `LIMIT 500` cap distorting fee totals → replaced with authoritative server-side aggregates + pagination (`listFeesWithMeta` keeps account-wide totals separate from filtered counts).
- **Closed:** `DB_POOL_MAX_WORKER=1` connection exhaustion, unforwarded automation deadlines, `pg.Client` URL SSL overrides, CRLF backup/restore scripts, and `opening_balance` reversal totals → fixed in `6b9bb42`.
- **Closed:** Mobile horizontal overflow at `320`/`360`/`390`/`768`/`1280px` → fixed in `fb3f15f`.
- **Closed:** Ambiguous desktop E2E CSV preview selector → changed to `{ exact: true }` in `3c54097` (`release/gymniti-v1`).
