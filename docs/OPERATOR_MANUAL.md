# Operator Manual — Smart Gym Manager

## 1. Installation & Database Setup (Windows / Linux, ₹0)
1. Node.js 20+ (tested on `v24.14.0`) and PostgreSQL 15+ (with bundled `btree_gist`).
   - Windows: `winget install --id PostgreSQL.PostgreSQL.16 --source winget` (Admin PowerShell).
2. Create isolated databases:
   ```sql
   CREATE DATABASE smart_gym_manager;
   CREATE DATABASE smart_gym_manager_test;
   ```
3. Copy `.env.example` → `.env` and set strong local passwords for all 5 role URLs (`DATABASE_URL_MIGRATOR`, `APP`, `AUTH`, `WORKER`, `PROVISION`).
4. Run migrations `001`–`003`:
   ```powershell
   npm run db:migrate
   ```
   Then assign passwords to `sgm_app`, `sgm_auth`, `sgm_worker`, and `sgm_provision`.

## 2. Provisioning & Password Recovery (Q-01)
- Create gym + owner:
  ```powershell
  npm run cli:provision -- create-gym --gym "Iron Hub" --owner "Rahul" --email "owner@ironhub.in"
  ```
- Issue single-use 1h password reset link (revokes all sessions on use):
  ```powershell
  npm run cli:provision -- reset-password --gym-id "<uuid>" --email "owner@ironhub.in"
  ```
- Create isolated synthetic demo gym (fictional data only):
  ```powershell
  npm run demo:seed -- --confirm-demo
  ```

## 3. Running Web App & Worker
```powershell
npm run dev                 # Development UI + API (use npm run build && npm start for local prod mode)
npx tsx src/worker-main.ts  # Native persistent background job worker (no n8n)
```

## 4. Verification & Backup
- Typecheck: `npm run typecheck` | Unit tests: `npm run test:unit` | DB integration tests: `npm run test:integration`
- Backup & restore: see `docs/BACKUP_AND_RESTORE.md`.
- Troubleshooting failed jobs: inspect `background_jobs` (`status = 'failed_terminal'`) and `job_execution_logs` (`error_message`, `outcome = 'lease_lost'`).
