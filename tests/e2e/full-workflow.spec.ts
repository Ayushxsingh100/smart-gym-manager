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

test('GymNiti full V1 owner workflow, reversal, archive, search, WhatsApp reminder, reset/revocation, logout, CSV download, and cross-tenant isolation', async ({
  page,
}, testInfo) => {
  const owner = await provisionUniqueOwner(testInfo.project.name);
  const otherGym = await provisionUniqueOwner(`${testInfo.project.name}-other`);
  const otherPhoneSuffix = String(Math.floor(10000000 + Math.random() * 89999999));
  const otherMember = await seedOtherGymMember(otherGym.gymId, otherPhoneSuffix);
  const isMobile = (page.viewportSize()?.width ?? 1280) <= 820;

  async function goNav(label: 'Home' | 'Members' | 'Fees' | 'Reminders' | 'Plans' | 'Reports' | 'Settings') {
    if (isMobile && ['Plans', 'Reports', 'Settings'].includes(label)) {
      await page.getByRole('button', { name: 'More' }).click();
      await page.locator('#more').getByRole('link', { name: label }).click();
    } else {
      await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: label }).first().click();
    }
  }

  // A. Fresh single-use setup password
  await page.goto(owner.setupUrl);
  await page.fill('#password', owner.password);
  await page.getByRole('button', { name: 'Set Password' }).click();
  await expect(page.getByText(/Password saved/i)).toBeVisible();
  await assertNoHorizontalOverflow(page, 'setup-password');

  // B. Invalid login returns 401 message (never 500) -> valid login
  await page.goto('/login');
  await expect(page.getByRole('heading', { name: 'GymNiti' })).toBeVisible();
  await assertNoHorizontalOverflow(page, 'login');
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

  // C. Gym settings
  await goNav('Settings');
  await expect(page).toHaveURL(/\/setup/);
  await page.fill('#g1', `GymNiti E2E ${testInfo.project.name}`);
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Saved')).toBeVisible();
  await assertNoHorizontalOverflow(page, 'setup');

  // D. Plan creation and editing via GymNiti rack & sheet (scoped selector avoids strict-mode collisions)
  await goNav('Plans');
  await expect(page).toHaveURL(/\/plans/);
  await page.getByRole('button', { name: 'New plan' }).click();
  await page.fill('#p1', 'Monthly');
  await page.fill('#p2', '30');
  await page.fill('#p3', '1500');
  await page.locator('#plan').getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('#plan')).toBeHidden();
  await expect(page.locator('#ok')).toBeHidden();
  await expect(page.locator('.peg').getByRole('heading', { name: 'Monthly' })).toBeVisible();
  await page.getByRole('button', { name: 'Edit' }).first().click();
  await page.locator('#plan').getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('#plan')).toBeHidden();
  await expect(page.locator('#ok')).toBeHidden();
  await assertNoHorizontalOverflow(page, 'plans');

  // E. Member registration, CSV preview/commit, search & filter
  await goNav('Members');
  await expect(page).toHaveURL(/\/members/);
  const todayIst = getBusinessDate(new Date(), 'Asia/Kolkata');
  const memberPhone = `98${Math.floor(10000000 + Math.random() * 89999999)}`;
  await page.getByRole('button', { name: 'Add member' }).click();
  await page.fill('#a1', 'Rahul E2E');
  await page.fill('#a2', memberPhone);
  await page.fill('#a5', '500');
  await page.locator('#add').getByRole('button', { name: 'Add member' }).click();
  await expect(page.locator('#add')).toBeHidden();
  await expect(page.locator('#ok')).toBeHidden();
  await expect(page.getByRole('link', { name: 'Rahul E2E' })).toBeVisible();

  // CSV Import via ... popover -> Add from list
  const csvPhone = `97${Math.floor(10000000 + Math.random() * 89999999)}`;
  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('button', { name: 'Add from list' }).click();
  await page.fill(
    '#cs',
    `name,phone,plan,start_date,opening_paid\nCSV Archive Target,${csvPhone},Monthly,${addDays(todayIst, -5)},700`
  );
  await page.getByRole('button', { name: 'Check' }).click();
  await expect(page.locator('#import').getByText('CSV Archive Target', { exact: true })).toBeVisible();
  await page.locator('#import').getByRole('button', { name: 'Add 1' }).click();
  await expect(page.locator('#import')).toBeHidden();
  await expect(page.locator('#ok')).toBeHidden();
  await expect(page.getByRole('link', { name: 'CSV Archive Target' })).toBeVisible();
  await assertNoHorizontalOverflow(page, 'members-after-import');

  // Search filter isolates Rahul E2E (waits for server-side debounced response)
  await page.fill('#msearch', 'Rahul E2E');
  await expect(page.getByRole('link', { name: 'Rahul E2E' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'CSV Archive Target' })).toBeHidden();
  await assertNoHorizontalOverflow(page, 'members');

  // F–J. Member detail: collect remaining ₹1,000 -> undo payment -> early deferred renewal
  await page.getByRole('link', { name: 'Rahul E2E' }).first().click();
  await expect(page).toHaveURL(/\/members\/.+/);
  const rahulMemberId = page.url().split('/members/')[1]!.split('?')[0]!;

  await page.getByRole('button', { name: /Collect/i }).click();
  await page.locator('#pay').getByRole('button', { name: /Received/i }).click();
  await expect(page.locator('#pay')).toBeHidden();
  await expect(page.locator('#ok')).toBeHidden();
  await expect(page.getByText('Paid').first()).toBeVisible();

  // Audited payment undo via UI sheet
  await page.getByRole('button', { name: 'Undo' }).first().click();
  await page.fill('#rev-r', 'E2E reversal check');
  await page.locator('#reverse').getByRole('button', { name: 'Undo' }).click();
  await expect(page.locator('#reverse')).toBeHidden();
  await expect(page.getByText(/undone/i).first()).toBeVisible();

  // Early renewal with realistic keyboard input on #rr + assertion + "later" switch + audit note
  const rr = page.locator('#rr');
  await rr.click();
  await rr.press('Control+a');
  await rr.press('Backspace');
  await rr.pressSequentially('500');
  await expect(rr).toHaveValue('500');
  await page.locator('#rl').check();
  await page.fill('#rn', 'Approved balance next week');
  await page.getByRole('button', { name: 'Renew' }).click();
  await expect(page.locator('#ok')).toBeHidden();
  await expect(page.getByText('Next plan')).toBeVisible();
  await assertNoHorizontalOverflow(page, 'member-detail');

  // Seed a pending manual WhatsApp reminder BEFORE archiving
  await seedFollowUpTask(owner.gymId, rahulMemberId, todayIst);

  // K. WhatsApp manual click-to-chat reminder (intercept window.open; never send real message) & outcome
  await goNav('Reminders');
  await expect(page).toHaveURL(/\/follow-ups/);
  await expect(page.getByText('Rahul E2E')).toBeVisible();
  await page.evaluate(() => {
    (window as unknown as { __openedWaUrl?: string }).__openedWaUrl = '';
    window.open = (url?: string | URL) => {
      (window as unknown as { __openedWaUrl?: string }).__openedWaUrl = String(url ?? '');
      return null;
    };
  });
  await page.getByRole('button', { name: 'Send on WhatsApp' }).first().click();
  await expect(page.getByText('What happened?')).toBeVisible();
  const waUrl = await page.evaluate(() => (window as unknown as { __openedWaUrl?: string }).__openedWaUrl ?? '');
  expect(waUrl).toMatch(/^https:\/\/wa\.me\/91\d{10}\?text=/);
  await page.getByRole('button', { name: 'Renewed' }).first().click();
  await expect(page.getByText(/Renewed saved/i)).toBeVisible();
  await assertNoHorizontalOverflow(page, 'follow-ups');

  // Archive member via API (authenticated session)
  const archRes = await page.request.patch(`/api/v1/members/${rahulMemberId}`, {
    headers: { origin: appOrigin, 'content-type': 'application/json' },
    data: { isArchived: true },
  });
  expect(archRes.ok()).toBe(true);

  // L–M. Reports & CSV download validation
  await goNav('Reports');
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

  if (isMobile) {
    await page.getByRole('button', { name: 'More' }).click();
    await page.locator('#more').getByRole('button', { name: 'Log out' }).click();
  } else {
    await page.getByRole('button', { name: 'Log out' }).click();
  }
  await expect(page).toHaveURL(/\/login/);
  const meAfterLogout = await page.request.get('/api/v1/auth/me');
  expect(meAfterLogout.status()).toBe(401);
  await page.goto('/dashboard');
  await expect(page).toHaveURL(/\/login/);
});
