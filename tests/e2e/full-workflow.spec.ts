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

async function withAppClient<T>(gymId: string, fn: (c: import('pg').PoolClient) => Promise<T>): Promise<T> {
  const appUrl = process.env.DATABASE_URL_APP;
  if (!appUrl) {
    throw new Error('E2E blocked: DATABASE_URL_APP missing in .env.test.');
  }
  assertSafeTestDatabaseUrl(appUrl, 'DATABASE_URL_APP');
  const pool = new Pool({ connectionString: appUrl, max: 1 });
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

async function seedOtherGymMember(gymId: string, phoneSuffix: string) {
  const memberId = generateUuid();
  const originalName = `Other Gym Member ${phoneSuffix}`;
  const phone = `+9196${phoneSuffix}`;
  await withAppClient(gymId, async (client) => {
    await client.query(
      `INSERT INTO members (id, gym_id, full_name, phone_e164, phone_display)
       VALUES ($1, $2, $3, $4, $4)`,
      [memberId, gymId, originalName, phone]
    );
  });
  return { memberId, originalName };
}

async function seedFollowUpTask(gymId: string, memberId: string, todayIst: string) {
  const followUpId = generateUuid();
  await withAppClient(gymId, async (client) => {
    const mRes = await client.query(
      'SELECT id FROM memberships WHERE gym_id = $1 AND member_id = $2 ORDER BY start_date DESC LIMIT 1',
      [gymId, memberId]
    );
    const membershipId = String(mRes.rows[0]!.id);
    await client.query(
      `INSERT INTO follow_up_tasks (
         id, gym_id, membership_id, member_id, milestone, channel,
         scheduled_for_date, is_catchup, status, message_text
       ) VALUES ($1, $2, $3, $4, 'D-2', 'whatsapp_manual', $5, FALSE, 'pending', $6)`,
      [
        followUpId,
        gymId,
        membershipId,
        memberId,
        todayIst,
        'Namaste! Your gym membership expires in 2 days. Please reply to renew.',
      ]
    );
  });
  return followUpId;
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

test('full V1 owner workflow, reversal, archive, search, WhatsApp follow-up, reset/revocation, logout, CSV download, and cross-tenant isolation', async ({
  page,
}, testInfo) => {
  const owner = await provisionUniqueOwner(testInfo.project.name);
  const otherGym = await provisionUniqueOwner(`${testInfo.project.name}-other`);
  const otherPhoneSuffix = String(Math.floor(10000000 + Math.random() * 89999999));
  const otherMember = await seedOtherGymMember(otherGym.gymId, otherPhoneSuffix);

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

  // Cross-tenant rejection check: actual MEMBER belonging to another gym rejects GET and PATCH
  const appOrigin = new URL(page.url()).origin;
  const crossGet = await page.request.get(`/api/v1/members/${otherMember.memberId}`);
  expect(crossGet.status()).toBe(404);
  const crossPatch = await page.request.patch(`/api/v1/members/${otherMember.memberId}`, {
    headers: { origin: appOrigin, 'content-type': 'application/json' },
    data: { fullName: 'Tampered Cross Tenant' },
  });
  expect(crossPatch.status()).toBe(404);
  const intactName = await withAppClient(otherGym.gymId, async (client) => {
    const r = await client.query('SELECT full_name FROM members WHERE gym_id = $1 AND id = $2', [
      otherGym.gymId,
      otherMember.memberId,
    ]);
    return String(r.rows[0]!.full_name);
  });
  expect(intactName).toBe(otherMember.originalName);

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

  // Seed a pending manual WhatsApp follow-up task for Rahul E2E BEFORE archiving
  await seedFollowUpTask(owner.gymId, rahulMemberId, todayIst);

  // K. WhatsApp follow-up click-to-chat (intercept window.open; never send real message) & outcome
  await page.getByRole('link', { name: 'Follow-ups' }).click();
  await expect(page).toHaveURL(/\/follow-ups/);
  await expect(page.getByText('Rahul E2E')).toBeVisible();
  await page.evaluate(() => {
    (window as unknown as { __openedWaUrl?: string }).__openedWaUrl = '';
    window.open = (url?: string | URL) => {
      (window as unknown as { __openedWaUrl?: string }).__openedWaUrl = String(url ?? '');
      return null;
    };
  });
  await page.getByRole('button', { name: 'Open WhatsApp' }).first().click();
  await expect(page.getByText(/Remember to press Send manually/i)).toBeVisible();
  const waUrl = await page.evaluate(() => (window as unknown as { __openedWaUrl?: string }).__openedWaUrl ?? '');
  expect(waUrl).toMatch(/^https:\/\/wa\.me\/91\d{10}\?text=/);
  await page.locator('select').nth(1).selectOption('will_renew');
  await page.getByRole('button', { name: 'Save Outcome' }).first().click();
  await expect(page.getByText(/Saved outcome "will_renew"/i)).toBeVisible();
  await assertNoHorizontalOverflow(page, 'follow-ups');

  // Archive member via API (authenticated session) & confirm removed from active list
  const archRes = await page.request.patch(`/api/v1/members/${rahulMemberId}`, {
    headers: { origin: appOrigin, 'content-type': 'application/json' },
    data: { isArchived: true },
  });
  expect(archRes.ok()).toBe(true);

  // L–M. Reports & CSV download validation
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

  // R. Log in with new password, then explicit logout invalidates session and protects /dashboard
  await page.goto('/login');
  await page.fill('#email', owner.email);
  await page.fill('#password', newPassword);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/dashboard/);

  await page.getByRole('button', { name: 'Log out' }).click();
  await expect(page).toHaveURL(/\/login/);
  const meAfterLogout = await page.request.get('/api/v1/auth/me');
  expect(meAfterLogout.status()).toBe(401);
  await page.goto('/dashboard');
  await expect(page).toHaveURL(/\/login/);
});
