import { defineConfig } from '@playwright/test';

/**
 * Self-contained Playwright E2E configuration (Second Independent Audit — Section 7).
 * Each browser project creates its OWN unique synthetic gym, owner, and single-use
 * setup token against the disposable `_test` database loaded from `.env.test`.
 * Never reuses consumed setup tokens across projects.
 */
export default defineConfig({
  testDir: './tests/e2e',
  timeout: 90_000,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:3100',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'mobile-360', use: { viewport: { width: 360, height: 800 } } },
    { name: 'mobile-390', use: { viewport: { width: 390, height: 844 } } },
    { name: 'tablet-768', use: { viewport: { width: 768, height: 1024 } } },
    { name: 'desktop-1280', use: { viewport: { width: 1280, height: 720 } } },
  ],
  webServer: process.env.E2E_SKIP_WEBSERVER === 'true'
    ? undefined
    : {
        command: 'npx next dev -p 3100',
        url: 'http://localhost:3100/api/v1/health',
        timeout: 120_000,
        reuseExistingServer: false,
      },
});
