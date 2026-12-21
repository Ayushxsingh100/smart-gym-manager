# 5-Minute Product Demonstration Script (Synthetic Data Only)

*Use `demo/sample-members.csv` with clearly fictional phone numbers (`+919800000001`–`0005`). Do NOT send real WhatsApp messages during the demo.*

1. **0:00–0:45 — Replace the Register (`/login` → `/dashboard`):** Open on a phone viewport (`360px`). Show active, expiring, expired, scheduled members, net collections, outstanding fees, and pending follow-ups on one screen.
2. **0:45–1:45 — Add Member & Automatic Expiry (`/members`, `/plans`):** Register a 30-day member starting Dec 21 and highlight automatic inclusive expiry (`Jan 19`). Show **Preview CSV** catching duplicates and separating opening balances from new collections.
3. **1:45–2:45 — Track Partial Payments & Safe Corrections (`/members/[id]`):** Record a partial payment, show exact remaining balance, complete payment, and show the append-only ledger with audited **Reverse** (never silent deletion).
4. **2:45–3:45 — Early Renewal Without Losing Days (`/members/[id]`):** Renew an active member early; show current period stays valid while the next period is saved as **Scheduled** and old reminders are cancelled automatically.
5. **3:45–4:30 — Manual WhatsApp Follow-ups (`/follow-ups`):** Show personalized reminder draft, explain the owner presses Send manually (zero bot ban risk, no fake "delivered" claim), and record an outcome.
6. **4:30–5:00 — Retained Reports & Excel CSV Export (`/reports`):** Show monthly collections (opening balances clearly separated), renewal report, retained daily summaries with `capture_mode`, and one-tap CSV export.
