# Operator Onboarding Checklist (Single Pilot Gym)

1. **Create workspace & owner:**
   ```powershell
   npm run cli:provision -- create-gym --gym "<Gym Name>" --owner "<Owner Name>" --email "<owner@example.in>"
   ```
2. **Send single-use setup link** out-of-band (expires in 24 hours). Never ask for or store the owner's password.
3. **Verify owner login & gym setup:** Owner sets password, configures name/phone/logo on `/setup`.
4. **Create membership plans** matching the gym's real durations and prices (including any ₹0 trial plan).
5. **Dry-run CSV import:** Prepare CSV, run **Preview CSV** to resolve duplicate phones / unknown plans / invalid dates, confirm opening balances with the owner, then commit.
6. **Verify tenant isolation:** Confirm a second test gym cannot read/edit any record of the pilot gym.
7. **Verify native automation worker:** Start `npx tsx src/worker-main.ts`, confirm `expiry_monitoring` and `daily_business_summary` run and populate `/follow-ups` and `/reports`.
8. **Confirm backups:** Schedule daily encrypted `pg_dump` backups and perform one restore drill (see `docs/BACKUP_AND_RESTORE.md`).
