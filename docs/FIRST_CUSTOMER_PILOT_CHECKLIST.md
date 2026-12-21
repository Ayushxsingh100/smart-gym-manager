# First Customer Pilot Checklist (Single Local Gym)

- [ ] **Prerequisite:** Local/pilot PostgreSQL 15+ deployed, migrations `001`–`003` applied (incl. `security_invoker = true`), `npm run test:integration` passed, backup restore drill verified.
- [ ] **Scope confirmation:** Confirm pilot gym does NOT require payment gateway, POS, GST billing, inventory, automated WhatsApp bots, or biometric attendance.
- [ ] **Data privacy & consent:** Obtain owner agreement regarding member contact/fee records and local retention/backup handling (DPDP Act 2023 review recommended before wide commercial launch).
- [ ] **Account provisioning:** Run `npm run cli:provision -- create-gym ...` and send single-use 24h setup link out-of-band.
- [ ] **Plans & CSV migration:** Set up plans, preview CSV with owner, verify opening balances separately from new collections, commit import.
- [ ] **Owner walkthrough (15 min):** Add member, record partial payment, renew early (`scheduled` period), open manual WhatsApp reminder & log outcome, export CSV report.
- [ ] **First-day checks:** Confirm 08:00 IST worker run created `daily_business_summary` (`scheduled_snapshot`) and pending follow-ups.
- [ ] **Support & recovery:** Confirm operator knows how to issue single-use password reset token and restore from latest encrypted `pg_dump`.
