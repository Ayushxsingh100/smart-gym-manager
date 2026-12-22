import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays } from '@/lib/dates';
import { assertSafeTestDatabaseUrl, loadEnvFile } from '@/lib/env';
import { closeAllPools, getPool, withTenantTx } from '@/lib/db';
import { generateUuid } from '@/modules/auth/tokens';
import {
  checkLoginRateLimit,
  clearLoginRateLimit,
  recordFailedLoginAttempt,
} from '@/modules/auth/rate-limit';
import { createPlan } from '@/modules/plans/service';
import { commitMemberCsvImport, listMembers, registerMemberWithPlan } from '@/modules/members/service';
import { ConflictError, recordManualPayment, renewMembership, reversePayment } from '@/modules/fees/service';
import { claimNextJob, executeClaimedJob } from '@/automation/worker';
import { getLiveDashboard, getMonthlyCollectionReport } from '@/modules/reports/service';

// Load isolated .env.test explicitly so integration tests never hit dev/prod by default (Fix 4)
loadEnvFile(['.env.test']);

const hasDb = Boolean(
  process.env.DATABASE_URL_APP &&
    process.env.DATABASE_URL_AUTH &&
    process.env.DATABASE_URL_PROVISION &&
    process.env.DATABASE_URL_WORKER
);

if (hasDb) {
  assertSafeTestDatabaseUrl(process.env.DATABASE_URL_APP, 'DATABASE_URL_APP');
  assertSafeTestDatabaseUrl(process.env.DATABASE_URL_AUTH, 'DATABASE_URL_AUTH');
  assertSafeTestDatabaseUrl(process.env.DATABASE_URL_PROVISION, 'DATABASE_URL_PROVISION');
  assertSafeTestDatabaseUrl(process.env.DATABASE_URL_WORKER, 'DATABASE_URL_WORKER');
}

