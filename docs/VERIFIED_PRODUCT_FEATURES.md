# Verified Product Features (Honest Feature Sheet)

Only list what is actually backed by code and executed checks.

## Verified by Executed Unit Tests + Compilation (Pure Logic / Security Helpers)
- Inclusive expiry date math (`Dec 21 + 30d = Jan 19`, leap years, month/year boundaries).
- Dynamic membership lifecycle rules (`scheduled`, `active`, `expiring`, `expired`, `completed`).
- Exact `BIGINT` minor-unit (`*_paise`) INR arithmetic and safe decimal-string JSON serialization.
- Indian `+91` & explicit international E.164 phone normalization and safe `https://wa.me/<digits>?text=...` link builder.
- Magic-byte logo image validation (PNG/JPEG/WEBP ≤ 256 KB, SVG/HTML rejection).
- Async `node:crypto` `scrypt` password hashing (`N=32768, r=8, p=3`, rejects weak `16384/8/1`, bounded concurrency).
- CSRF Origin/Host check on state-changing routes.
- Excel-compatible CSV parsing, dry-run preview (duplicates, unknown plans, opening balances), Unicode names, and formula-injection escaping.
- Q-04 latest-relevant-missed-milestone reminder selector, deterministic message templates (no AI), and honest report `capture_mode`.

## Implemented in Code + Compiled (Pending Live PostgreSQL Verification)
- All 32 functional requirements (`FR-01`–`FR-32`) across all 6 modules, REST APIs, and mobile-first UI (`/login`, `/setup-password`, `/reset-password`, `/dashboard`, `/members`, `/members/[memberId]`, `/plans`, `/fees`, `/follow-ups`, `/reports`, `/setup`).
- All 4 native automation workflows (`src/automation/worker.ts`, `src/worker-main.ts`, no n8n).
- Repeatable synthetic demo seeder (`src/scripts/seed-demo.ts --confirm-demo`).

## Explicitly NOT Implemented (Out of Scope for V1)
Payment gateways, POS, GST billing, inventory, n8n, AI models, unofficial WhatsApp bots, live SmartDukaan integration, native mobile apps, QR/biometric attendance, trainer/class management, member self-service portal, multi-branch analytics, referrals, LoyaltyApp.
