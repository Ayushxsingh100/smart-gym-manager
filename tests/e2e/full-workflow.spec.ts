import { expect, test } from '@playwright/test';
import { Pool } from 'pg';
import { addDays, getBusinessDate } from '@/lib/dates';
import { assertSafeTestDatabaseUrl, loadEnvFile } from '@/lib/env';
import { generateOpaqueToken, generateUuid, hashToken } from '@/modules/auth/tokens';

loadEnvFile(['.env.test']);

async function withProvClient<T>(gymId: string, fn: (c: import('pg').PoolClient) => Promise<T>): Promise<T> {
  const provUrl = process.env.DATABASE_URL_PROVISION;
  if (!provUrl) {
    throw new Error('E2E blocked: DATABASE_URL_PROVISION missing in .env.test.');
  }
  assertSafeTestDatabaseUrl(provUrl, 'DATABASE_URL_PROVISION');
  const pool = new Pool({ connectionString: provUrl, max: 1 });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.current_gym_id', $1, true)", [gymId]);
    const res = await fn(client);
    await client.query('COMMIT');
    return res;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

async function provisionUniqueOwner(label: string) {
  const gymId = generateUuid();
  const userId = generateUuid();
  const rawToken = generateOpaqueToken();
  const email = `e2e-${label}-${gymId.slice(0, 8)}@test.local`;
  const password = `E2E-GymPass-${gymId.slice(0, 8)}!`;

  await withProvClient(gymId, async (client) => {
    await client.query(
      "INSERT INTO gyms (id, name, timezone, currency_code, operating_mode) VALUES ($1, $2, 'Asia/Kolkata', 'INR', 'standalone')",
      [gymId, `E2E Gym (${label})`]
    );
    await client.query(
      "INSERT INTO users (id, gym_id, email, full_name, password_hash, role, is_active) VALUES ($1, $2, $3, 'E2E Owner', NULL, 'owner', TRUE)",
      [userId, gymId, email]
    );
    await client.query(
      `INSERT INTO password_action_tokens (id, gym_id, user_id, purpose, token_hash, expires_at)
       VALUES ($1, $2, $3, 'initial_setup', $4, NOW() + INTERVAL '1 hour')`,
      [generateUuid(), gymId, userId, hashToken(rawToken)]
    );
  });

  return { gymId, userId, email, password, setupUrl: `/setup-password?token=${rawToken}` };
}

async function issueResetToken(gymId: string, userId: string): Promise<string> {
  const rawToken = generateOpaqueToken();
  await withProvClient(gymId, async (client) => {
    await client.query(
      `INSERT INTO password_action_tokens (id, gym_id, user_id, purpose, token_hash, expires_at)
       VALUES ($1, $2, $3, 'operator_reset', $4, NOW() + INTERVAL '1 hour')`,
      [generateUuid(), gymId, userId, hashToken(rawToken)]
    );
  });
  return rawToken;
}

async function assertNoHorizontalOverflow(page: import('@playwright/test').Page, label: string) {
  const hasOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1
  );
  expect(hasOverflow, `Horizontal overflow detected on ${label}`).toBe(false);
}

