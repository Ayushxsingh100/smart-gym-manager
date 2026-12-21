# Zero-Cost Commercial Deployment Feasibility Report (Stage J)

> **Date:** 2026-12-22  
> **Research Basis:** Official provider documentation retrieved via web search (no accounts created, no cards entered, no public deployment performed).  
> **Verdict:** **NO single verified always-on, commercially compliant, backup-capable, zero-cost (₹0) stack exists for production paying gyms.** Keep Smart Gym Manager as a **working local product** during development; plan for low-cost paid hosting once paying commercial gyms are onboarded (requires explicit owner approval).

---

## 1. Provider-by-Provider Official Documentation Findings

| Provider | Free Tier Allowance | Key Constraint / Blocker for Smart Gym Manager | Commercial Use? |
|---|---|---|---|
| **Vercel (Hobby)** | Free web hosting + 100 legacy daily cron jobs (UTC, jittered) / Vercel Schedules beta (5,000 runs/mo) | **Terms of Service prohibit commercial use on Hobby plan** (strictly personal/non-commercial; business/client/revenue projects require Pro). | **NO** (TOS violation) |
| **Render (Free)** | Free web service (750 instance hrs/mo) + free Postgres (1 GB) | Web services **spin down after 15 min idle** (~50s cold start). **No free background workers.** Free PostgreSQL **expires 30 days after creation** (+14 day grace, then deleted). | Limited (DB expires!) |
| **Neon (Free)** | **1 GB Postgres storage/project**, 20 GB account total, 100 CU-hrs/mo, supports **`btree_gist`** & **RLS** | Strongest DB fit for *testing/pilot* (`btree_gist` & RLS supported, no 30-day hard expiry). Need to verify compute auto-suspend, PITR/backup window, and role privileges on live test account. | Verify TOS before commercial launch |
| **Supabase (Free)** | Free Postgres supporting **`btree_gist`** & RLS | **Auto-pauses after 7 days of low activity**; **0 days automatic backup retention** (no native daily backups or PITR on Free). | Verify TOS + no free backups |

---

## 2. Requirements Gap Against Smart Gym Manager V1

Every paying gym expects:
1. **Reliable daily 08:00 `Asia/Kolkata` automation** (no sleeping workers or missed-job blackouts).
2. **PostgreSQL 15+ with `btree_gist`, `NOBYPASSRLS` role (`sgm_app`), and `FORCE RLS`.**
3. **Automated encrypted daily backups with tested restore** (free tiers generally provide 0 days automatic backup retention).
4. **Commercial-use Terms of Service compliance** (Vercel Hobby explicitly disallows commercial SaaS).
5. **No surprise 30-day DB deletion** (Render Free Postgres deletes after 30+14 days).

---

## 3. Recommended Path Forward (Requires Owner Approval)

1. **Development & internal testing (NOW — ₹0):** Run locally against local PostgreSQL 15+ once installed by owner.
2. **Optional zero-cost non-commercial staging/demo (only if needed):** Neon Free DB (for `btree_gist` + RLS) with an owner-verified app host — **no real customer PII**.
3. **Commercial V1 production (when onboarding paying gyms):** Budget a modest single VPS or managed DB + app (~₹400–₹1,000/month INR) with always-on worker, automated encrypted `pg_dump` backups, TLS, and full commercial TOS compliance. Requires explicit product-owner budget approval.
