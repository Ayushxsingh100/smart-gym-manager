import type { PlaywrightTestConfig } from '@playwright/test';

/**
 * Playwright E2E configuration (Fix 8).
 * Requires local PostgreSQL 16 + seeded/migrated test DB and running Next.js server
 * on E2E_BASE_URL (default http://localhost:3000).
 * Install Playwright dev dependency & Chromium browser separately when running E2E:
 *   npm install -D @playwright/test
 *   npx playwright install chromium
 */
const config = {
  testDir: './tests/e2e',
  timeout: 60_000,
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:3000',
    viewport: { width: 390, height: 844 },
  },
  projects: [
    { name: 'mobile-360', use: { viewport: { width: 360, height: 800 } } },
    { name: 'desktop-1280', use: { viewport: { width: 1280, height: 720 } } },
  ],
} satisfies PlaywrightTestConfig;

export default config;
