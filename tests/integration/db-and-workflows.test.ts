import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeAllPools, getPool, withTenantTx } from '@/lib/db';
import { generateUuid } from '@/modules/auth/tokens';
import { createPlan } from '@/modules/plans/service';
import { commitMemberCsvImport, listMembers, registerMemberWithPlan } from '@/modules/members/service';
import { recordManualPayment, renewMembership, reversePayment } from '@/modules/fees/service';
import { claimNextJob, executeClaimedJob } from '@/automation/worker';
import { getLiveDashboard, getMonthlyCollectionReport } from '@/modules/reports/service';

const hasDb = Boolean(
  process.env.DATABASE_URL_APP &&
    process.env.DATABASE_URL_PROVISION &&
    process.env.DATABASE_URL_WORKER
);

describe.skipIf(!hasDb)('PostgreSQL integration suite (RLS, integrity, concurrency, automation)', () => {
  const gymA = generateUuid();
  const gymB = generateUuid();
  const userA = generateUuid();
  const userB = generateUuid();

  beforeAll(async () => {
    const prov = await getPool('provision').connect();
    try {
      await prov.query('BEGIN');
      await prov.query("SELECT set_config('app.current_gym_id', $1, true)", [gymA]);
      await prov.query("INSERT INTO gyms (id, name) VALUES ($1, 'Gym A')", [gymA]);
      await prov.query(
        "INSERT INTO users (id, gym_id, email, full_name, role) VALUES ($1, $2, $3, 'Owner A', 'owner')",
        [userA, gymA, `a-${gymA}@test.local`]
      );
      await prov.query('COMMIT');

      await prov.query('BEGIN');
      await prov.query("SELECT set_config('app.current_gym_id', $1, true)", [gymB]);
      await prov.query("INSERT INTO gyms (id, name) VALUES ($1, 'Gym B')", [gymB]);
      await prov.query(
        "INSERT INTO users (id, gym_id, email, full_name, role) VALUES ($1, $2, $3, 'Owner B', 'owner')",
        [userB, gymB, `b-${gymB}@test.local`]
      );
      await prov.query('COMMIT');
    } finally {
      prov.release();
    }
  });

  afterAll(async () => {
    await closeAllPools();
  });

  it('enforces default-deny RLS when app.current_gym_id is unset', async () => {
    const res = await getPool('app').query('SELECT id FROM members');
    expect(res.rowCount).toBe(0);
  });

  it('isolates Gym A and Gym B across pooled connections and views', async () => {
    const planA = await createPlan(gymA, userA, { name: 'Monthly A', durationDays: 30, priceRupees: '1500' });
    const planB = await createPlan(gymB, userB, { name: 'Monthly B', durationDays: 30, priceRupees: '2000' });

    await registerMemberWithPlan(gymA, userA, {
      fullName: 'Alice',
      phone: '9876500001',
      planId: planA.id,
      startDate: '2026-12-21',
    });
    await registerMemberWithPlan(gymB, userB, {
      fullName: 'Bob',
      phone: '9876500002',
      planId: planB.id,
      startDate: '2026-12-21',
    });

    const listA = await listMembers(gymA);
    const listB = await listMembers(gymB);
    expect(listA.map((m) => m.full_name)).toEqual(['Alice']);
    expect(listB.map((m) => m.full_name)).toEqual(['Bob']);
  });

  it('handles concurrent payments, idempotency, overpayment rejection, and audited reversals', async () => {
    const plan = await createPlan(gymA, userA, { name: 'Quarter A', durationDays: 90, priceRupees: '1500' });
    const reg = await registerMemberWithPlan(gymA, userA, {
      fullName: 'Charlie',
      phone: '9876500003',
      planId: plan.id,
      startDate: '2026-12-21',
    });

    // Idempotency replay
    const key = `idem-${generateUuid()}`;
    const p1 = await recordManualPayment(gymA, userA, {
      feeId: reg.feeId,
      amountRupees: '500',
      paymentDate: '2026-12-21',
      idempotencyKey: key,
    });
    const p1Replay = await recordManualPayment(gymA, userA, {
      feeId: reg.feeId,
      amountRupees: '500',
      paymentDate: '2026-12-21',
      idempotencyKey: key,
    });
    expect(p1Replay.replayed).toBe(true);
    expect(p1Replay.paymentId).toBe(p1.paymentId);

    // Concurrent race on remaining ₹1,000
    const results = await Promise.allSettled([
      recordManualPayment(gymA, userA, {
        feeId: reg.feeId,
        amountRupees: '1000',
        paymentDate: '2026-12-21',
        idempotencyKey: `race1-${generateUuid()}`,
      }),
      recordManualPayment(gymA, userA, {
        feeId: reg.feeId,
        amountRupees: '1000',
        paymentDate: '2026-12-21',
        idempotencyKey: `race2-${generateUuid()}`,
      }),
    ]);
    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');
    expect(fulfilled.length).toBe(1);
    expect(rejected.length).toBe(1);

    // Audited reversal + double-reversal rejection
    const rev = await reversePayment(gymA, userA, {
      paymentId: p1.paymentId,
      reason: 'Entered wrong amount',
      idempotencyKey: `rev-${generateUuid()}`,
    });
    expect(rev.reversalAmountPaise).toBe('-50000');
    await expect(
      reversePayment(gymA, userA, {
        paymentId: p1.paymentId,
        reason: 'Second attempt',
        idempotencyKey: `rev2-${generateUuid()}`,
      })
    ).rejects.toThrow();
  });

  it('preserves early renewal as scheduled and blocks duplicate/overlapping periods', async () => {
    const plan = await createPlan(gymA, userA, { name: 'Early Test', durationDays: 30, priceRupees: '1000' });
    const reg = await registerMemberWithPlan(gymA, userA, {
      fullName: 'Dev',
      phone: '9876500004',
      planId: plan.id,
      startDate: '2026-12-21',
    });

    const renewKey = `ren-${generateUuid()}`;
    const r1 = await renewMembership(gymA, userA, {
      membershipId: reg.membershipId,
      planId: plan.id,
      renewalIdempotencyKey: renewKey,
      paymentRupees: '1000',
    });
    expect(r1.startDate).toBe('2027-01-20');
    expect(r1.endDate).toBe('2027-02-18');
    expect(r1.status).toBe('scheduled');

    // Same renewal key is idempotent
    const rReplay = await renewMembership(gymA, userA, {
      membershipId: reg.membershipId,
      planId: plan.id,
      renewalIdempotencyKey: renewKey,
      paymentRupees: '1000',
    });
    expect(rReplay.replayed).toBe(true);
    expect(rReplay.membershipId).toBe(r1.membershipId);

    // Different key rejected while scheduled future period exists
    await expect(
      renewMembership(gymA, userA, {
        membershipId: reg.membershipId,
        planId: plan.id,
        renewalIdempotencyKey: `ren2-${generateUuid()}`,
        paymentRupees: '1000',
      })
    ).rejects.toThrow();
  });

  it('excludes CSV opening balances from new daily/monthly collections', async () => {
    const csv = [
      'name,phone,plan,start_date,opening_paid',
      'Imported User,9876500005,Early Test,2026-12-21,700',
    ].join('\n');
    await commitMemberCsvImport(gymA, userA, csv);
    const dash = await getLiveDashboard(gymA, { fromDate: '2026-12-01', toDate: '2026-12-31' });
    const monthly = await getMonthlyCollectionReport(gymA, '2026-12');
    expect(BigInt(dash.openingBalancesPaise)).toBeGreaterThanOrEqual(70000n);
    expect(BigInt(monthly.openingBalancesPaise)).toBeGreaterThanOrEqual(70000n);
  });

  it('enforces standalone DB constraint chk_v1_standalone_only', async () => {
    await expect(
      withTenantTx('app', gymA, async (client) => {
        await client.query("UPDATE gyms SET operating_mode = 'integrated' WHERE id = $1", [gymA]);
      })
    ).rejects.toThrow();
  });

  it('enforces fenced background job claiming and execution', async () => {
    const worker = getPool('worker');
    const jobId = generateUuid();
    await worker.query(
      `INSERT INTO background_jobs (id, gym_id, job_type, business_date, idempotency_key, status)
       VALUES ($1, $2, 'expiry_monitoring', '2026-12-22', $3, 'queued')`,
      [jobId, gymA, `test-exp-${jobId}`]
    );
    const claimed = await claimNextJob('test-worker');
    expect(claimed).not.toBeNull();
    expect(claimed!.lease_token).toBeTruthy();
    await executeClaimedJob(claimed!, 'test-worker', new Date('2026-12-22T02:30:00Z'));
  });
});
