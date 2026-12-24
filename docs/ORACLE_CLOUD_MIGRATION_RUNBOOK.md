# Oracle Cloud Infrastructure (OCI) Migration Runbook

**Goal:** Migrate GymNiti from Neon + Netlify to an Oracle Cloud VM running Docker Compose (`postgres` + `web` + `worker` + `caddy`) with **zero code rewrite, zero dual-write split-brain, zero customer account loss, zero financial ledger drift, and safe rollback.**

---

## Pre-Migration Verification (OCI Always Free Rules, Verified 2026-12-23)
- **Compute:** Ampere A1 Flex (`ARM64`, up to **2 OCPUs / 12 GB RAM**) or AMD `E2.1.Micro` (2× 1 GB RAM — prefer ARM64 A1 Flex).
- **Storage:** 200 GB combined boot/block volume + 5 backups.
- **Egress:** 10 TB/month.
- **Card Requirement:** Credit/debit card required for identity verification ($0 if strictly inside Always Free).
- **Capacity Risk:** Popular regions frequently hit *Out of Host Capacity* for A1 Flex — retry or choose another AD before scheduling cutover.
- **Idle Reclamation:** Instances with 95th-pctl CPU, network, AND memory (A1) ALL < 20% for 7 consecutive days may be reclaimed.

---

## 18-Step Zero-Loss Maintenance/Read-Only Cutover Procedure

### 1. Qualify OCI Account & Budget Alert
- Create/verify tenancy and set a budget alert at **₹1 / $0.01** so any accidental paid resource alerts immediately.

### 2. Provision & Harden the VM
- Launch Ubuntu 24.04 LTS (`ARM64` `VM.Standard.A1.Flex`, 2 OCPU / 12 GB RAM, 50 GB boot volume).
- SSH key auth only (disable password SSH).
- OCI VCN Security List + `ufw`: allow **22 (SSH, restricted IP), 80, 443** ONLY. **Never expose port 5432 publicly!**

### 3. Install Docker Engine & Compose Plugin
```bash
curl -fsSL https://get.docker.com | sh
sudo usermod -aG docker "$USER"
docker --version && docker compose version
```

### 4. Clone Repository & Configure `.env`
```bash
git clone https://github.com/Ayushxsingh100/smart-gym-manager.git gymniti
cd gymniti
cp .env.example .env
chmod 600 .env
# Populate real strong passwords, DOMAIN_NAME, APP_BASE_URL=https://<domain>
# Keep DATABASE_SSL=false ONLY for internal Docker network (postgres -> web/worker)
# Keep INTEGRATION_ENABLED=false
```

### 5. Start PostgreSQL Container First
```bash
docker compose up -d postgres
docker compose ps   # wait until healthy
```
*(Port 5432 stays strictly inside the private Docker `internal` bridge network!)*

### 6. Quiesce ALL Source Writers (Real Write Barrier — NOT `default_transaction_read_only` Alone!)
> **Important:** `default_transaction_read_only = on` alone is **NOT** an absolute write barrier (existing sessions or transactions overriding `SET TRANSACTION READ WRITE` can bypass it). Apply **all three** layers below:

1. **Application layer:** Disable Netlify scheduled functions (remove `DATABASE_URL_WORKER` from Netlify) and pause writes on the Netlify web site (enable maintenance mode or temporarily remove `DATABASE_URL_APP` / `DATABASE_URL_PROVISION` during cutover).
2. **Database privilege layer (authoritative barrier):** Temporarily revoke write grants from all runtime roles AND set database read-only default:
   ```sql
   -- Run as neondb_owner via Neon DIRECT connection
   REVOKE INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public FROM sgm_app, sgm_worker, sgm_provision;
   ALTER DATABASE neondb SET default_transaction_read_only = on;
   ```
3. **Terminate existing active writer sessions:**
   ```sql
   SELECT pg_terminate_backend(pid)
   FROM pg_stat_activity
   WHERE datname = current_database()
     AND usename IN ('sgm_app', 'sgm_worker', 'sgm_provision')
     AND pid <> pg_backend_pid();
   ```
   Confirm `0` active writer sessions remain before taking the final backup!

### 7. Take Final Encrypted Full-Fidelity Backup from Neon
```bash
export DATABASE_URL_ADMIN="postgresql://neondb_owner:<pw>@ep-xxxx.aws.neon.tech/neondb?sslmode=require"
export BACKUP_AGE_RECIPIENT="age1..."
export BACKUP_REQUIRE_ENCRYPTION=true
./scripts/backup-db.sh ./backups 30
```
Record pre-cutover ledger totals from Neon (`payment_records` by `entry_type`, row counts).

