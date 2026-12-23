import { defineConfig } from '@playwright/test';
import { assertSafeTestDatabaseUrl, loadEnvFile } from './src/lib/env';

/**
 * Reproducible, fail-closed Playwright E2E configuration (Third Audit — Task 3).
 * - Loads `.env.test` BEFORE `webServer` starts (overrides inherited dev/prod vars).
 * - Checks EVERY runtime DB URL ends with `_test` (refuses dev/prod accidentally).
 * - Passes ONLY non-privileged runtime URLs (APP, AUTH) to the Next.js web server;
 *   never exposes ADMIN, MIGRATOR, or PROVISION credentials to the web app.
 */
process.env.SGM_ENV_FILE = '.env.test';
// Explicitly parse .env.test values overriding any inherited shell dev/prod DB URLs
const loaded = loadEnvFile(['.env.test'], true);

const E2E_PORT = Number.parseInt(process.env.E2E_PORT ?? '3100', 10);
const E2E_BASE_URL = `http://localhost:${E2E_PORT}`;

const isRunningPlaywright = process.argv.some((a) => a.includes('playwright'));
if (isRunningPlaywright) {
  if (loaded.length === 0) {
    throw new Error(
      'E2E configuration error: `.env.test` not found. Copy `.env.test.example` to `.env.test` and configure a disposable `_test` database.'
    );
  }
  for (const key of [
    'DATABASE_URL_APP',
    'DATABASE_URL_AUTH',
    'DATABASE_URL_WORKER',
    'DATABASE_URL_PROVISION',
  ] as const) {
    const val = process.env[key];
    if (!val || val.includes('CHANGE_ME')) {
      throw new Error(`E2E configuration error: ${key} is missing or still contains CHANGE_ME in .env.test.`);
    }
    assertSafeTestDatabaseUrl(val, key);
  }
}

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 90_000,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  use: {
    baseURL: E2E_BASE_URL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'mobile-360', use: { viewport: { width: 360, height: 800 } } },
    { name: 'mobile-390', use: { viewport: { width: 390, height: 844 } } },
    { name: 'tablet-768', use: { viewport: { width: 768, height: 1024 } } },
    { name: 'desktop-1280', use: { viewport: { width: 1280, height: 720 } } },
  ],
  webServer:
    process.env.E2E_SKIP_WEBSERVER === 'true'
      ? undefined
      : {
          command: `npx next dev -p ${E2E_PORT}`,
          url: `${E2E_BASE_URL}/api/v1/health`,
          timeout: 120_000,
          reuseExistingServer: false,
          // Strictly least-privilege runtime environment ONLY (no ADMIN/MIGRATOR/PROVISION!)
          env: {
            NODE_ENV: 'development',
            APP_BASE_URL: E2E_BASE_URL,
            INTEGRATION_ENABLED: 'false',
            DATABASE_URL_APP: process.env.DATABASE_URL_APP ?? '',
            DATABASE_URL_AUTH: process.env.DATABASE_URL_AUTH ?? '',
            DATABASE_URL_ADMIN: '',
            DATABASE_URL_MIGRATOR: '',
            DATABASE_URL_PROVISION: '',
            DATABASE_URL_WORKER: '',
          },
        },
});
