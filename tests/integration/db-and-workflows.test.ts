import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { addDays } from '@/lib/dates';
import { assertSafeTestDatabaseUrl, loadEnvFile } from '@/lib/env';
import { Pool } from 'pg';
import { buildPoolConfig, closeAllPools, getPool, withTenantTx } from '@/lib/db';
import { runAutomationBatch } from '@/automation/runner';
import { hashPassword, verifyPassword } from '@/modules/auth/password';
import { generateOpaqueToken, generateUuid, hashToken } from '@/modules/auth/tokens';
import { POST as resetPasswordPost } from '@/app/api/v1/auth/reset-password/route';
import {
  checkLoginRateLimit,
  clearLoginRateLimit,
  recordFailedLoginAttempt,
} from '@/modules/auth/rate-limit';
import { createPlan } from '@/modules/plans/service';
import { commitMemberCsvImport, listMembers, listMembersWithMeta, registerMemberWithPlan } from '@/modules/members/service';
import { ConflictError, listFeesWithMeta, recordManualPayment, renewMembership, reversePayment } from '@/modules/fees/service';
import { claimNextJob, enqueueMissingDailyJobs, executeClaimedJob } from '@/automation/worker';
import { getLiveDashboard, getMonthlyCollectionReport } from '@/modules/reports/service';

// Load isolated .env.test explicitly so integration tests never hit dev/prod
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

