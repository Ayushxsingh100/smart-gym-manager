# Final Known Issues & Technical Debt

| ID | Severity | Area | Description | Status / Mitigation |
|---|---|---|---|---|
| **KI-01** | High (Blocker) | Environment | PostgreSQL 15+ is not installed on the development machine (`psql`, service, Docker absent). Migrations, live RLS/DB integration tests, E2E, screenshots, and backup/restore drill are blocked. | Owner installs PostgreSQL 16 via `winget` and runs `npm run db:migrate` + `npm run test:integration`. |
| **KI-02** | High (Transitive) | Dependencies | `postcss` high advisory bundled inside `next@15.5.31` (fix requires semver major `next@16.5.3`). | Mitigated in practice: app does not compile untrusted user CSS. Evaluate `next@16` upgrade post-DB verification. |
| **KI-03** | Critical (Dev-only) | Dependencies | `vitest@3.2.7` / `tinypool` critical advisories (fix requires semver major `vitest@5.1.2`). | Dev-only test runner; never shipped in production runtime. Evaluate `vitest@5` upgrade post-DB verification. |
| **KI-04** | Medium | Commercial Deployment | No single verified ₹0 always-on, commercial-TOS-compliant, backup-capable public host exists (Vercel Hobby prohibits commercial use; Render Free Postgres expires in 30d; Supabase Free pauses in 7d with 0-day backups). | Keep local during pilot; budget modest VPS/managed DB (~₹400–₹1,000/mo) with owner approval before paying customers. |
| **KI-05** | Low | Pagination | `listMembers`, `listFees`, and `listFollowUps` use `LIMIT 500` rather than cursor pagination. | Sufficient for single independent local gyms; add cursor pagination if any gym exceeds 500 active/historical rows. |
| **KI-06** | Low | Licensing | 14 optional transitive `@img/sharp-*` packages carry `LGPL-3.0-or-later` (unused by `/api/v1/gym/logo`). | Documented in `THIRD_PARTY_NOTICES.md`. |
