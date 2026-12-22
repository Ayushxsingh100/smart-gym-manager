import { expect, test } from '@playwright/test';

/**
 * Full V1 browser E2E suite (Fix 8).
 * Prerequisites:
 *   - Running local Next.js server (`npm run dev` or `npm start`)
 *   - Provisioned test gym owner with credentials passed via env vars:
 *       E2E_SETUP_URL, E2E_OWNER_EMAIL, E2E_OWNER_PASSWORD
 *   - Test database MUST end with `_test` (never run against real data).
 */
const setupUrl = process.env.E2E_SETUP_URL;
const email = process.env.E2E_OWNER_EMAIL;
const password = process.env.E2E_OWNER_PASSWORD;
const hasE2eEnv = Boolean(email && password);

test.describe('Smart Gym Manager V1 — Full Owner E2E Workflow', () => {
  test.skip(!hasE2eEnv, 'Requires running local server + PostgreSQL test DB + E2E_OWNER_EMAIL/PASSWORD');

  test('setup password -> login -> gym setup -> plan -> member -> partial payment -> renew -> reports -> logout', async ({
    page,
  }) => {
    // 1. Optional initial setup password flow
    if (setupUrl) {
      await page.goto(setupUrl);
      await page.fill('#password', password!);
      await page.getByRole('button', { name: 'Set Password' }).click();
      await expect(page.getByText(/Password saved/i)).toBeVisible();
    }

    // 2. Login
    await page.goto('/login');
    await page.fill('#email', email!);
    await page.fill('#password', password!);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(/\/dashboard/);
    await expect(page.getByText('Total Members')).toBeVisible();

    // 3. Gym configuration (/setup)
    await page.getByRole('link', { name: 'Settings' }).click();
    await expect(page).toHaveURL(/\/setup/);
    await page.fill('#name', 'E2E Test Gym');
    await page.getByRole('button', { name: 'Save Gym Profile' }).click();
    await expect(page.getByText('Gym profile saved.')).toBeVisible();

    // 4. Membership plan creation
    await page.getByRole('link', { name: 'Plans' }).click();
    await expect(page).toHaveURL(/\/plans/);
    const planName = `Monthly-${Date.now()}`;
    await page.getByPlaceholder('Plan name (e.g. Monthly)').fill(planName);
    await page.getByPlaceholder('Days').fill('30');
    await page.getByPlaceholder('Price (INR, e.g. 1500)').fill('1500');
    await page.getByRole('button', { name: 'Add Plan' }).click();
    await expect(page.getByText(planName)).toBeVisible();

    // 5. Register member
    await page.getByRole('link', { name: 'Members' }).click();
    await expect(page).toHaveURL(/\/members/);
    const memberName = 'E2E Member';
    const memberPhone = `98${String(Date.now()).slice(-8)}`;
    await page.getByPlaceholder('Full name').fill(memberName);
    await page.getByPlaceholder('Phone (+91 or 10-digit)').fill(memberPhone);
    await page.getByPlaceholder('Initial payment INR (optional)').fill('500');
    await page.getByRole('button', { name: 'Register Member' }).click();
    await expect(page.getByText(/Member added\. Valid through/i)).toBeVisible();

    // 6. Open member detail -> complete remaining payment -> verify paid status
    await page.getByRole('link', { name: memberName }).first().click();
    await expect(page).toHaveURL(/\/members\/.+/);
    await page.getByPlaceholder('Amount INR').fill('1000');
    await page.getByRole('button', { name: 'Record Payment' }).click();
    await expect(page.getByText(/Fee status: paid/i)).toBeVisible();

    // 7. Early renewal -> verify scheduled future membership card appears
    page.once('dialog', (dialog) => dialog.accept());
    await page.getByPlaceholder('Payment received INR (blank = ₹0)').fill('1500');
    await page.getByRole('button', { name: 'Confirm Renewal' }).click();
    await expect(page.getByText('Upcoming Scheduled Membership')).toBeVisible();

    // 8. Follow-ups screen accessible & mobile-friendly
    await page.getByRole('link', { name: 'Follow-ups' }).click();
    await expect(page).toHaveURL(/\/follow-ups/);
    await expect(page.getByText('Renewal Follow-ups')).toBeVisible();

    // 9. Reports screen & CSV export link present
    await page.getByRole('link', { name: 'Reports' }).click();
    await expect(page).toHaveURL(/\/reports/);
    await expect(page.getByRole('link', { name: 'Export Daily Summaries CSV' })).toBeVisible();

    // 10. Logout & verify protected route redirects / denies
    await page.getByRole('button', { name: 'Log out' }).click();
    await expect(page).toHaveURL(/\/login/);
    await page.goto('/dashboard');
    await expect(page).toHaveURL(/\/login/);

    // 11. Verify no horizontal overflow on active viewport
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    expect(overflow).toBe(false);
  });
});
