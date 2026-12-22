/**
 * Repeatable synthetic demo dataset generator (Mission 3.0 — Section 14).
 * Uses ONLY clearly fictional Indian gym data (+9198000000xx).
 * Requires explicit --confirm-demo flag so it cannot accidentally touch real data.
 *
 * Usage:
 *   npx tsx src/scripts/seed-demo.ts --confirm-demo
 */
import { loadEnvFile } from '../lib/env';
import { addDays, calculateInclusiveEndDate, getBusinessDate } from '../lib/dates';
import { closeAllPools, getPool, withTenantTx } from '../lib/db';
import { generateOpaqueToken, generateUuid, hashToken } from '../modules/auth/tokens';
import { createPlan } from '../modules/plans/service';
import { registerMemberWithPlan } from '../modules/members/service';
import { recordManualPayment, renewMembership } from '../modules/fees/service';

loadEnvFile();

async function main() {
  if (!process.argv.includes('--confirm-demo')) {
    console.error('Refusing to run without --confirm-demo flag (synthetic demo data only).');
    process.exit(1);
  }

  const gymId = generateUuid();
  const userId = generateUuid();
  const rawToken = generateOpaqueToken();
  const tokenHash = hashToken(rawToken);
  const email = `demo-${gymId.slice(0, 8)}@demo.smartgym.local`;
  const todayIst = getBusinessDate(new Date(), 'Asia/Kolkata');

  const prov = await getPool('provision').connect();
  try {
    await prov.query('BEGIN');
    await prov.query("SELECT set_config('app.current_gym_id', $1, true)", [gymId]);
    await prov.query(
      `INSERT INTO gyms (id, name, phone_e164, address, timezone, currency_code, operating_mode)
       VALUES ($1, 'DEMO — Iron Hub Fitness (Synthetic)', '+919800000000', 'Demo Lane, Bengaluru (Fictional)', 'Asia/Kolkata', 'INR', 'standalone')`,
      [gymId]
    );
    await prov.query(
      `INSERT INTO users (id, gym_id, email, full_name, password_hash, role, is_active)
       VALUES ($1, $2, $3, 'Demo Owner', NULL, 'owner', TRUE)`,
      [userId, gymId, email]
    );
    await prov.query(
      `INSERT INTO password_action_tokens (id, gym_id, user_id, purpose, token_hash, expires_at)
       VALUES ($1, $2, $3, 'initial_setup', $4, NOW() + INTERVAL '24 hours')`,
      [generateUuid(), gymId, userId, tokenHash]
    );
    await prov.query('COMMIT');
  } catch (err) {
    await prov.query('ROLLBACK');
    throw err;
  } finally {
    prov.release();
  }

  const monthly = await createPlan(gymId, userId, { name: 'Monthly', durationDays: 30, priceRupees: '1500' });
  const quarterly = await createPlan(gymId, userId, { name: 'Quarterly', durationDays: 90, priceRupees: '4000' });

  // Active member (paid)
  await registerMemberWithPlan(gymId, userId, {
    fullName: 'Aarav Mehta (Demo)',
    phone: '+919800000001',
    planId: monthly.id,
    startDate: addDays(todayIst, -5),
    initialPaymentRupees: '1500',
  });

  // Expiring soon (D-2, partially paid)
  const expiring = await registerMemberWithPlan(gymId, userId, {
    fullName: 'Diya Verma (Demo)',
    phone: '+919800000002',
    planId: monthly.id,
    startDate: addDays(todayIst, -27),
    initialPaymentRupees: '500',
  });

  // Expired (unpaid)
  await registerMemberWithPlan(gymId, userId, {
    fullName: 'Kabir Nair (Demo)',
    phone: '+919800000003',
    planId: monthly.id,
    startDate: addDays(todayIst, -33),
  });

  // Active with scheduled future renewal
  const early = await registerMemberWithPlan(gymId, userId, {
    fullName: 'Ananya Joshi (Demo)',
    phone: '+919800000004',
    planId: quarterly.id,
    startDate: addDays(todayIst, -85),
    initialPaymentRupees: '4000',
  });
  await renewMembership(gymId, userId, {
    membershipId: early.membershipId,
    planId: monthly.id,
    renewalIdempotencyKey: `demo-early-${early.membershipId}`,
    paymentRupees: '1500',
  });

  // Record a second partial payment on expiring member to show multi-payment history
  await recordManualPayment(gymId, userId, {
    feeId: expiring.feeId,
    amountRupees: '500',
    paymentDate: todayIst,
    paymentMethodNote: 'demo_cash',
    idempotencyKey: `demo-pay2-${expiring.feeId}`,
  });

  // Ensure demo summary knows it's synthetic
  await withTenantTx('app', gymId, async (client) => {
    await client.query(
      `INSERT INTO audit_logs (id, gym_id, actor_user_id, actor_type, action, entity_type, entity_id, metadata)
       VALUES ($1, $2, NULL, 'operator', 'demo_dataset_seeded', 'gym', $2, $3::jsonb)`,
      [generateUuid(), gymId, JSON.stringify({ end_example: calculateInclusiveEndDate(todayIst, 30) })]
    );
  });

  const baseUrl = process.env.APP_BASE_URL ?? 'http://localhost:3000';
  console.log('Synthetic demo gym created.');
  console.log(`Gym ID: ${gymId}`);
  console.log(`Demo Owner Email: ${email}`);
  console.log(`Setup URL (24h, single-use): ${baseUrl}/setup-password?token=${rawToken}`);
  await closeAllPools();
}

main().catch(async (err) => {
  console.error('Demo seed failed:', err);
  await closeAllPools();
  process.exit(1);
});