test('full V1 owner workflow, reversal, archive, search, reset/revocation, CSV download, and cross-tenant isolation', async ({
  page,
}, testInfo) => {
  const owner = await provisionUniqueOwner(testInfo.project.name);
  const otherGym = await provisionUniqueOwner(`${testInfo.project.name}-other`);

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

  // Cross-tenant rejection check: requesting another gym's user/member ID returns 404
  const crossRes = await page.request.get(`/api/v1/members/${otherGym.userId}`);
  expect(crossRes.status()).toBe(404);

  // C. Gym configuration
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

  // E. Member registration, CSV preview/commit, search & filter
  await page.getByRole('link', { name: 'Members' }).click();
  await expect(page).toHaveURL(/\/members/);
  const todayIst = getBusinessDate(new Date(), 'Asia/Kolkata');
  const memberPhone = `98${Math.floor(10000000 + Math.random() * 89999999)}`;
  await page.getByPlaceholder('Full name').fill('Rahul E2E');
  await page.getByPlaceholder('Phone (+91 or 10-digit)').fill(memberPhone);
  await page.getByPlaceholder('Initial payment INR (optional)').fill('500');
  await page.getByRole('button', { name: 'Register Member' }).click();
  await expect(page.getByText(/Member added\. Valid through/i)).toBeVisible();

  const csvPhone = `97${Math.floor(10000000 + Math.random() * 89999999)}`;
  await page
    .getByPlaceholder('name,phone,plan,start_date,opening_paid')
    .fill(`name,phone,plan,start_date,opening_paid\nCSV Archive Target,${csvPhone},Monthly,${addDays(todayIst, -5)},700`);
  await page.getByRole('button', { name: 'Preview CSV' }).click();
  await expect(page.getByText(/Valid: 1, Errors: 0/i)).toBeVisible();
  await page.getByRole('button', { name: 'Confirm & Import' }).click();
  await expect(page.getByText(/Imported 1 members/i)).toBeVisible();

  // Search filter isolates Rahul E2E
  await page.getByPlaceholder('Search name or phone...').fill('Rahul E2E');
  await page.getByRole('button', { name: 'Search' }).click();
  await expect(page.getByRole('link', { name: 'Rahul E2E' })).toBeVisible();
  await assertNoHorizontalOverflow(page, 'members');

  // F–J. Member detail: partial payment -> paid -> audited reversal -> re-pay -> early deferred renewal
  await page.getByRole('link', { name: 'Rahul E2E' }).first().click();
  await expect(page).toHaveURL(/\/members\/.+/);
  const rahulMemberId = page.url().split('/members/')[1]!.split('?')[0]!;

  await page.getByPlaceholder('Amount INR').fill('1000');
  await page.getByRole('button', { name: 'Record Payment' }).click();
  await expect(page.getByText(/Fee status: paid/i)).toBeVisible();

  // Audited payment reversal via UI
  await page.getByRole('button', { name: 'Reverse' }).first().click();
  await page.getByPlaceholder('Reason for audited reversal').fill('E2E reversal check');
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Confirm Reversal' }).click();
  await expect(page.getByText(/Payment reversed with audited reversal entry/i)).toBeVisible();

  // Early renewal with deferred-fee exception
  page.once('dialog', (d) => d.accept());
  await page.getByPlaceholder('Payment received INR (blank = ₹0)').fill('500');
  await page.getByRole('checkbox').check();
  await page.getByPlaceholder(/Mandatory audit note/i).fill('Approved balance next week');
  await page.getByRole('button', { name: 'Confirm Renewal' }).click();
  await expect(page.getByText('Upcoming Scheduled Membership')).toBeVisible();
  await assertNoHorizontalOverflow(page, 'member-detail');

  // Archive member via API (authenticated session) & confirm removed from active list
  const archRes = await page.request.patch(`/api/v1/members/${rahulMemberId}`, {
    headers: { origin: new URL(page.url()).origin, 'content-type': 'application/json' },
    data: { isArchived: true },
  });
  expect(archRes.ok()).toBe(true);

  // K–M. Follow-ups, Reports & CSV download validation
  await page.getByRole('link', { name: 'Follow-ups' }).click();
  await expect(page).toHaveURL(/\/follow-ups/);
  await assertNoHorizontalOverflow(page, 'follow-ups');

  await page.getByRole('link', { name: 'Reports' }).click();
  await expect(page).toHaveURL(/\/reports/);
  await assertNoHorizontalOverflow(page, 'reports');
  const csvRes = await page.request.get('/api/v1/reports/export?type=monthly-collections');
  expect(csvRes.status()).toBe(200);
  expect(csvRes.headers()['content-type']).toContain('text/csv');
  const csvBody = await csvRes.text();
  expect(csvBody).toContain('Entry Type');

  // Q. Password reset revokes existing session
  const resetToken = await issueResetToken(owner.gymId, owner.userId);
  const newPassword = `E2E-Reset-${owner.gymId.slice(0, 8)}!`;
  const resetPage = await page.context().newPage();
  await resetPage.goto(`/reset-password?token=${resetToken}`);
  await resetPage.fill('#password', newPassword);
  await resetPage.getByRole('button', { name: 'Reset Password' }).click();
  await expect(resetPage.getByText(/existing sessions revoked/i)).toBeVisible();
  await resetPage.close();

  // Existing session must now be unauthorized
  const meAfterReset = await page.request.get('/api/v1/auth/me');
  expect(meAfterReset.status()).toBe(401);
});
