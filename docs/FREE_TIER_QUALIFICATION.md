# Free-Tier Qualification Report (Verified 2026-12-23)

- **Budget Target:** **₹0 / month** (strict zero-cost policy; no paid trials or billing commitments).
- **Verification Date:** `2026-12-23` (via official Neon, Netlify, and Oracle Cloud documentation).
- **Disclaimer:** Cloud providers may change free-tier limits without notice. Re-verify immediately before live customer onboarding.

---

## 1. Provider Comparison Matrix

| Criterion | Neon Free Plan | Netlify Free Plan (post Sept 4, 2025) | Oracle Cloud Always Free (OCI) |
|---|---|---|---|
| **Monthly Cost** | **₹0** (hard stop, no overages) | **₹0** (hard cap, pauses when exhausted) | **₹0** (within Always Free limits) |
| **Credit Card Required?** | **No** | **No** (no overage billing on Free) | **Yes** (identity verification; $0 if Always Free) |
| **Commercial Use Allowed?** | Early-stage/MVP permitted; no SLA | **Explicitly permitted** within credit limits | Permitted under Oracle Cloud Services Agreement |
| **Compute** | Autoscaling up to **2 CU** (~8 GB RAM); **100 CU-hours/project/month** | **300 credits/month** unified pool; compute = **10 credits/GB-hour** | **ARM A1 Flex:** up to **2 OCPUs & 12 GB RAM** + **2× AMD E2.1.Micro** (1 GB RAM ea.) |
| **Storage** | **1 GB / project** (20 GB account-wide) | Static/CDN included | **200 GB** combined boot/block volume + 10 GB Object Storage |
| **Network Egress** | **5 GB / project / month** | **20 credits / GB** (~15 GB max if spent only on bandwidth) | **10 TB / month** |
| **Build / Deploy Cost** | N/A | Prod deploy = **15 credits**; preview/rollback = **0**; build mins free | Self-managed Docker builds |
| **Request Cost** | PgBouncer up to 10k client conns | **2 credits / 10,000 web requests** | Unlimited (VM-bound) |
| **Function / Cron Limits** | Scale-to-zero after **5 min idle** | Sync/API: **60s**; Scheduled: **30s hard cap**; Background: **15 min** | Always-on Docker worker (`worker-main.ts`) |
| **Backups / History** | **6-hour PITR** (1 GB history), 1 manual snapshot; **no auto backups** | 1-day log retention | Up to **5 volume backups** + external `pg_dump` |
| **Inactivity / Reclamation** | Suspends after 5 min idle (auto-wakes) | Pauses if 300 credits exhausted | **Reclaimed after 7 days** if 95th-pctl CPU, net & mem (A1) ALL < 20% |
| **Key Technical Caveat** | PgBouncer `-pooler` is **transaction mode**; use DIRECT URL for migrations/`pg_dump` | 30s cron cap requires bounded batching; 300 credits covers limited deploys | A1 Flex frequently hits **Out of Host Capacity** in popular regions |

### Official Documentation References (Verified 2026-12-23)
- Neon Plans & Limits: https://neon.com/docs/introduction/plans
- Neon Connection Pooling (Transaction Mode): https://neon.com/docs/connect/connection-pooling
- Neon `btree_gist` & Extensions: https://neon.com/docs/extensions/pg-extensions
- Netlify Pricing & Credit Model: https://www.netlify.com/pricing/
- Netlify Scheduled & Background Functions: https://docs.netlify.com/functions/scheduled-functions/
- Oracle Cloud Always Free Resources: https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm

---

## 2. Critical Compatibility & Capacity Math

### A. Why Polling Worker CANNOT Run 24/7 Against Neon Free
- A Docker worker polling every 30s prevents Neon's 5-minute scale-to-zero timer from ever firing.
- `730 hours/month × 0.25 CU (minimum) = 182.5 CU-hours/month` → **EXCEEDS Neon's 100 CU-hours/month cap!**
- **Implemented Fix:** On Neon + Netlify, automation runs via **two brief Netlify Scheduled Functions** (`08:00 IST` and `12:00 IST`, bounded to 22s each, closing DB pools in `finally`). That lets Neon sleep ~23.8 hours/day, using only **<1 CU-hour/month** for automation!

### B. Estimated Safe Pilot Capacity (Modeled — Pending Live Load Verification)
Assumptions per small local gym (Indian neighborhood gym, 100 members, 1 owner):
- **DB Storage / gym:** ~3–5 MB/year (members, plans, memberships, append-only ledger, daily summaries, audit logs; logos capped at 256 KB).
  - *1 GB Neon Free limit* holds ~**150+ small gyms** on storage alone (leaves ample headroom for indexes + WAL).
- **Neon Compute (100 CU-hours/mo @ 0.25–0.5 CU):**
  - ~1.5–2 hrs active owner usage/day per gym (with 5-min auto-suspend tails).
  - At 5–10 gyms, assuming overlapping daytime usage ~8–10 active hours/day: `~270–300 hrs × 0.25 CU = 67.5–75 CU-hours/month` → **fits inside 100 CU-hours with 25–32% headroom**.
- **Netlify Credits (300/month):**
  - Fixed baseline: 2–3 production deploys/month = `30–45 credits`.
  - Remaining: `255–270 credits` for requests + bandwidth + compute.
  - Per gym/month (~3,000 requests, ~150 MB bandwidth, ~0.2 GB-hour compute): `0.6 + 3.0 + 2.0 = ~5.6 credits/gym/month`.
  - With safety margin for cold starts & spikes, **safe modeled initial pilot capacity = 3–10 small local gyms** (capped strictly by **Neon 100 CU-hours** and **Netlify 300 credits**, NOT storage!).
- **Migration Trigger to Oracle Cloud (or Paid Tier):**
  - Migrate when any of these reaches **70% of monthly quota**: Neon ≥ 70 CU-hours/mo, Neon storage ≥ 700 MB, Neon egress ≥ 3.5 GB/mo, or Netlify ≥ 210 credits/mo.

---

## 3. Honest Limitations
- Neither Neon Free nor Netlify Free offers a commercial uptime SLA or multi-day backups (`6-hour PITR` only on Neon Free). **External scheduled `pg_dump` backups via `scripts/backup-db.sh` / `.ps1` are mandatory** before onboarding any paying customer.
- These capacity numbers are **engineering models**, NOT load-tested hosted measurements. Re-measure after staging deployment.