### 8–10. Restore Into OCI PostgreSQL Inside Docker Networking (No Host Port 5432 Needed!)
```bash
# Copy backup into the postgres container or pipe via docker compose exec
docker compose exec -T postgres psql -U postgres -d smart_gym_manager -c "SELECT current_database();"

# Option A (recommended): Run bootstrap + restore + finalize + verify on the Docker internal network
docker run --rm --network gymniti_internal \
  -v "$(pwd):/work" -w /work \
  -e DATABASE_URL_ADMIN="postgresql://postgres:<oci_pg_pw>@postgres:5432/smart_gym_manager" \
  -e DATABASE_URL_MIGRATOR="postgresql://sgm_migrator:<mig_pw>@postgres:5432/smart_gym_manager" \
  -e SGM_MIGRATOR_PASSWORD="<mig_pw>" \
  -e SGM_APP_PASSWORD="<app_pw>" \
  -e SGM_AUTH_PASSWORD="<auth_pw>" \
  -e SGM_WORKER_PASSWORD="<wrk_pw>" \
  -e SGM_PROVISION_PASSWORD="<prv_pw>" \
  -e ALLOW_PRODUCTION_RESTORE=YES \
  -e BACKUP_AGE_IDENTITY="/work/age-key.txt" \
  node:22-alpine sh -c "apk add --no-cache postgresql16-client age bash && ./scripts/restore-db.sh ./backups/gymniti_*.dump.age smart_gym_manager"
```
This guarantees:
- Actual target DB name matches `DATABASE_URL_ADMIN` **and** `SELECT current_database()`.
- All 6 roles recreated `NOSUPERUSER NOBYPASSRLS` (`sgm_definer` `NOLOGIN`).
- Full ownership, column-level `GRANT`s, `REVOKE EXECUTE FROM PUBLIC`, and `FORCE RLS` policies restored intact.
- `db:finalize` revokes temporary `CREATE` on `public` from `sgm_definer`.
- `db:verify` verifies every invariant before cutover.

### 11. Compare Restored Ledger Totals & Row Counts
Confirm `db:verify` prints **`ALL CHECKS PASSED`** and exact `payment_records` sums match Neon identically. Remove temporary `age-key.txt` from the VM immediately after verifying!

### 12. Build & Launch Web + Worker Containers
```bash
docker compose up -d --build web worker
```

### 13. Enable Automatic HTTPS Reverse Proxy (Caddy)
```bash
docker compose --profile proxy up -d caddy
```

### 14. Smoke Test Before DNS Cutover
- `curl --resolve <domain>:443:<oci-ip> https://<domain>/api/v1/health` → HTTP `200`, `database: "ok"`.
- Verify owner login, password reset, member list, fee totals, renewal, manual WhatsApp link, and logout.

### 15. Switch Production DNS
- Update `A` record (TTL 60s) to OCI VM public IP.
- Keep **Neon in read-only mode** and Netlify **without `DATABASE_URL_WORKER`** for 72 hours.

### 16. Verify Live Accounts & Worker Heartbeat
- `docker compose ps` shows `postgres`, `web`, `worker`, `caddy` **healthy**.
- `docker compose logs -f worker` shows clean JSON `worker_batch_completed` logs at 08:00 AM IST.

### 17. Schedule Automated Encrypted Off-Host Backups
```cron
30 20 * * * cd /home/ubuntu/gymniti && DATABASE_URL_ADMIN="postgresql://postgres:<pw>@postgres:5432/smart_gym_manager" BACKUP_AGE_RECIPIENT="age1..." BACKUP_REQUIRE_ENCRYPTION=true docker run --rm --network gymniti_internal -v /home/ubuntu/gymniti:/work -v /var/backups/gymniti:/backups -w /work postgres:16-alpine sh -c "apk add --no-cache age bash && ./scripts/backup-db.sh /backups 30" >> /var/log/gymniti-backup.log 2>&1
```

### 18. Rollback Plan & Mandatory Reconciliation (If Cutover Fails)
1. Stop OCI `worker` and `web` immediately (`docker compose stop worker web`) — **freeze OCI writes first!**
2. **If ANY new financial, member, or renewal writes already occurred on OCI:**
   - **Do NOT blindly switch back and lose customer records!**
   - Export the delta rows (`created_at >= <cutover_ts>` on `members`, `memberships`, `fee_obligations`, `payment_records`, `follow_up_tasks`, `audit_logs`) from OCI PostgreSQL.
   - Reconcile and replay/verify those records (preserving exact UUIDs & idempotency keys) into Neon before reopening writes.
3. Point DNS `A` record back to Netlify.
4. Restore Neon write grants (`GRANT ...` per migrations `002`–`008` or run `db:migrate`/restore grants) and `ALTER DATABASE neondb SET default_transaction_read_only = off;`.
5. Re-enable `DATABASE_URL_APP`, `DATABASE_URL_PROVISION`, and `DATABASE_URL_WORKER` on Netlify.
6. Keep OCI PostgreSQL intact for root-cause inspection.