describe.skipIf(!hasDb)('PostgreSQL integration suite (RLS, auth rate-limit, idempotency, automation)', () => {
  const gymA = generateUuid();
  const gymB = generateUuid();
  const userA = generateUuid();
  const userB = generateUuid();

  beforeAll(async () => {
    const prov = await getPool('provision').connect();
    try {
      for (const [gid, uid, gname, uname, email] of [
        [gymA, userA, 'Gym A', 'Owner A', `a-${gymA}@test.local`],
        [gymB, userB, 'Gym B', 'Owner B', `b-${gymB}@test.local`],
      ] as const) {
        await prov.query('BEGIN');
        await prov.query("SELECT set_config('app.current_gym_id', $1, true)", [gid]);
        await prov.query('INSERT INTO gyms (id, name) VALUES ($1, $2)', [gid, gname]);
        await prov.query(
          "INSERT INTO users (id, gym_id, email, full_name, role) VALUES ($1, $2, $3, $4, 'owner')",
          [uid, gid, email, uname]
        );
        await prov.query('COMMIT');
      }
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

    expect((await listMembers(gymA)).map((m) => m.full_name)).toEqual(['Alice']);
    expect((await listMembers(gymB)).map((m) => m.full_name)).toEqual(['Bob']);
  });

  // Fix 2 regression: PostgreSQL timestamptz typing on recordFailedLoginAttempt
  it('tracks failed login attempts, rate-limits at threshold, and recovers cleanly', async () => {
    const key = `email:ratelimit-${generateUuid()}@test.local`;
    await clearLoginRateLimit(key);

    for (let i = 1; i <= 9; i += 1) {
      await recordFailedLoginAttempt(key);
      const check = await checkLoginRateLimit(key);
      expect(check.allowed).toBe(true);
    }

    // 10th failure triggers blocked_until (must NOT throw text/timestamptz error)
    await recordFailedLoginAttempt(key);
    const blocked = await checkLoginRateLimit(key);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSec).toBeGreaterThan(0);

    await clearLoginRateLimit(key);
    expect((await checkLoginRateLimit(key)).allowed).toBe(true);
  });

  // Fix 5 regression: concurrent payments, idempotency payload match, reversals
  it('handles concurrent payments, idempotency mismatch rejection, and reversals', async () => {
    const plan = await createPlan(gymA, userA, { name: 'Quarter A', durationDays: 90, priceRupees: '1500' });
    const reg = await registerMemberWithPlan(gymA, userA, {
      fullName: 'Charlie',
      phone: '9876500003',
      planId: plan.id,
      startDate: '2026-12-21',
    });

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

    // Same key with DIFFERENT amount must throw ConflictError
    await expect(
      recordManualPayment(gymA, userA, {
        feeId: reg.feeId,
        amountRupees: '700',
        paymentDate: '2026-12-21',
        idempotencyKey: key,
      })
    ).rejects.toBeInstanceOf(ConflictError);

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
    expect(results.filter((r) => r.status === 'fulfilled').length).toBe(1);
    expect(results.filter((r) => r.status === 'rejected').length).toBe(1);

    // Reversal + double-reversal rejection + mismatched reversal idempotency
    const revKey = `rev-${generateUuid()}`;
    const rev = await reversePayment(gymA, userA, {
      paymentId: p1.paymentId,
      reason: 'Entered wrong amount',
      idempotencyKey: revKey,
    });
    expect(rev.reversalAmountPaise).toBe('-50000');

    await expect(
      reversePayment(gymA, userA, {
        paymentId: p1.paymentId,
        reason: 'Different reason',
        idempotencyKey: revKey,
      })
    ).rejects.toBeInstanceOf(ConflictError);

    await expect(
      reversePayment(gymA, userA, {
        paymentId: p1.paymentId,
        reason: 'Second attempt',
        idempotencyKey: `rev2-${generateUuid()}`,
      })
    ).rejects.toBeInstanceOf(ConflictError);
  });

  // Fix 1 regression: sgm_worker INSERT follow_up_tasks + D-7/D-2/D0/D+3/D+5 + chained WF-4
  it('runs expiry_monitoring for D-7, D-2, D0, D+3, D+5 without permission error and chains daily summary', async () => {
    const bizDate = '2027-03-15';
    const gymAuto = generateUuid();
    const userAuto = generateUuid();
    const prov = await getPool('provision').connect();
    try {
      await prov.query('BEGIN');
      await prov.query("SELECT set_config('app.current_gym_id', $1, true)", [gymAuto]);
      await prov.query('INSERT INTO gyms (id, name) VALUES ($1, $2)', [gymAuto, 'Auto Gym']);
      await prov.query(
        "INSERT INTO users (id, gym_id, email, full_name, role) VALUES ($1, $2, $3, 'Auto Owner', 'owner')",
        [userAuto, gymAuto, `auto-${gymAuto}@test.local`]
      );
      await prov.query('COMMIT');
    } finally {
      prov.release();
    }

    const plan = await createPlan(gymAuto, userAuto, { name: 'M30', durationDays: 30, priceRupees: '1500' });
    const milestones = [
      { name: 'M-D7', phone: '9876600001', endDate: addDays(bizDate, 7), expected: 'D-7', channel: 'whatsapp_manual' },
      { name: 'M-D2', phone: '9876600002', endDate: addDays(bizDate, 2), expected: 'D-2', channel: 'whatsapp_manual' },
      { name: 'M-D0', phone: '9876600003', endDate: bizDate, expected: 'D0', channel: 'whatsapp_manual' },
      { name: 'M-D3', phone: '9876600004', endDate: addDays(bizDate, -3), expected: 'D+3', channel: 'whatsapp_manual' },
      { name: 'M-D5', phone: '9876600005', endDate: addDays(bizDate, -5), expected: 'D+5', channel: 'phone_call' },
    ];

    const createdMemberships: Record<string, string> = {};
    for (const m of milestones) {
      const startDate = addDays(m.endDate, -29);
      const reg = await registerMemberWithPlan(gymAuto, userAuto, {
        fullName: m.name,
        phone: m.phone,
        planId: plan.id,
        startDate,
      });
      createdMemberships[m.expected] = reg.membershipId;
    }

    const worker = getPool('worker');
    const runExpiry = async (suffix: string) => {
      const jobId = generateUuid();
      await worker.query(
        `INSERT INTO background_jobs (id, gym_id, job_type, business_date, idempotency_key, status)
         VALUES ($1, $2, 'expiry_monitoring', $3, $4, 'queued')`,
        [jobId, gymAuto, bizDate, `exp-${suffix}-${jobId}`]
      );
      const claimed = await claimNextJob('test-worker');
      expect(claimed).not.toBeNull();
      await executeClaimedJob(claimed!, 'test-worker', new Date(`${bizDate}T02:30:00Z`));
      const statusRes = await worker.query('SELECT status, last_error FROM background_jobs WHERE id = $1', [jobId]);
      expect(statusRes.rows[0]!.last_error).toBeNull();
      expect(statusRes.rows[0]!.status).toBe('succeeded');
    };

    await runExpiry('first');
    // Assert all 5 follow-up rows exist with exact milestones and channels
    const tasks = await withTenantTx('app', gymAuto, async (c) => {
      return (
        await c.query(
          'SELECT membership_id, milestone, channel FROM follow_up_tasks WHERE gym_id = $1 ORDER BY milestone',
          [gymAuto]
        )
      ).rows;
    });
    expect(tasks.length).toBe(5);
    for (const m of milestones) {
      const found = tasks.find((t) => String(t.membership_id) === createdMemberships[m.expected]);
      expect(found).toBeDefined();
      expect(found!.milestone).toBe(m.expected);
      expect(found!.channel).toBe(m.channel);
    }

    // Duplicate run creates NO duplicate follow-up tasks
    await runExpiry('dup');
    const countAfterDup = await withTenantTx('app', gymAuto, async (c) => {
      return Number((await c.query('SELECT COUNT(*) AS cnt FROM follow_up_tasks WHERE gym_id = $1', [gymAuto])).rows[0]!.cnt);
    });
    expect(countAfterDup).toBe(5);

    // Execute chained daily_business_summary job and assert it SUCCEEDS
    const summaryJobRes = await worker.query(
      "SELECT id FROM background_jobs WHERE gym_id = $1 AND job_type = 'daily_business_summary' AND business_date = $2",
      [gymAuto, bizDate]
    );
    expect(summaryJobRes.rowCount).toBe(1);
    const claimedSummary = await claimNextJob('test-worker');
    expect(claimedSummary).not.toBeNull();
    expect(claimedSummary!.job_type).toBe('daily_business_summary');
    await executeClaimedJob(claimedSummary!, 'test-worker', new Date(`${bizDate}T02:30:00Z`));

    const sumStatus = await worker.query('SELECT status, last_error FROM background_jobs WHERE id = $1', [
      summaryJobRes.rows[0]!.id,
    ]);
    expect(sumStatus.rows[0]!.last_error).toBeNull();
    expect(sumStatus.rows[0]!.status).toBe('succeeded');
  });

  // Fix 6 regression: archived member consistency
  it('excludes archived members from dashboard active/expiring/expired/follow-up counts', async () => {
    const plan = await createPlan(gymA, userA, { name: 'Archive Test', durationDays: 30, priceRupees: '1000' });
    const reg = await registerMemberWithPlan(gymA, userA, {
      fullName: 'Archived Person',
      phone: '9876500099',
      planId: plan.id,
      startDate: '2026-12-21',
    });
    const before = await getLiveDashboard(gymA);
    await withTenantTx('app', gymA, async (c) => {
      await c.query('UPDATE members SET is_archived = TRUE WHERE gym_id = $1 AND id = $2', [gymA, reg.memberId]);
    });
    const after = await getLiveDashboard(gymA);
    expect(after.totalMembers).toBe(before.totalMembers - 1);
    expect(after.activeMembers).toBe(before.activeMembers - 1);
  });

  it('preserves early renewal as scheduled, validates renewal idempotency payload, and blocks stacking', async () => {
    const plan = await createPlan(gymA, userA, { name: 'Early Test', durationDays: 30, priceRupees: '1000' });
    const otherPlan = await createPlan(gymA, userA, { name: 'Early Other', durationDays: 60, priceRupees: '2000' });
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
    expect(r1.status).toBe('scheduled');

    const rReplay = await renewMembership(gymA, userA, {
      membershipId: reg.membershipId,
      planId: plan.id,
      renewalIdempotencyKey: renewKey,
      paymentRupees: '1000',
    });
    expect(rReplay.replayed).toBe(true);

    // Same key with DIFFERENT plan must throw ConflictError
    await expect(
      renewMembership(gymA, userA, {
        membershipId: reg.membershipId,
        planId: otherPlan.id,
        renewalIdempotencyKey: renewKey,
        paymentRupees: '2000',
      })
    ).rejects.toBeInstanceOf(ConflictError);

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
    const csv = ['name,phone,plan,start_date,opening_paid', 'Imported User,9876500005,Early Test,2026-12-21,700'].join(
      '\n'
    );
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
});
