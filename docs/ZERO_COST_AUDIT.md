# Zero-Cost & Commercial Licensing Audit — Smart Gym Manager (Phase 0.1)

> **Change E Compliance:** Strictly **₹0 development budget**. No dependencies are installed yet in Phase 0/0.1.

---

## 1. Zero-Cost Development vs. Verified Zero-Cost Public Deployment

| Stage | Cost Status | Details |
|---|---|---|
| **Local Development & Testing** | **Confirmed ₹0** | Uses permissive open-source libraries, built-in `node:crypto`, and local PostgreSQL 15+ (`btree_gist` bundled with PostgreSQL). |
| **Public Production Deployment** | **NOT Yet Verified (Q-06)** | Free tiers commonly impose sleeping apps/workers, ~500 MB DB caps, inactivity pauses, restricted backups, and commercial-use TOS exclusions. |

### Deployment Qualification Checkpoints (Q-06)
1. **Early Zero-Cost Feasibility Checkpoint** (end of Phase 1 / before heavy UI investment): evaluate candidate free-tier hosts for PostgreSQL 15+ (`btree_gist`, RLS, `NOBYPASSRLS` role support), 08:00 IST execution reliability, backups, and commercial TOS.
2. **Final Pre-Deployment Release Gate** (after Phase 5 / before onboarding paying gyms): verify TLS, encrypted backups + restore drill, monitoring, and explicit product-owner approval if any paid host/domain is needed.

---

## 2. Proposed Dependencies & Licensing (Phase 1 Lockfile Audit Required)

| Package | Role | Expected License | Commercial Use | Dev Cost |
|---|---|---|---|---|
| `next` | Web framework & route handlers | MIT | Yes | ₹0 |
| `react`, `react-dom` | UI library | MIT | Yes | ₹0 |
| `tailwindcss` | Mobile-first styling | MIT | Yes | ₹0 |
| `typescript` | Type system & compiler | Apache-2.0 | Yes | ₹0 |
| `pg` | PostgreSQL driver | MIT | Yes | ₹0 |
| `zod` | Schema validation | MIT | Yes | ₹0 |
| `lucide-react` | Icons | ISC | Yes | ₹0 |
| `node:crypto` (built-in) | Async `scrypt`, SHA-256, UUIDs | Node.js MIT | Yes | ₹0 |
| PostgreSQL 15+ (`btree_gist`) | DB + RLS + exclusion + job queue | PostgreSQL License | Yes | ₹0 (local) |
| `vitest` (dev) | Unit & integration tests | MIT | Yes | ₹0 |
| `@playwright/test` (dev) | Mobile E2E tests | Apache-2.0 | Yes | ₹0 |
| `eslint` (dev) | Linting | MIT | Yes | ₹0 |
| `tsx` (dev) | TS scripts / worker | MIT | Yes | ₹0 |
| `prettier` (dev) | Formatting | MIT | Yes | ₹0 |

*Exact installed versions and transitive dependency license evidence (from `package-lock.json`) will be captured and committed during Phase 1.*

---

## 3. Prohibited Paid / Restricted Technologies
- n8n, payment gateways, POS integrations, paid AI APIs, local AI models, paid SMS/WhatsApp BSPs, unofficial WhatsApp bots, mandatory paid databases/Redis/object storage, and unapproved GPL/AGPL/SSPL/BUSL runtime dependencies.

## 4. Potential Future Costs (Require Explicit Owner Approval)
- Custom domain name.
- Always-on commercial hosting + managed PostgreSQL with automated encrypted backups once paying gyms onboard.
- Transactional email service (only if self-signup or email-based password reset is added post-V1).
