# Gym Owner Quick-Start Guide — Smart Gym Manager

Welcome to Smart Gym Manager! Everything works from your smartphone, tablet, or computer.

1. **First Login:** Open the single-use setup link your operator sent you, choose a password (at least 10 characters), then sign in at `/login`.
2. **Gym Settings (`/setup`):** Enter your gym name, phone number, address, and optionally upload your logo (PNG/JPEG/WEBP, max 256 KB).
3. **Membership Plans (`/plans`):** Create your plans (e.g., *Monthly — 30 days — ₹1,500*, *Quarterly — 90 days — ₹4,000*). You can edit or deactivate plans anytime; old memberships keep their original snapshot.
4. **Add a Member (`/members`):** Enter name, 10-digit Indian phone number, plan, start date, and optional payment received. Expiry is calculated automatically with the last day **inclusive** (30 days starting 21 Dec = valid through 19 Jan).
5. **Import Existing Register (`/members`):** Paste your CSV (`name,phone,plan,start_date,opening_paid`), click **Preview CSV** to check errors/duplicates, then click **Confirm & Import**. Historical opening balances reduce dues **without** inflating new daily/monthly collections.
6. **Record Fees (`/fees` or `/members/[id]`):** Enter the amount paid and tap **Record Payment**. Mistaken entries are never deleted—use **Reverse** on the member's detail page with a reason.
7. **Renew a Membership (`/members/[id]`):**
   - **Early renewal:** Current membership stays valid through its end date; the new period is saved as **Scheduled** for the next day.
   - **Expired renewal:** Choose the new start date.
   - If the member hasn't paid in full yet, tick the **deferred-fee exception** checkbox and enter a short note.
8. **Send Renewal Reminders (`/follow-ups`):** Review pending reminders, tap **Open WhatsApp** (review the pre-filled message and press **Send** yourself in WhatsApp), then record the **Outcome**.
9. **Check Dashboard & Reports (`/dashboard`, `/reports`):** View live counts, filter by date, inspect monthly collections (opening balances shown separately), review renewals, and export Excel-compatible CSV reports.