describe.skipIf(!hasDb)('PostgreSQL integration suite (RLS, definer role, queue, idempotency, reporting)', () => {
  const gymA = generateUuid();
  const gymB = generateUuid();
  const userA = generateUuid();
  const userB = generateUuid();
  const emailA = `a-${gymA}@test.local`;
  const emailB = `b-${gymB}@test.local`;
  const setupTokenA = generateOpaqueToken();

  beforeAll(async () => {
    const prov = await getPool('provision').connect();
    try {
      for (const [gid, uid, gname, uname, email, withToken] of [
        [gymA, userA, 'Gym A', 'Owner A', emailA, true],
        [gymB, userB, 'Gym B', 'Owner B', emailB, false],
      ] as const) {
        await prov.query('BEGIN');
        await prov.query("SELECT set_config('app.current_gym_id', $1, true)", [gid]);
        await prov.query('INSERT INTO gyms (id, name) VALUES ($1, $2)', [gid, gname]);
        await prov.query(
          "INSERT INTO users (id, gym_id, email, full_name, role) VALUES ($1, $2, $3, $4, 'owner')",
          [uid, gid, email, uname]
        );
        if (withToken) {
          await prov.query(
            `INSERT INTO password_action_tokens (id, gym_id, user_id, purpose, token_hash, expires_at)
             VALUES ($1, $2, $3, 'initial_setup', $4, NOW() + INTERVAL '1 hour')`,
            [generateUuid(), gid, uid, hashToken(setupTokenA)]
          );
        }
        await prov.query('COMMIT');
      }
    } finally {
      prov.release();
    }
  });

  afterAll(async () => {
    await closeAllPools();
  });

  // Section 3 regression: verify all 5 SECURITY DEFINER functions under NOBYPASSRLS runtime roles
  it('allows NOBYPASSRLS runtime roles to use narrow sgm_definer lookup & cleanup functions', async () => {
    const authPool = getPool('auth');
    const workerPool = getPool('worker');

    // Runtime roles must strictly stay NOSUPERUSER NOBYPASSRLS
    const roleCheck = await workerPool.query(
      `SELECT rolname, rolsuper, rolbypassrls
       FROM pg_catalog.pg_roles
       WHERE rolname IN ('sgm_app', 'sgm_auth', 'sgm_worker', 'sgm_provision', 'sgm_definer')`
    );
    for (const r of roleCheck.rows) {
      expect(r.rolsuper).toBe(false);
      expect(r.rolbypassrls).toBe(false);
    }

    // Verify sgm_definer does NOT retain CREATE on schema public after npm run db:finalize
    const createCheck = await workerPool.query(
      "SELECT pg_catalog.has_schema_privilege('sgm_definer', 'public', 'CREATE') AS can_create"
    );
    expect(Boolean(createCheck.rows[0]!.can_create)).toBe(false);

    // auth_lookup_user_by_email finds Gym A owner
    const userRes = await authPool.query('SELECT id, gym_id FROM public.auth_lookup_user_by_email($1)', [emailA]);
    expect(userRes.rowCount).toBe(1);
    expect(String(userRes.rows[0]!.id)).toBe(userA);

    // auth_lookup_action_token finds valid single-use setup token
    const tokRes = await authPool.query(
      'SELECT user_id, gym_id FROM public.auth_lookup_action_token($1, $2)',
      [hashToken(setupTokenA), 'initial_setup']
    );
    expect(tokRes.rowCount).toBe(1);
    expect(String(tokRes.rows[0]!.user_id)).toBe(userA);

    // auth_lookup_session finds active session and skips expired/revoked
    const activeToken = generateOpaqueToken();
    const expiredToken = generateOpaqueToken();
    await withTenantTx('app', gymA, async (c) => {
      await c.query(
        "INSERT INTO sessions (id, gym_id, user_id, token_hash, expires_at) VALUES ($1, $2, $3, $4, NOW() + INTERVAL '1 hour')",
        [generateUuid(), gymA, userA, hashToken(activeToken)]
      );
      await c.query(
        "INSERT INTO sessions (id, gym_id, user_id, token_hash, expires_at) VALUES ($1, $2, $3, $4, NOW() - INTERVAL '1 hour')",
        [generateUuid(), gymA, userA, hashToken(expiredToken)]
      );
    });
    expect((await authPool.query('SELECT session_id FROM public.auth_lookup_session($1)', [hashToken(activeToken)])).rowCount).toBe(1);
    expect((await authPool.query('SELECT session_id FROM public.auth_lookup_session($1)', [hashToken(expiredToken)])).rowCount).toBe(0);

    // worker_list_gyms_for_scheduling sees provisioned gyms
    const gymsRes = await workerPool.query('SELECT id FROM public.worker_list_gyms_for_scheduling()');
    const gymIds = gymsRes.rows.map((g) => String(g.id));
    expect(gymIds).toContain(gymA);
    expect(gymIds).toContain(gymB);

    // worker_cleanup_expired_sessions deletes ONLY expired sessions (leaves active intact!)
    const cleaned = await workerPool.query('SELECT public.worker_cleanup_expired_sessions() AS cnt');
    expect(Number(cleaned.rows[0]!.cnt)).toBeGreaterThanOrEqual(1);
    expect((await authPool.query('SELECT session_id FROM public.auth_lookup_session($1)', [hashToken(activeToken)])).rowCount).toBe(1);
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

  it('tracks failed login attempts, rate-limits at threshold, and recovers cleanly', async () => {
    const key = `email:ratelimit-${generateUuid()}@test.local`;
    await clearLoginRateLimit(key);

    for (let i = 1; i <= 9; i += 1) {
      await recordFailedLoginAttempt(key);
      expect((await checkLoginRateLimit(key)).allowed).toBe(true);
    }

    await recordFailedLoginAttempt(key);
    const blocked = await checkLoginRateLimit(key);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSec).toBeGreaterThan(0);

    await clearLoginRateLimit(key);
    expect((await checkLoginRateLimit(key)).allowed).toBe(true);
  });

  it('handles concurrent payments, canonical idempotency, concurrent identical retries, and reversals', async () => {
    const plan = await createPlan(gymA, userA, { name: 'Quarter A', durationDays: 90, priceRupees: '1500' });
    const reg = await registerMemberWithPlan(gymA, userA, {
      fullName: 'Charlie',
      phone: '9876500003',
      planId: plan.id,
      startDate: '2026-12-21',
    });

    // Concurrent IDENTICAL idempotency keys must succeed without duplicating
    const sharedKey = `same-${generateUuid()}`;
    const [rA, rB] = await Promise.all([
      recordManualPayment(gymA, userA, {
        feeId: reg.feeId,
        amountRupees: '500',
        paymentDate: '2026-12-21',
        idempotencyKey: sharedKey,
      }),
      recordManualPayment(gymA, userA, {
        feeId: reg.feeId,
        amountRupees: '500.00',
        paymentDate: '2026-12-21',
        idempotencyKey: sharedKey,
      }),
    ]);
    expect(rA.paymentId).toBe(rB.paymentId);
    expect([rA.replayed, rB.replayed]).toContain(false);
    expect([rA.replayed, rB.replayed]).toContain(true);

    // Same key with DIFFERENT material field must throw ConflictError
    await expect(
      recordManualPayment(gymA, userA, {
        feeId: reg.feeId,
        amountRupees: '700',
        paymentDate: '2026-12-21',
        idempotencyKey: sharedKey,
      })
    ).rejects.toBeInstanceOf(ConflictError);
    await expect(
      recordManualPayment(gymA, userA, {
        feeId: reg.feeId,
        amountRupees: '500',
        paymentDate: '2026-12-21',
        paymentMethodNote: 'different_method',
        idempotencyKey: sharedKey,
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

    // Reversal + exact replay + mismatched reversal rejection + double reversal rejection
    const revKey = `rev-${generateUuid()}`;
    const rev = await reversePayment(gymA, userA, {
      paymentId: rA.paymentId,
      reason: 'Entered wrong amount',
      idempotencyKey: revKey,
    });
    expect(rev.reversalAmountPaise).toBe('-50000');

    const revReplay = await reversePayment(gymA, userA, {
      paymentId: rA.paymentId,
      reason: 'Entered wrong amount',
      idempotencyKey: revKey,
    });
    expect(revReplay.replayed).toBe(true);
    expect(revReplay.reversalId).toBe(rev.reversalId);

    await expect(
      reversePayment(gymA, userA, {
        paymentId: rA.paymentId,
        reason: 'Different reason',
        idempotencyKey: revKey,
      })
    ).rejects.toBeInstanceOf(ConflictError);

    await expect(
      reversePayment(gymA, userA, {
        paymentId: rA.paymentId,
        reason: 'Second attempt',
        idempotencyKey: `rev2-${generateUuid()}`,
      })
    ).rejects.toBeInstanceOf(ConflictError);
  });

  // Section 4 regression: deterministic job claiming, replay without duplicate reminders, scheduler hours, fencing
  it('runs expiry_monitoring deterministically for D-7..D+5, replays without duplicates, and chains daily summary', async () => {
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
      const reg = await registerMemberWithPlan(gymAuto, userAuto, {
        fullName: m.name,
        phone: m.phone,
        planId: plan.id,
        startDate: addDays(m.endDate, -29),
      });
      createdMemberships[m.expected] = reg.membershipId;
    }

    const worker = getPool('worker');
    const runExpiryById = async (suffix: string) => {
      const jobId = generateUuid();
      await worker.query(
        `INSERT INTO background_jobs (id, gym_id, job_type, business_date, idempotency_key, status)
         VALUES ($1, $2, 'expiry_monitoring', $3, $4, 'queued')`,
        [jobId, gymAuto, bizDate, `exp-${suffix}-${jobId}`]
      );
      // Deterministically claim the exact job we inserted (never accidentally claim a chained summary!)
      const claimed = await claimNextJob('test-worker', { id: jobId, gymId: gymAuto, jobType: 'expiry_monitoring' });
      expect(claimed).not.toBeNull();
      expect(claimed!.id).toBe(jobId);
      expect(claimed!.job_type).toBe('expiry_monitoring');
      await executeClaimedJob(claimed!, 'test-worker', new Date(`${bizDate}T02:30:00Z`));
      const statusRes = await worker.query('SELECT status, last_error FROM background_jobs WHERE id = $1', [jobId]);
      expect(statusRes.rows[0]!.last_error).toBeNull();
      expect(statusRes.rows[0]!.status).toBe('succeeded');
    };

    await runExpiryById('first');
    const tasks = await withTenantTx('app', gymAuto, async (c) =>
      (
        await c.query(
          'SELECT membership_id, milestone, channel FROM follow_up_tasks WHERE gym_id = $1 ORDER BY milestone',
          [gymAuto]
        )
      ).rows
    );
    expect(tasks.length).toBe(5);
    for (const m of milestones) {
      const found = tasks.find((t) => String(t.membership_id) === createdMemberships[m.expected]);
      expect(found).toBeDefined();
      expect(found!.milestone).toBe(m.expected);
      expect(found!.channel).toBe(m.channel);
    }

    // Replay expiry monitoring and assert zero duplicate reminders
    await runExpiryById('replay');
    const countAfterDup = await withTenantTx('app', gymAuto, async (c) =>
      Number((await c.query('SELECT COUNT(*) AS cnt FROM follow_up_tasks WHERE gym_id = $1', [gymAuto])).rows[0]!.cnt)
    );
    expect(countAfterDup).toBe(5);

    // Deterministically claim and verify the chained daily_business_summary job
    const summaryJobRes = await worker.query(
      "SELECT id FROM background_jobs WHERE gym_id = $1 AND job_type = 'daily_business_summary' AND business_date = $2",
      [gymAuto, bizDate]
    );
    expect(summaryJobRes.rowCount).toBe(1);
    const summaryJobId = String(summaryJobRes.rows[0]!.id);
    const claimedSummary = await claimNextJob('test-worker', {
      id: summaryJobId,
      gymId: gymAuto,
      jobType: 'daily_business_summary',
    });
    expect(claimedSummary).not.toBeNull();
    expect(claimedSummary!.id).toBe(summaryJobId);
    expect(claimedSummary!.job_type).toBe('daily_business_summary');
    await executeClaimedJob(claimedSummary!, 'test-worker', new Date(`${bizDate}T02:30:00Z`));

    const sumStatus = await worker.query('SELECT status, last_error FROM background_jobs WHERE id = $1', [summaryJobId]);
    expect(sumStatus.rows[0]!.last_error).toBeNull();
    expect(sumStatus.rows[0]!.status).toBe('succeeded');

    // Genuine scheduled_snapshot must NOT be overwritten by a later delayed_catchup run
    await executeClaimedJob(
      { ...claimedSummary!, lease_token: generateUuid(), fence_token: String(Number(claimedSummary!.fence_token) + 1) },
      'stale-worker',
      new Date(`${bizDate}T10:00:00Z`)
    );
    const snap = await withTenantTx('app', gymAuto, async (c) =>
      (await c.query('SELECT capture_mode FROM daily_business_summaries WHERE gym_id = $1 AND report_date = $2', [gymAuto, bizDate])).rows[0]
    );
    expect(snap!.capture_mode).toBe('scheduled_snapshot');

    // Scheduler hour checks: before 08:00 IST (02:29 UTC) enqueues 0; at 08:00 IST (02:30 UTC) enqueues
    const before08 = await enqueueMissingDailyJobs(new Date('2027-04-01T02:29:00Z'));
    expect(before08).toBe(0);
    const at08 = await enqueueMissingDailyJobs(new Date('2027-04-01T02:30:00Z'));
    expect(at08).toBeGreaterThanOrEqual(1);
    const repeatTick = await enqueueMissingDailyJobs(new Date('2027-04-01T03:00:00Z'));
    expect(repeatTick).toBe(0);
  });

  // Section 5 regression: complete canonical renewal idempotency matching
  it('enforces canonical renewal idempotency across ALL material fields', async () => {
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
      paymentMethodNote: 'cash',
    });
    expect(r1.startDate).toBe('2027-01-20');
    expect(r1.status).toBe('scheduled');

    // Equivalent monetary representation ("1000.00") MUST replay cleanly
    const rReplay = await renewMembership(gymA, userA, {
      membershipId: reg.membershipId,
      planId: plan.id,
      renewalIdempotencyKey: renewKey,
      paymentRupees: '1000.00',
      paymentMethodNote: 'cash',
    });
    expect(rReplay.replayed).toBe(true);
    expect(rReplay.membershipId).toBe(r1.membershipId);

    // Changing ANY material field MUST throw ConflictError (HTTP 409)
    await expect(
      renewMembership(gymA, userA, {
        membershipId: reg.membershipId,
        planId: otherPlan.id,
        renewalIdempotencyKey: renewKey,
        paymentRupees: '2000',
        paymentMethodNote: 'cash',
      })
    ).rejects.toBeInstanceOf(ConflictError);

    await expect(
      renewMembership(gymA, userA, {
        membershipId: reg.membershipId,
        planId: plan.id,
        renewalIdempotencyKey: renewKey,
        paymentRupees: '500',
        deferredFeeApproved: true,
        deferredFeeNote: 'Changed to deferred',
      })
    ).rejects.toBeInstanceOf(ConflictError);

    await expect(
      renewMembership(gymA, userA, {
        membershipId: reg.membershipId,
        planId: plan.id,
        renewalIdempotencyKey: renewKey,
        paymentRupees: '1000',
        paymentMethodNote: 'upi_external',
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

  // Third Audit Task 2: deterministic row-lock contention tests (no timing-luck Promise.all!)
  it('replays identical concurrent payment, renewal, and reversal requests under deliberate row lock', async () => {
    const plan = await createPlan(gymA, userA, { name: 'Lock Test 30', durationDays: 30, priceRupees: '1000' });
    const reg = await registerMemberWithPlan(gymA, userA, {
      fullName: 'Lock Contention',
      phone: '9876500123',
      planId: plan.id,
      startDate: '2026-12-21',
    });

    // 1. Deliberately hold fee_obligations row lock while two identical FULL payment requests wait
    const payKey = `lock-pay-${generateUuid()}`;
    const lockClient = await getPool('app').connect();
    let payResults: Awaited<ReturnType<typeof recordManualPayment>>[];
    try {
      await lockClient.query('BEGIN');
      await lockClient.query("SELECT set_config('app.current_gym_id', $1, true)", [gymA]);
      await lockClient.query('SELECT id FROM fee_obligations WHERE gym_id = $1 AND id = $2 FOR UPDATE', [
        gymA,
        reg.feeId,
      ]);

      const p1 = recordManualPayment(gymA, userA, {
        feeId: reg.feeId,
        amountRupees: '1000',
        paymentDate: '2026-12-21',
        idempotencyKey: payKey,
      });
      const p2 = recordManualPayment(gymA, userA, {
        feeId: reg.feeId,
        amountRupees: '1000.00',
        paymentDate: '2026-12-21',
        idempotencyKey: payKey,
      });
      await new Promise((r) => setTimeout(r, 150));
      await lockClient.query('COMMIT');
      payResults = await Promise.all([p1, p2]);
    } finally {
      lockClient.release();
    }
    expect(payResults[0]!.paymentId).toBe(payResults[1]!.paymentId);
    expect([payResults[0]!.replayed, payResults[1]!.replayed].sort()).toEqual([false, true]);

    // 2. Deliberately hold memberships row lock while two identical renewal requests wait
    const renKey = `lock-ren-${generateUuid()}`;
    const lockClient2 = await getPool('app').connect();
    let renResults: Awaited<ReturnType<typeof renewMembership>>[];
    try {
      await lockClient2.query('BEGIN');
      await lockClient2.query("SELECT set_config('app.current_gym_id', $1, true)", [gymA]);
      await lockClient2.query('SELECT id FROM memberships WHERE gym_id = $1 AND id = $2 FOR UPDATE', [
        gymA,
        reg.membershipId,
      ]);

      const r1 = renewMembership(gymA, userA, {
        membershipId: reg.membershipId,
        planId: plan.id,
        renewalIdempotencyKey: renKey,
        paymentRupees: '1000',
      });
      const r2 = renewMembership(gymA, userA, {
        membershipId: reg.membershipId,
        planId: plan.id,
        renewalIdempotencyKey: renKey,
        paymentRupees: '1000.00',
      });
      await new Promise((r) => setTimeout(r, 150));
      await lockClient2.query('COMMIT');
      renResults = await Promise.all([r1, r2]);
    } finally {
      lockClient2.release();
    }
    expect(renResults[0]!.membershipId).toBe(renResults[1]!.membershipId);
    expect([renResults[0]!.replayed, renResults[1]!.replayed].sort()).toEqual([false, true]);

    // 3. Deliberately hold fee_obligations lock while two identical reversal requests wait
    const revKey = `lock-rev-${generateUuid()}`;
    const lockClient3 = await getPool('app').connect();
    let revResults: Awaited<ReturnType<typeof reversePayment>>[];
    try {
      await lockClient3.query('BEGIN');
      await lockClient3.query("SELECT set_config('app.current_gym_id', $1, true)", [gymA]);
      await lockClient3.query('SELECT id FROM fee_obligations WHERE gym_id = $1 AND id = $2 FOR UPDATE', [
        gymA,
        reg.feeId,
      ]);

      const v1 = reversePayment(gymA, userA, {
        paymentId: payResults[0]!.paymentId,
        reason: 'Contended reversal',
        idempotencyKey: revKey,
      });
      const v2 = reversePayment(gymA, userA, {
        paymentId: payResults[0]!.paymentId,
        reason: 'Contended reversal',
        idempotencyKey: revKey,
      });
      await new Promise((r) => setTimeout(r, 150));
      await lockClient3.query('COMMIT');
      revResults = await Promise.all([v1, v2]);
    } finally {
      lockClient3.release();
    }
    expect(revResults[0]!.reversalId).toBe(revResults[1]!.reversalId);
    expect([revResults[0]!.replayed, revResults[1]!.replayed].sort()).toEqual([false, true]);
  });

  it('enforces standalone DB constraint chk_v1_standalone_only', async () => {
    await expect(
      withTenantTx('app', gymA, async (client) => {
        await client.query("UPDATE gyms SET operating_mode = 'integrated' WHERE id = $1", [gymA]);
      })
    ).rejects.toThrow();
  });

  // Final Targeted Remediation Task 1: migration 008 least-privilege password reset & session isolation
  it('resets password with minimal sgm_provision privileges, revokes only that user sessions, rejects replay', async () => {
    const provPool = getPool('provision');
    const authPool = getPool('auth');

    // Verify column-level SELECT grants on public.sessions for sgm_provision (no token_hash access!)
    const privRes = await provPool.query(
      `SELECT
         pg_catalog.has_column_privilege('sgm_provision', 'public.sessions', 'gym_id', 'SELECT') AS sel_gym,
         pg_catalog.has_column_privilege('sgm_provision', 'public.sessions', 'user_id', 'SELECT') AS sel_user,
         pg_catalog.has_column_privilege('sgm_provision', 'public.sessions', 'revoked_at', 'SELECT') AS sel_revoked,
         pg_catalog.has_column_privilege('sgm_provision', 'public.sessions', 'token_hash', 'SELECT') AS sel_token_hash,
         (SELECT c.relforcerowsecurity FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = 'public' AND c.relname = 'sessions') AS force_rls`
    );
    expect(privRes.rows[0]!.sel_gym).toBe(true);
    expect(privRes.rows[0]!.sel_user).toBe(true);
    expect(privRes.rows[0]!.sel_revoked).toBe(true);
    expect(privRes.rows[0]!.sel_token_hash).toBe(false);
    expect(privRes.rows[0]!.force_rls).toBe(true);

    // Seed isolated Gym A and Gym B owners with known old password + active sessions
    const oldPassword = `OldPass-${generateUuid().slice(0, 8)}!`;
    const newPassword = `NewPass-${generateUuid().slice(0, 8)}!`;
    const oldHash = await hashPassword(oldPassword);

    await withTenantTx('provision', gymA, async (c) => {
      await c.query('UPDATE users SET password_hash = $3 WHERE gym_id = $1 AND id = $2', [gymA, userA, oldHash]);
    });
    await withTenantTx('provision', gymB, async (c) => {
      await c.query('UPDATE users SET password_hash = $3 WHERE gym_id = $1 AND id = $2', [gymB, userB, oldHash]);
    });

    const sessionTokenA = generateOpaqueToken();
    const sessionTokenB = generateOpaqueToken();
    await withTenantTx('app', gymA, async (c) => {
      await c.query(
        "INSERT INTO sessions (id, gym_id, user_id, token_hash, expires_at) VALUES ($1, $2, $3, $4, NOW() + INTERVAL '2 hours')",
        [generateUuid(), gymA, userA, hashToken(sessionTokenA)]
      );
    });
    await withTenantTx('app', gymB, async (c) => {
      await c.query(
        "INSERT INTO sessions (id, gym_id, user_id, token_hash, expires_at) VALUES ($1, $2, $3, $4, NOW() + INTERVAL '2 hours')",
        [generateUuid(), gymB, userB, hashToken(sessionTokenB)]
      );
    });

    // Issue single-use operator reset token for Gym A owner
    const resetToken = generateOpaqueToken();
    await withTenantTx('provision', gymA, async (c) => {
      await c.query(
        `INSERT INTO password_action_tokens (id, gym_id, user_id, purpose, token_hash, expires_at)
         VALUES ($1, $2, $3, 'operator_reset', $4, NOW() + INTERVAL '1 hour')`,
        [generateUuid(), gymA, userA, hashToken(resetToken)]
      );
    });

    const prevBaseUrl = process.env.APP_BASE_URL;
    process.env.APP_BASE_URL = 'http://localhost:3000';
    try {
      const makeReq = () =>
        new NextRequest('http://localhost:3000/api/v1/auth/reset-password', {
          method: 'POST',
          headers: {
            host: 'localhost:3000',
            origin: 'http://localhost:3000',
            'content-type': 'application/json',
          },
          body: JSON.stringify({ token: resetToken, password: newPassword }),
        });

      // 1. Successful reset
      const res = await resetPasswordPost(makeReq());
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ ok: true });

      // 2. Consumed reset token rejected on replay
      const replayRes = await resetPasswordPost(makeReq());
      expect(replayRes.status).toBe(400);
    } finally {
      if (prevBaseUrl === undefined) delete process.env.APP_BASE_URL;
      else process.env.APP_BASE_URL = prevBaseUrl;
    }

    // 3. Gym A session is revoked; Gym B session is completely unaffected
    expect(
      (await authPool.query('SELECT session_id FROM public.auth_lookup_session($1)', [hashToken(sessionTokenA)]))
        .rowCount
    ).toBe(0);
    expect(
      (await authPool.query('SELECT session_id FROM public.auth_lookup_session($1)', [hashToken(sessionTokenB)]))
        .rowCount
    ).toBe(1);

    // 4. Old password rejected, new password accepted for Gym A owner
    const updatedUser = await authPool.query(
      'SELECT password_hash FROM public.auth_lookup_user_by_email($1)',
      [emailA]
    );
    expect(updatedUser.rowCount).toBe(1);
    const updatedHash = String(updatedUser.rows[0]!.password_hash);
    expect(await verifyPassword(oldPassword, updatedHash)).toBe(false);
    expect(await verifyPassword(newPassword, updatedHash)).toBe(true);
  }, 20_000);

  // Final Independent Audit Remediation #6: >500 records authoritative aggregates, pagination & search
  it('computes exact server-side fee aggregates, opening-balance separation, pagination, and search past 500 records', async () => {
    const gymBig = generateUuid();
    const userBig = generateUuid();
    const prov = await getPool('provision').connect();
    try {
      await prov.query('BEGIN');
      await prov.query("SELECT set_config('app.current_gym_id', $1, true)", [gymBig]);
      await prov.query('INSERT INTO gyms (id, name) VALUES ($1, $2)', [gymBig, 'Scale 520 Gym']);
      await prov.query(
        "INSERT INTO users (id, gym_id, email, full_name, role) VALUES ($1, $2, $3, 'Scale Owner', 'owner')",
        [userBig, gymBig, `scale-${gymBig}@test.local`]
      );
      await prov.query('COMMIT');
    } finally {
      prov.release();
    }

    const plan = await createPlan(gymBig, userBig, { name: 'Scale Monthly', durationDays: 30, priceRupees: '100' });
    // Insert 520 synthetic members + fees + 100 opening balances + 420 manual payments cleanly
    await withTenantTx('app', gymBig, async (c) => {
      for (let i = 1; i <= 520; i += 1) {
        const mid = generateUuid();
        const msid = generateUuid();
        const fid = generateUuid();
        const phone = `+9195${String(i).padStart(8, '0')}`;
        const name = i === 515 ? 'Zebra Needle Member 515' : `Member ${String(i).padStart(3, '0')}`;
        const isOpening = i <= 100;
        const paidPaise = isOpening ? '5000' : '10000';
        const feeStatus = isOpening ? 'partially_paid' : 'paid';
        await c.query(
          'INSERT INTO members (id, gym_id, full_name, phone_e164, phone_display) VALUES ($1, $2, $3, $4, $4)',
          [mid, gymBig, name, phone]
        );
        await c.query(
          `INSERT INTO memberships (id, gym_id, member_id, plan_id, plan_name_snapshot, duration_days_snapshot, start_date, end_date, status, renewal_type, renewal_idempotency_key, renewed_by_user_id)
           VALUES ($1, $2, $3, $4, 'Scale Monthly', 30, '2026-12-01', '2026-12-30', 'active', 'initial', $5, $6)`,
          [msid, gymBig, mid, plan.id, `scale-init-${i}`, userBig]
        );
        await c.query(
          `INSERT INTO fee_obligations (id, gym_id, membership_id, member_id, amount_due_paise, amount_paid_paise, status, due_date, authority_source)
           VALUES ($1, $2, $3, $4, 10000, $5, $6, '2026-12-01', 'gym_manager')`,
          [fid, gymBig, msid, mid, paidPaise, feeStatus]
        );
        await c.query(
          `INSERT INTO payment_records (id, gym_id, fee_obligation_id, membership_id, member_id, entry_type, amount_paise, payment_date, idempotency_key, recorded_by_user_id)
           VALUES ($1, $2, $3, $4, $5, $6, $7, '2026-12-01', $8, $9)`,
          [generateUuid(), gymBig, fid, msid, mid, isOpening ? 'opening_balance' : 'manual_payment', paidPaise, `scale-pay-${i}`, userBig]
        );
      }
    });

    const page1 = await listFeesWithMeta(gymBig, { page: 1, pageSize: 50 });
    expect(page1.rows.length).toBe(50);
    expect(page1.pagination.totalCount).toBe(520);
    expect(page1.pagination.totalPages).toBe(11);
    expect(page1.summary.totalDuePaise).toBe('5200000'); // 520 * 10000
    expect(page1.summary.totalPaidPaise).toBe('4700000'); // 100*5000 + 420*10000
    expect(page1.summary.totalOutstandingPaise).toBe('500000'); // 100 * 5000
    expect(page1.summary.netCollectionsPaise).toBe('4200000'); // ONLY manual_payment
    expect(page1.summary.openingBalancesPaise).toBe('500000'); // strictly separated!

    // Server-side search MUST find member #515 beyond the old 500 cap
    const searchRes = await listMembersWithMeta(gymBig, { search: 'Zebra Needle Member 515', page: 1, pageSize: 20 });
    expect(searchRes.counts.all).toBe(1);
    expect(searchRes.rows.map((r) => r.full_name)).toEqual(['Zebra Needle Member 515']);

    // Account-wide summary totals MUST stay identical when UI filters to Paid or Pending
    const filteredPaid = await listFeesWithMeta(gymBig, { status: 'paid', page: 1, pageSize: 50 });
    expect(filteredPaid.pagination.totalCount).toBe(420);
    expect(filteredPaid.summary.totalOutstandingPaise).toBe('500000');
    expect(filteredPaid.summary.netCollectionsPaise).toBe('4200000');
    expect(filteredPaid.summary.openingBalancesPaise).toBe('500000');
  }, 30_000);

  // Cloud Release Blocker Tasks 1, 2 & 5 regressions (real PostgreSQL)
  it('completes jobs cleanly with DB_POOL_MAX_WORKER=1 and consistent execution log outcome', async () => {
    const prevWorkerMax = process.env.DB_POOL_MAX_WORKER;
    await closeAllPools();
    process.env.DB_POOL_MAX_WORKER = '1';
    try {
      const bizDate = '2027-08-10';
      const batch = await runAutomationBatch({
        workerId: 'single-conn-worker',
        nowInstant: new Date(`${bizDate}T03:00:00Z`),
        maxJobs: 3,
        timeBudgetMs: 10_000,
        cleanupReserveMs: 1_000,
      });
      expect(batch.failed).toBe(0);
      expect(batch.elapsedMs).toBeLessThan(8_000);

      // Every succeeded job MUST have matching succeeded execution log (never stuck 'running')
      const stuckRes = await getPool('worker').query(
        `SELECT COUNT(*)::int AS cnt
         FROM job_execution_logs l
         JOIN background_jobs j ON j.id = l.job_id
         WHERE j.status = 'succeeded' AND l.outcome = 'running'`
      );
      expect(Number(stuckRes.rows[0]!.cnt)).toBe(0);
    } finally {
      await closeAllPools();
      if (prevWorkerMax === undefined) delete process.env.DB_POOL_MAX_WORKER;
      else process.env.DB_POOL_MAX_WORKER = prevWorkerMax;
    }
  });

  it('cancels contended job claim within real deadline budget (never hangs past timeBudgetMs)', async () => {
    const lockPool = new Pool({ ...buildPoolConfig('admin', process.env.DATABASE_URL_ADMIN ?? process.env.DATABASE_URL_WORKER!), max: 1 });
    const locker = await lockPool.connect();
    try {
      await locker.query('BEGIN');
      await locker.query('LOCK TABLE background_jobs IN ACCESS EXCLUSIVE MODE');
      const started = Date.now();
      const res = await runAutomationBatch({
        workerId: 'deadline-worker',
        nowInstant: new Date('2027-08-11T03:00:00Z'),
        maxJobs: 5,
        timeBudgetMs: 1_500,
        cleanupReserveMs: 500,
        minJobStartBudgetMs: 250,
      });
      const elapsed = Date.now() - started;
      expect(res.stoppedReason).toBe('time_budget');
      expect(elapsed).toBeLessThan(2_200);
    } finally {
      await locker.query('ROLLBACK').catch(() => {});
      locker.release();
      await lockPool.end();
    }
  });

  it('reflects opening_balance reversals accurately in net openingBalancesPaise', async () => {
    const csv = ['name,phone,plan,start_date,opening_paid', 'Opening Rev User,9876500911,Early Test,2026-12-21,600'].join('\n');
    await commitMemberCsvImport(gymA, userA, csv);
    const before = await listFeesWithMeta(gymA, { page: 1, pageSize: 10 });
    const origRes = await withTenantTx('app', gymA, async (c) =>
      (await c.query("SELECT id FROM payment_records WHERE gym_id = $1 AND entry_type = 'opening_balance' AND amount_paise = 60000 ORDER BY created_at DESC LIMIT 1", [gymA])).rows[0]
    );
    await reversePayment(gymA, userA, {
      paymentId: String(origRes!.id),
      reason: 'Imported wrong opening balance',
      idempotencyKey: `rev-ob-${generateUuid()}`,
    });
    const after = await listFeesWithMeta(gymA, { page: 1, pageSize: 10 });
    expect(BigInt(after.summary.openingBalancesPaise)).toBe(BigInt(before.summary.openingBalancesPaise) - 60000n);
    expect(BigInt(after.summary.netCollectionsPaise)).toBe(BigInt(before.summary.netCollectionsPaise));
  });
});
