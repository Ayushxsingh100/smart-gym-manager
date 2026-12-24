# Netlify Deployment Guide (₹0 Pilot)

> **Vendor Lock-In Rule:** Netlify hosts only the Next.js web app and two ultra-thin cron adapters (`netlify/functions/daily-automation.ts`, `netlify/functions/automation-catchup.ts`). Core automation lives in provider-independent `src/automation/runner.ts`.

## 1. Prerequisites
- Neon database initialized and verified via `npm run db:verify` (`docs/NEON_SETUP_GUIDE.md`).
- GitHub repo `Ayushxsingh100/smart-gym-manager` pushed with staging branch `release/gymniti-v1` (do not deploy real customer data during staging qualification).
- Note: **Keep production deploys infrequent** (each production deploy consumes **15 of 300 monthly credits**; preview/branch deploys and rollbacks cost **0 credits**).

## 2. Create Netlify Site
1. Import repository in Netlify Dashboard.
2. Build settings are auto-read from [netlify.toml](../netlify.toml):
   - Build command: `npm run build`
   - Publish directory: `.next`
   - Functions directory: `netlify/functions` (`esbuild`)
   - Node version: `22`

## 3. Configure Server-Side Environment Variables (Never `NEXT_PUBLIC_`)
Set these inside **Netlify → Site configuration → Environment variables** (use Neon **POOLED** `-pooler` URLs with `?sslmode=require`):

| Variable | Required | Value |
|---|---|---|
| `APP_BASE_URL` | Yes | `https://<your-site>.netlify.app` |
| `INTEGRATION_ENABLED` | Yes | `false` |
| `DATABASE_URL_APP` | Yes | `sgm_app` Neon `-pooler` URL |
| `DATABASE_URL_AUTH` | Yes | `sgm_auth` Neon `-pooler` URL |
| `DATABASE_URL_PROVISION` | Yes | `sgm_provision` Neon `-pooler` URL (server-side only; setup/reset routes) |
| `DATABASE_URL_WORKER` | Yes | `sgm_worker` Neon `-pooler` URL (scheduled functions) |
| `SCRYPT_N` / `SCRYPT_R` / `SCRYPT_P` | Yes | `32768` / `8` / `3` |
| `SCRYPT_MAX_CONCURRENCY` | Yes | `2` |
| `SESSION_TTL_HOURS` | Optional | `168` |

**NEVER add `DATABASE_URL_ADMIN` or `DATABASE_URL_MIGRATOR` to Netlify!**

## 4. Scheduled Automation Functions
- `daily-automation.ts`: runs daily at `30 2 * * *` (**08:00 AM IST**), bounded to **25s** (`4s` cleanup reserve → `21s` usable window, `5s` headroom inside Netlify's **30s** hard cap).
- `automation-catchup.ts`: runs daily at `30 6 * * *` (**12:00 PM IST**) to drain any retried or missed job (same `25s` / `4s` reserve budget).
- Both close all DB pools in `finally` and emit structured JSON logs with automatic secret redaction.
- **Limitation:** Netlify Free retains logs for **1 day** only. Check job execution history in PostgreSQL (`background_jobs`, `job_execution_logs`) for durable history.

## 5. Post-Deploy Smoke Checks & Rollback
1. Verify `GET https://<your-site>.netlify.app/api/v1/health` returns HTTP `200` with `{"service":"gymniti","status":"ok","database":"ok","operating_mode":"standalone","integration_enabled":false}`.
2. Verify response headers include `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, and `Content-Security-Policy`.
3. Test owner login, member creation (synthetic gym only), payment, renewal, manual WhatsApp link, logout, and CSV export.
4. **Rollback:** In Netlify Dashboard → Deploys, click any prior working deploy → **Publish deploy** (instant, **0 credits**).
