# Gym Owner User Manual — Smart Gym Manager

*For step-by-step quick setup, see also `docs/GYM_OWNER_QUICK_START.md`.*

- **Log In (`/login`):** Enter your email and password. If locked after repeated failed attempts, wait 15 minutes or ask your operator for a reset link.
- **Gym Settings (`/setup`):** Update gym name, phone, address, and optional logo (PNG/JPEG/WEBP ≤ 256 KB; SVG rejected for security).
- **Membership Plans (`/plans`):** Create plans (days + INR price, ₹0 trial allowed). Tap **Edit** to change future pricing/durations or **Deactivate** old plans. Past memberships keep their original snapshot.
- **Members (`/members`):** Search by name/phone, filter by status (`Active`, `Expiring`, `Scheduled`, `Expired`), add new members, import from Excel CSV (always click **Preview CSV** before **Confirm & Import**), or tap **Export CSV**.
- **Member Detail (`/members/[id]`):** Tap any member name to edit details, record payments, **Renew** (early renewal saves the next period as **Scheduled** so existing days are never lost; deferred-fee exception requires ticking the checkbox and entering a note), or **Reverse** a mistaken payment with a reason.
- **Follow-ups (`/follow-ups`):** Tap **Open WhatsApp** to launch WhatsApp with the message ready, review it, press **Send** yourself, then save the **Outcome**. (`whatsapp_opened` does not guarantee delivery.)
- **Reports (`/reports`):** View monthly collections (historical opening balances are separated so new cash totals stay accurate), renewals report, retained daily summaries (`scheduled_snapshot` vs. `delayed_catchup` vs. `reconstructed`), and download Excel-compatible CSV exports.
- **Common errors:**
  - *Duplicate phone:* Each phone can only appear once per gym.
  - *Payment exceeds balance:* Check the outstanding balance before submitting.
  - *Already has scheduled membership:* Wait until the scheduled period starts or edit the existing member.
