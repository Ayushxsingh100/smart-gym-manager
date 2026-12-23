# Oracle Cloud Infrastructure (OCI) Migration Runbook

**Goal:** Migrate GymNiti from Neon + Netlify to an Oracle Cloud VM running Docker Compose (`postgres` + `web` + `worker` + `caddy`) with **zero code rewrite, zero customer account loss, zero financial ledger drift, and safe rollback.**

---

## Pre-Migration Verification (OCI Always Free Rules, Verified 2026-12-23)
- **Compute:** Ampere A1 Flex (`ARM64`, up to **2 OCPUs / 12 GB RAM**) or AMD `E2.1.Micro` (2× 1 GB RAM — tight for Next.js + PG; **prefer ARM64 A1 Flex**).
- **Storage:** 200 GB combined boot/block volume + 5 backups.
- **Egress:** 10 TB/month.
- **Card Requirement:** Credit/debit card required for identity verification ($0 if strictly inside Always Free).
- **Capacity Risk:** Popular regions frequently throw *Out of Host Capacity* for A1 Flex — retry or choose another availability domain before scheduling cutover.
- **Idle Reclamation:** Instances with 95th-pctl CPU, network, AND memory (A1) ALL < 20% for 7 consecutive days may be reclaimed. Keep real monitoring & backups active and verify utilization.

---

## 18-Step Zero-Loss Migration Procedure

### 1. Qualify OCI Account & Home Region
- Create/verify tenancy, set budget alert at **₹1 / $0.01** so any accidental paid resource alerts immediately.

### 2. Provision & Harden the VM
- Launch Ubuntu 24.04 LTS (`ARM64` `VM.Standard.A1.Flex`, 2 OCPU / 12 GB RAM, 50 GB boot volume).
- SSH key authentication only (disable password SSH login).
- Configure OCI VCN Security List + `ufw`: allow **22 (SSH, restricted IP), 80 (HTTP), 443 (HTTPS)** ONLY. **Never expose port 5432 publicly!**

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
# Keep DATABASE_SSL=false for internal Docker network (postgres -> web/worker)
# Keep INTEGRATION_ENABLED=false
```

### 5. Start PostgreSQL Container First
```bash
docker compose up -d postgres
docker compose ps   # wait until healthy
```

### 6. Pause Automation on Netlify (Prevent Duplicate Worker Execution!)
- Temporarily disable Netlify scheduled functions (or remove `DATABASE_URL_WORKER` from Netlify during the cutover window).

### 7. Take Final Full-Fidelity Backup from Neon
```bash
# Use Neon DIRECT connection URL (NOT -pooler!)
export DATABASE_URL_ADMIN="postgresql://neondb_owner:<pw>@ep-xxxx.aws.neon.tech/neondb?sslmode=require"
./scripts/backup-db.sh ./backups 30
```
Record pre-cutover ledger totals from Neon (`payment_records` by `entry_type`, row counts).

### 8–10. Bootstrap Roles, Restore Archive & Finalize on OCI PostgreSQL
```bash
export DATABASE_URL_ADMIN="postgresql://postgres:<oci_pg_pw>@127.0.0.1:5432/smart_gym_manager"
# Note: temporarily expose 127.0.0.1:5432 or run via docker compose exec
ALLOW_PRODUCTION_RESTORE=YES ./scripts/restore-db.sh ./backups/gymniti_*.dump smart_gym_manager
```
This executes: `db:bootstrap` → `pg_restore` (preserving ownership, grants, RLS!) → `db:finalize` → `db:verify`.

### 11. Compare Restored Records & Ledger Totals
- Confirm `npm run db:verify` reports **`ALL CHECKS PASSED`** and exact `payment_records` sums match Neon identically.

### 12. Build & Launch Web + Worker Containers
```bash
docker compose up -d --build web worker
```
*(Builds natively for Linux ARM64 or AMD64!)*

### 13. Enable Automatic HTTPS Reverse Proxy (Caddy)
```bash
docker compose --profile proxy up -d caddy
```

### 14. Smoke Test Before DNS Cutover
- Test with `curl --resolve <domain>:443:<oci-ip> https://<domain>/api/v1/health` → expect HTTP `200`, `database: "ok"`.
- Verify login, customer account preserved (same email + scrypt password hash!), session cookie (`__Host-sgm_session`), member list, fee balance, and manual WhatsApp link.

### 15. Switch Production DNS
- Lower DNS TTL to 60s before cutover.
- Update `A` record to OCI VM public IP.
- Keep **Netlify running in read-only standby for 72 hours** (without `DATABASE_URL_WORKER`).

### 16. Verify Live Customer Accounts & Worker
- Check `docker compose logs -f worker` for clean `worker_batch_completed` JSON logs at 08:00 AM IST.

### 17. Schedule Automated Encrypted Backups on OCI
- Add daily cron job on host:
  ```cron
  30 20 * * * cd /home/ubuntu/gymniti && DATABASE_URL_ADMIN="..." BACKUP_AGE_RECIPIENT="age1..." ./scripts/backup-db.sh /var/backups/gymniti 30 >> /var/log/gymniti-backup.log 2>&1
  ```
- Copy encrypted `.dump.age` files off-host (e.g., OCI Object Storage Always Free 10 GB bucket).

### 18. Rollback Plan (If Cutover Fails)
1. Stop OCI `worker` immediately (`docker compose stop worker`).
2. Point DNS `A` record back to Netlify.
3. Re-enable `DATABASE_URL_WORKER` on Netlify.
4. Keep OCI PostgreSQL intact for root-cause inspection (never overwrite Neon during rollback window!).
