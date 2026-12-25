# First Customer Pilot Checklist (Single Local Gym — GymNiti V1)

- [ ] **Prerequisite (staging passed):** Neon Free / target PostgreSQL 16 deployed, `db:bootstrap` → `db:migrate` (`001`–`008`) → `db:finalize` → `db:verify` passed (`[verify-db] ALL CHECKS PASSED`), live `npm run test:integration` & `npm run test:e2e` passed on `release/gymniti-v1`, encrypted backup/restore drill verified.
- [ ] **Clean production DB:** Confirm all synthetic staging test gyms are removed (or use a brand-new clean database) before entering real member records.
- [ ] **Scope confirmation:** Confirm pilot gym does NOT require payment gateway, POS, GST billing, inventory, automated WhatsApp bots, or biometric attendance.
- [ ] **Data privacy & consent:** Obtain owner agreement regarding member contact/fee records and retention/backup handling (DPDP Act 2023 review recommended before wide commercial launch).
- [ ] **Account provisioning (operator CLI):**
  ```powershell
  npm run cli:provision -- create-gym --gym "<Gym Name>" --owner "<Owner Name>" --email "<owner@gym.example>"
  ```
  Send the single-use 24h setup link out-of-band.
- [ ] **Plans & CSV migration:** Set up plans, run CSV dry-run preview with owner, verify opening balances separately from new collections, commit import.
- [ ] **Owner walkthrough (15 min):** Add member, record partial payment, record balance, undo a test payment with reason, renew early (`scheduled` period), open manual WhatsApp reminder & log outcome, export CSV report.
- [ ] **First-day automation checks:** Confirm `08:00 AM IST` (`daily-automation`) and `12:00 PM IST` (`automation-catchup`) runs mark both `background_jobs` and `job_execution_logs` as `succeeded`, creating `daily_business_summary` and pending follow-ups with zero duplicates.
- [ ] **Support & recovery:** Confirm operator knows how to issue a single-use password reset token:
  ```powershell
  npm run cli:provision -- reset-password --gym-id "<gym-uuid>" --email "<owner@gym.example>"
  ```
  and restore from the latest encrypted off-host `.dump.age` + `.sha256` backup ([BACKUP_AND_RESTORE.md](BACKUP_AND_RESTORE.md)).
- [ ] **Free-tier & backup monitoring:** Check Neon/Netlify usage weekly and schedule off-host encrypted backups (Neon Free keeps only short PITR history).
