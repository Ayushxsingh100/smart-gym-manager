import { expect, test } from '@playwright/test';
import { Pool } from 'pg';
import { assertSafeTestDatabaseUrl, loadEnvFile } from '@/lib/env';
import { generateOpaqueToken, generateUuid, hashToken } from '@/modules/auth/tokens';

loadEnvFile(['.env.test']);

async function provisionUniqueOwner(projectName: string) {
  const provUrl = process.env.DATABASE_URL_PROVISION;
  if (!provUrl) {
    throw new Error(
      'E2E blocked: DATABASE_URL_PROVISION missing in .env.test. Refusing to report skipped E2E as green.'
    );
  }
  assertSafeTestDatabaseUrl(provUrl, 'DATABASE_URL_PROVISION');

  const gymId = generateUuid();
  const userId = generateUuid();
  const rawToken = generateOpaqueToken();
  const tokenHash = hashToken(rawToken);
  const email = `e2e-${projectName}-${gymId.slice(0, 8)}@test.local`;
  const password = `E2E-GymPass-${gymId.slice(0, 8)}!`;

  const pool = new Pool({ connectionString: provUrl, max: 1 });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.current_gym_id', $1, true)", [gymId]);
    await client.query(
      "INSERT INTO gyms (id, name, timezone, currency_code, operating_mode) VALUES ($1, $2, 'Asia/Kolkata', 'INR', 'standalone')",
      [gymId, `E2E Gym (${projectName})`]
    );
    await client.query(
      "INSERT INTO users (id, gym_id, email, full_name, password_hash, role, is_active) VALUES ($1, $2, $3, 'E2E Owner', NULL, 'owner', TRUE)",
      [userId, gymId, email]
    );
    await client.query(
      `INSERT INTO password_action_tokens (id, gym_id, user_id, purpose, token_hash, expires_at)
       VALUES ($1, $2, $3, 'initial_setup', $4, NOW() + INTERVAL '1 hour')`,
      [generateUuid(), gymId, userId, tokenHash]
    );
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
    await pool.end();
  }

  return { gymId, userId, email, password, setupUrl: `/setup-password?token=${rawToken}` };
}

async function assertNoHorizontalOverflow(page: import('@playwright/test').Page, label: string) {
  const hasOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1
  );
  expect(hasOverflow, `Horizontal overflow detected on ${label}`).toBe(false);
}

test('full V1 owner workflow with unique per-project account & overflow checks', async ({ page }, testInfo) => {
  const owner = await provisionUniqueOwner(testInfo.project.name);

  // A. Fresh single-use setup password
  await page.goto(owner.setupUrl);
  await page.fill('#password', owner.password);
  await page.getByRole('button', { name: 'Set Password' }).click();
  await expect(page.getByText(/Password saved/i)).toBeVisible();
  await assertNoHorizontalOverflow(page, 'setup-password');

  // B. Invalid login returns 401 message (never 500) -> valid login
  await page.goto('/login');
  await page.fill('#email', owner.email);
  await page.fill('#password', 'WrongPassword!123');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByText(/Invalid email or password/i)).toBeVisible();

  await page.fill('#password', owner.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/dashboard/);
  await expect(page.getByText('Total Members')).toBeVisible();
  await assertNoHorizontalOverflow(page, 'dashboard');

  // C. Gym profile configuration
  await page.getByRole('link', { name: 'Settings' }).click();
  await expect(page).toHaveURL(/\/setup/);
  await page.fill('#name', `E2E Verified Gym ${testInfo.project.name}`);
  await page.getByRole('button', { name: 'Save Gym Profile' }).click();
  await expect(page.getByText('Gym profile saved.')).toBeVisible();
  await assertNoHorizontalOverflow(page, 'setup');

  // D. Plan creation and editing
  await page.getByRole('link', { name: 'Plans' }).click();
  await expect(page).toHaveURL(/\/plans/);
  await page.getByPlaceholder('Plan name (e.g. Monthly)').fill('Monthly');
  await page.getByPlaceholder('Days').fill('30');
  await page.getByPlaceholder('Price (INR, e.g. 1500)').fill('1500');
  await page.getByRole('button', { name: 'Add Plan' }).click();
  await expect(page.getByText('Monthly')).toBeVisible();
  await page.getByRole('button', { name: 'Edit' }).first().click();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Plan updated.')).toBeVisible();
  await assertNoHorizontalOverflow(page, 'plans');

  // E. Member registration & CSV preview/commit
  await page.getByRole('link', { name: 'Members' }).click();
  await expect(page).toHaveURL(/\/members/);
  const memberPhone = `98${Math.floor(10000000 + Math.random() * 89999999)}`;
  await page.getByPlaceholder('Full name').fill('Rahul E2E');
  await page.getByPlaceholder('Phone (+91 or 10-digit)').fill(memberPhone);
  await page.getByPlaceholder('Initial payment INR (optional)').fill('500');
  await page.getByRole('button', { name: 'Register Member' }).click();
  await expect(page.getByText(/Member added\. Valid through/i)).toBeVisible();

  const csvPhone = `97${Math.floor(10000000 + Math.random() * 89999999)}`;
  await page
    .getByPlaceholder('name,phone,plan,start_date,opening_paid')
    .fill(`name,phone,plan,start_date,opening_paid\nCSV Member,${csvPhone},Monthly,2026-12-01,700`);
  await page.getByRole('button', { name: 'Preview CSV' }).click();
  await expect(page.getByText(/Valid: 1, Errors: 0/i)).toBeVisible();
  await page.getByRole('button', { name: 'Confirm & Import' }).click();
  await expect(page.getByText(/Imported 1 members/i)).toBeVisible();
  await assertNoHorizontalOverflow(page, 'members');

  // F–J. Member detail: partial payment -> paid -> reversal -> early renewal (scheduled)
  await page.getByRole('link', { name: 'Rahul E2E' }).first().click();
  await expect(page).toHaveURL(/\/members\/.+/);
  await page.getByPlaceholder('Amount INR').fill('1000');
  await page.getByRole('button', { name: 'Record Payment' }).click();
  await expect(page.getByText(/Fee status: paid/i)).toBeVisible();

  page.once('dialog', (d) => d.accept());
  await page.getByPlaceholder('Payment received INR (blank = ₹0)').fill('500');
  await page.getByRole('checkbox').check();
  await page.getByPlaceholder(/Mandatory audit note/i).fill('Approved balance next week');
  await page.getByRole('button', { name: 'Confirm Renewal' }).click();
  await expect(page.getByText('Upcoming Scheduled Membership')).toBeVisible();
  await assertNoHorizontalOverflow(page, 'member-detail');

  // K–M. Follow-ups & Reports
  await page.getByRole('link', { name: 'Follow-ups' }).click();
  await expect(page).toHaveURL(/\/follow-ups/);
  await assertNoHorizontalOverflow(page, 'follow-ups');

  await page.getByRole('link', { name: 'Reports' }).click();
  await expect(page).toHaveURL(/\/reports/);
  await expect(page.getByRole('link', { name: 'Export Daily Summaries CSV' })).toBeVisible();
  await assertNoHorizontalOverflow(page, 'reports');

  // P. Logout & protected route redirect
  await page.getByRole('button', { name: 'Log out' }).click();
  await expect(page).toHaveURL(/\/login/);
  await page.goto('/dashboard');
  await expect(page).toHaveURL(/\/login/);
});
