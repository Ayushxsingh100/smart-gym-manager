/**
 * Safe prerequisite & environment validator (Mission 4.0).
 * Never prints secret values, tokens, or connection passwords.
 *
 * Usage:
 *   npm run env:check
 */
import { loadEnvFile } from '../lib/env';
import { getConfiguredScryptParams } from '../modules/auth/password';

loadEnvFile();

const REQUIRED_ENV = [
  'DATABASE_URL_APP',
  'DATABASE_URL_AUTH',
  'DATABASE_URL_WORKER',
  'DATABASE_URL_MIGRATOR',
  'DATABASE_URL_PROVISION',
] as const;

let failed = false;

console.log('=== Smart Gym Manager — Environment Prerequisite Check ===');

const nodeMajor = Number.parseInt(process.versions.node.split('.')[0] ?? '0', 10);
if (nodeMajor >= 20) {
  console.log(`[ok] Node.js v${process.versions.node}`);
} else {
  console.log(`[fail] Node.js >= 20 required (found v${process.versions.node})`);
  failed = true;
}

if (process.env.INTEGRATION_ENABLED === 'true') {
  console.log('[fail] INTEGRATION_ENABLED must remain false in V1');
  failed = true;
} else {
  console.log('[ok] INTEGRATION_ENABLED is disabled (V1 standalone mode)');
}

try {
  const scrypt = getConfiguredScryptParams();
  console.log(`[ok] scrypt calibrated: N=${scrypt.N}, r=${scrypt.r}, p=${scrypt.p}`);
} catch (err) {
  console.log(`[fail] scrypt config: ${err instanceof Error ? err.message : 'invalid'}`);
  failed = true;
}

for (const key of REQUIRED_ENV) {
  const val = process.env[key];
  if (!val) {
    console.log(`[missing] ${key} (set in .env)`);
    failed = true;
  } else if (val.includes('CHANGE_ME')) {
    console.log(`[placeholder] ${key} still contains CHANGE_ME`);
    failed = true;
  } else {
    console.log(`[ok] ${key} is set (value redacted)`);
  }
}

if (failed) {
  console.log('\nStatus: INCOMPLETE — see docs/OWNER_MANUAL_ACTIONS.md (Category A).');
  process.exit(1);
}
console.log('\nStatus: OK — ready for npm run db:migrate and verification.');
