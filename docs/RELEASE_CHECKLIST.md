# V1 Release Readiness Checklist

## Internal Code & Static Quality Gates
- [x] All 32 functional requirements (`FR-01`–`FR-32`) have backend APIs & frontend UI
- [x] All 4 native automation workflows implemented (no n8n)
- [x] `npm run typecheck` passes (0 errors)
- [x] `npm run test:unit` passes (10 test files, 43 tests after extended edge-case suite — verify below)
- [x] `npm run build` passes (all routes/pages build cleanly)
- [x] Direct runtime high vulnerability (`zod@3`) remediated to `zod` v4
- [x] Zero payment gateway / POS / paid API / live SmartDukaan / unofficial WhatsApp code
- [x] Bounded list queries (`LIMIT 500`) on members, fees, and follow-ups
- [x] `THIRD_PARTY_NOTICES.md`, `CHANGELOG.md`, quick-start, onboarding, demo script, backup docs created
- [x] Sanitized source review archive created locally

## Mandatory Gates Still Pending (Cannot Claim Production-Ready Until Checked)
- [ ] Local PostgreSQL 15+ installed by owner
- [ ] `npm run db:migrate` executed cleanly (`001_initial_schema.sql`, `002_roles_and_rls.sql`)
- [ ] `npm run test:integration` passes (RLS, pooled isolation, `EXCLUDE`, concurrency, reversals, fencing)
- [ ] Live browser E2E Scenarios 1–8 executed & mobile/desktop screenshots captured
- [ ] `pg_dump` / `pg_restore` drill verified against disposable DB
- [ ] Evaluate `next@16` / `vitest@5` major upgrades for remaining advisories
- [ ] Select commercial-TOS-compliant production hosting (approved by owner)
- [ ] Independent reviewer & product-owner final release sign-off
