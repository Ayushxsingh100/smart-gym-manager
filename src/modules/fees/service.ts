import { isPgUniqueViolation } from '@/lib/api-guard';
import { withTenantTx } from '@/lib/db';
import {
  assertIsoDate,
  calculateEarlyRenewalPeriod,
  calculateInclusiveEndDate,
  computeEffectiveMembershipStatus,
  getBusinessDate,
} from '@/lib/dates';
import {
  fingerprintPaymentRequest,
  fingerprintRenewalRequest,
  fingerprintReversalRequest,
} from '@/lib/idempotency';
import { computeFeeStatus, rupeesStringToPaise, serializePaise } from '@/lib/money';
import { generateUuid } from '@/modules/auth/tokens';

export class ConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConflictError';
  }
}

export class NotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NotFoundError';
  }
}

export interface FeeSummary {
  totalCount: number;
  totalDuePaise: string;
  totalPaidPaise: string;
  totalOutstandingPaise: string;
  netCollectionsPaise: string;
  openingBalancesPaise: string;
}

export interface PaginationMeta {
  page: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
}

export async function listFees(
  gymId: string,
  opts: { status?: string; search?: string; page?: number; pageSize?: number; limit?: number } = {}
) {
  const { rows } = await listFeesWithMeta(gymId, opts);
  return rows;
}

export async function listFeesWithMeta(
  gymId: string,
  opts: { status?: string; search?: string; page?: number; pageSize?: number; limit?: number } = {}
): Promise<{
  rows: Array<{
    id: string;
    membership_id: string;
    member_id: string;
    member_name: string;
    phone_e164: string;
    plan_name: string;
    start_date: string;
    end_date: string;
    due_date: string;
    amount_due_paise: string;
    amount_paid_paise: string;
    outstanding_paise: string;
    status: string;
  }>;
  summary: FeeSummary;
  pagination: PaginationMeta;
}> {
  return withTenantTx('app', gymId, async (client) => {
    const pageSize = Math.min(Math.max(opts.pageSize ?? opts.limit ?? 50, 1), 500);
    const page = Math.max(opts.page ?? 1, 1);
    const offset = (page - 1) * pageSize;

    const filterParams: unknown[] = [gymId];
    const whereClauses = ['fo.gym_id = $1'];
    if (opts.status === 'pending') {
      whereClauses.push("fo.status IN ('unpaid', 'partially_paid')");
    } else if (opts.status && ['unpaid', 'partially_paid', 'paid'].includes(opts.status)) {
      filterParams.push(opts.status);
      whereClauses.push(`fo.status = $${filterParams.length}`);
    }
    const search = opts.search?.trim().toLowerCase() ?? '';
    if (search) {
      filterParams.push(`%${search}%`);
      whereClauses.push(
        `(lower(m.full_name) LIKE $${filterParams.length} OR m.phone_e164 LIKE $${filterParams.length})`
      );
    }
    const whereSql = whereClauses.join(' AND ');

    // Filtered count for pagination ONLY (never changes account-wide summary totals!)
    const countRes = await client.query(
      `SELECT COUNT(*)::int AS total_count
       FROM fee_obligations fo
       JOIN members m ON m.gym_id = fo.gym_id AND m.id = fo.member_id
       WHERE ${whereSql}`,
      filterParams
    );

    // Account-wide authoritative aggregates across ALL fee obligations in this gym
    // (selecting Pending/Paid filter or search NEVER makes account-wide Pending look like ₹0!)
    const aggRes = await client.query(
      `SELECT
         COALESCE(SUM(fo.amount_due_paise), 0)::text AS total_due_paise,
         COALESCE(SUM(fo.amount_paid_paise), 0)::text AS total_paid_paise,
         COALESCE(SUM(fo.amount_due_paise - fo.amount_paid_paise), 0)::text AS total_outstanding_paise
       FROM fee_obligations fo
       WHERE fo.gym_id = $1`,
      [gymId]
    );

    // Distinct ledger breakdown: actual net collections vs NET opening balances
    // (opening_balance reversals properly reduce opening_balances_paise!)
    const ledgerRes = await client.query(
      `SELECT
         COALESCE(SUM(p.amount_paise) FILTER (
           WHERE p.entry_type = 'manual_payment'
              OR (p.entry_type = 'reversal' AND orig.entry_type = 'manual_payment')
         ), 0)::text AS net_collections_paise,
         COALESCE(SUM(p.amount_paise) FILTER (
           WHERE p.entry_type = 'opening_balance'
              OR (p.entry_type = 'reversal' AND orig.entry_type = 'opening_balance')
         ), 0)::text AS opening_balances_paise
       FROM payment_records p
       LEFT JOIN payment_records orig ON orig.gym_id = p.gym_id AND orig.id = p.reverses_payment_id
       WHERE p.gym_id = $1`,
      [gymId]
    );

    const totalCount = Number(countRes.rows[0]!.total_count);
    const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

    const dataParams = [...filterParams, pageSize, offset];
    const limitIdx = dataParams.length - 1;
    const offsetIdx = dataParams.length;

    const res = await client.query(
      `SELECT fo.id, fo.membership_id, fo.member_id, fo.amount_due_paise, fo.amount_paid_paise,
              fo.status, fo.due_date, fo.updated_at,
              m.full_name AS member_name, m.phone_e164,
              ms.plan_name_snapshot, ms.start_date, ms.end_date
       FROM fee_obligations fo
       JOIN members m ON m.gym_id = fo.gym_id AND m.id = fo.member_id
       JOIN memberships ms ON ms.gym_id = fo.gym_id AND ms.id = fo.membership_id
       WHERE ${whereSql}
       ORDER BY (CASE WHEN fo.status = 'paid' THEN 1 ELSE 0 END) ASC, fo.due_date DESC, lower(m.full_name) ASC
       LIMIT $${limitIdx} OFFSET $${offsetIdx}`,
      dataParams
    );

    const rows = res.rows.map((r) => {
      const due = BigInt(String(r.amount_due_paise));
      const paid = BigInt(String(r.amount_paid_paise));
      return {
        id: String(r.id),
        membership_id: String(r.membership_id),
        member_id: String(r.member_id),
        member_name: String(r.member_name),
        phone_e164: String(r.phone_e164),
        plan_name: String(r.plan_name_snapshot),
        start_date: String(r.start_date).slice(0, 10),
        end_date: String(r.end_date).slice(0, 10),
        due_date: String(r.due_date).slice(0, 10),
        amount_due_paise: serializePaise(due),
        amount_paid_paise: serializePaise(paid),
        outstanding_paise: serializePaise(due - paid),
        status: String(r.status),
      };
    });

    return {
      rows,
      summary: {
        totalCount,
        totalDuePaise: serializePaise(String(aggRes.rows[0]!.total_due_paise)),
        totalPaidPaise: serializePaise(String(aggRes.rows[0]!.total_paid_paise)),
        totalOutstandingPaise: serializePaise(String(aggRes.rows[0]!.total_outstanding_paise)),
        netCollectionsPaise: serializePaise(String(ledgerRes.rows[0]!.net_collections_paise)),
        openingBalancesPaise: serializePaise(String(ledgerRes.rows[0]!.opening_balances_paise)),
      },
      pagination: {
        page: Math.min(page, totalPages),
        pageSize,
        totalCount,
        totalPages,
      },
    };
  });
}

async function lookupPaymentReplay(
  client: import('pg').PoolClient,
  gymId: string,
  idempotencyKey: string,
  fingerprint: string
) {
  const existing = await client.query(
    `SELECT p.id, p.fee_obligation_id, p.amount_paise, p.payment_date, p.entry_type, p.request_fingerprint,
            fo.amount_due_paise, fo.amount_paid_paise, fo.status AS fee_status
     FROM payment_records p
     JOIN fee_obligations fo ON fo.gym_id = p.gym_id AND fo.id = p.fee_obligation_id
     WHERE p.gym_id = $1 AND p.idempotency_key = $2`,
    [gymId, idempotencyKey]
  );
  const row = existing.rows[0];
  if (!row) return null;

  // Conservative handling for legacy pre-007 rows lacking a canonical request_fingerprint
  if (!row.request_fingerprint) {
    throw new ConflictError(
      'Legacy payment record has no request fingerprint; cannot safely confirm idempotent replay'
    );
  }
  if (String(row.request_fingerprint) !== fingerprint) {
    throw new ConflictError('Idempotency key already used for a different payment request');
  }

  const due = BigInt(String(row.amount_due_paise));
  const paid = BigInt(String(row.amount_paid_paise));
  return {
    replayed: true,
    paymentId: String(row.id),
    amountPaise: serializePaise(String(row.amount_paise)),
    amountPaidPaise: serializePaise(paid),
    outstandingPaise: serializePaise(due - paid),
    feeStatus: String(row.fee_status) as 'unpaid' | 'partially_paid' | 'paid',
  };
}

export async function recordManualPayment(
  gymId: string,
  actorUserId: string,
  input: {
    feeId: string;
    amountRupees: string;
    paymentDate: string;
    paymentMethodNote?: string;
    referenceNote?: string;
    idempotencyKey: string;
  }
) {
  assertIsoDate(input.paymentDate);
  const amountPaise = rupeesStringToPaise(input.amountRupees);
  if (amountPaise <= 0n) {
    throw new Error('Payment amount must be greater than zero');
  }
  const fingerprint = fingerprintPaymentRequest(input);

  try {
    return await withTenantTx('app', gymId, async (client) => {
      // Fast-path idempotency replay check before locking
      const replayBefore = await lookupPaymentReplay(client, gymId, input.idempotencyKey, fingerprint);
      if (replayBefore) return replayBefore;

      // Lock fee obligation row to serialize concurrent payments
      const feeRes = await client.query(
        `SELECT id, membership_id, member_id, amount_due_paise, amount_paid_paise
         FROM fee_obligations WHERE gym_id = $1 AND id = $2 FOR UPDATE`,
        [gymId, input.feeId]
      );
      const fee = feeRes.rows[0];
      if (!fee) {
        throw new NotFoundError('Fee obligation not found');
      }

      // CRITICAL (Third Audit — Task 2): Re-check idempotency AFTER acquiring the row lock
      // so a waiting identical retry sees the winner's committed row instead of failing overpayment.
      const replayAfter = await lookupPaymentReplay(client, gymId, input.idempotencyKey, fingerprint);
      if (replayAfter) return replayAfter;

      const due = BigInt(String(fee.amount_due_paise));
      const currentPaidRes = await client.query(
        'SELECT COALESCE(SUM(amount_paise), 0) AS total_paid FROM payment_records WHERE gym_id = $1 AND fee_obligation_id = $2',
        [gymId, input.feeId]
      );
      const currentPaid = BigInt(String(currentPaidRes.rows[0].total_paid));
      const newPaid = currentPaid + amountPaise;

      if (newPaid > due) {
        throw new Error('Payment exceeds remaining outstanding balance (overpayment rejected)');
      }

      const paymentId = generateUuid();
      await client.query(
        `INSERT INTO payment_records (
           id, gym_id, fee_obligation_id, membership_id, member_id,
           entry_type, amount_paise, payment_date, payment_method_note,
           reference_note, authority_source, idempotency_key, request_fingerprint, recorded_by_user_id
         ) VALUES ($1, $2, $3, $4, $5, 'manual_payment', $6, $7, $8, $9, 'gym_manager', $10, $11, $12)`,
        [
          paymentId,
          gymId,
          fee.id,
          fee.membership_id,
          fee.member_id,
          amountPaise.toString(10),
          input.paymentDate,
          input.paymentMethodNote?.trim() || null,
          input.referenceNote?.trim() || null,
          input.idempotencyKey,
          fingerprint,
          actorUserId,
        ]
      );

      const newStatus = computeFeeStatus(due, newPaid);
      await client.query(
        `UPDATE fee_obligations
         SET amount_paid_paise = $3, status = $4, updated_at = NOW()
         WHERE gym_id = $1 AND id = $2`,
        [gymId, fee.id, newPaid.toString(10), newStatus]
      );

      await client.query(
        `INSERT INTO audit_logs (id, gym_id, actor_user_id, actor_type, action, entity_type, entity_id, metadata)
         VALUES ($1, $2, $3, 'owner', 'payment_recorded', 'payment_record', $4, $5::jsonb)`,
        [
          generateUuid(),
          gymId,
          actorUserId,
          paymentId,
          JSON.stringify({ fee_obligation_id: fee.id, amount_paise: amountPaise.toString(10), new_status: newStatus }),
        ]
      );

      return {
        replayed: false,
        paymentId,
        amountPaise: serializePaise(amountPaise),
        amountPaidPaise: serializePaise(newPaid),
        outstandingPaise: serializePaise(due - newPaid),
        feeStatus: newStatus,
      };
    });
  } catch (err) {
    if (isPgUniqueViolation(err)) {
      const replay = await withTenantTx('app', gymId, (c) =>
        lookupPaymentReplay(c, gymId, input.idempotencyKey, fingerprint)
      );
      if (replay) return replay;
    }
    throw err;
  }
}

async function lookupReversalReplay(
  client: import('pg').PoolClient,
  gymId: string,
  idempotencyKey: string,
  fingerprint: string
) {
  const replayRes = await client.query(
    `SELECT p.id, p.reverses_payment_id, p.amount_paise, p.reversal_reason, p.entry_type, p.request_fingerprint,
            fo.amount_due_paise, fo.amount_paid_paise, fo.status AS fee_status
     FROM payment_records p
     JOIN fee_obligations fo ON fo.gym_id = p.gym_id AND fo.id = p.fee_obligation_id
     WHERE p.gym_id = $1 AND p.idempotency_key = $2`,
    [gymId, idempotencyKey]
  );
  const row = replayRes.rows[0];
  if (!row) return null;

  if (!row.request_fingerprint) {
    throw new ConflictError(
      'Legacy reversal record has no request fingerprint; cannot safely confirm idempotent replay'
    );
  }
  if (String(row.request_fingerprint) !== fingerprint) {
    throw new ConflictError('Idempotency key already used for a different reversal request');
  }

  const due = BigInt(String(row.amount_due_paise));
  const paid = BigInt(String(row.amount_paid_paise));
  return {
    replayed: true,
    reversalId: String(row.id),
    reversesPaymentId: String(row.reverses_payment_id),
    reversalAmountPaise: serializePaise(String(row.amount_paise)),
    amountPaidPaise: serializePaise(paid),
    outstandingPaise: serializePaise(due - paid),
    feeStatus: String(row.fee_status) as 'unpaid' | 'partially_paid' | 'paid',
  };
}

export async function reversePayment(
  gymId: string,
  actorUserId: string,
  input: { paymentId: string; reason: string; idempotencyKey: string }
) {
  const reason = input.reason.trim();
  if (!reason) {
    throw new Error('A reversal reason is required');
  }
  const fingerprint = fingerprintReversalRequest({ paymentId: input.paymentId, reason });

  try {
    return await withTenantTx('app', gymId, async (client) => {
      const replayBefore = await lookupReversalReplay(client, gymId, input.idempotencyKey, fingerprint);
      if (replayBefore) return replayBefore;

      const gymRes = await client.query('SELECT timezone FROM gyms WHERE id = $1', [gymId]);
      const todayIst = getBusinessDate(new Date(), String(gymRes.rows[0]!.timezone));

      const origRes = await client.query(
        `SELECT id, fee_obligation_id, membership_id, member_id, entry_type, amount_paise
         FROM payment_records WHERE gym_id = $1 AND id = $2`,
        [gymId, input.paymentId]
      );
      const orig = origRes.rows[0];
      if (!orig) {
        throw new NotFoundError('Original payment record not found');
      }
      if (orig.entry_type === 'reversal') {
        throw new Error('Cannot reverse a reversal entry');
      }

      // Acquire parent obligation lock FIRST, then re-check idempotency
      const feeRes = await client.query(
        'SELECT id, amount_due_paise FROM fee_obligations WHERE gym_id = $1 AND id = $2 FOR UPDATE',
        [gymId, orig.fee_obligation_id]
      );
      const replayAfter = await lookupReversalReplay(client, gymId, input.idempotencyKey, fingerprint);
      if (replayAfter) return replayAfter;

      const alreadyReversed = await client.query(
        'SELECT 1 FROM payment_records WHERE gym_id = $1 AND reverses_payment_id = $2',
        [gymId, input.paymentId]
      );
      if (alreadyReversed.rowCount && alreadyReversed.rowCount > 0) {
        throw new ConflictError('This payment has already been reversed');
      }

      const due = BigInt(String(feeRes.rows[0]!.amount_due_paise));
      const origAmount = BigInt(String(orig.amount_paise));
      const reversalAmount = -origAmount;

      const reversalId = generateUuid();
      await client.query(
        `INSERT INTO payment_records (
           id, gym_id, fee_obligation_id, membership_id, member_id,
           entry_type, amount_paise, reverses_payment_id, reversal_reason,
           payment_date, authority_source, idempotency_key, request_fingerprint, recorded_by_user_id
         ) VALUES ($1, $2, $3, $4, $5, 'reversal', $6, $7, $8, $9, 'gym_manager', $10, $11, $12)`,
        [
          reversalId,
          gymId,
          orig.fee_obligation_id,
          orig.membership_id,
          orig.member_id,
          reversalAmount.toString(10),
          orig.id,
          reason,
          todayIst,
          input.idempotencyKey,
          fingerprint,
          actorUserId,
        ]
      );

      const sumRes = await client.query(
        'SELECT COALESCE(SUM(amount_paise), 0) AS total_paid FROM payment_records WHERE gym_id = $1 AND fee_obligation_id = $2',
        [gymId, orig.fee_obligation_id]
      );
      const newPaid = BigInt(String(sumRes.rows[0].total_paid));
      const newStatus = computeFeeStatus(due, newPaid);

      await client.query(
        `UPDATE fee_obligations SET amount_paid_paise = $3, status = $4, updated_at = NOW()
         WHERE gym_id = $1 AND id = $2`,
        [gymId, orig.fee_obligation_id, newPaid.toString(10), newStatus]
      );

      await client.query(
        `INSERT INTO audit_logs (id, gym_id, actor_user_id, actor_type, action, entity_type, entity_id, metadata)
         VALUES ($1, $2, $3, 'owner', 'payment_reversed', 'payment_record', $4, $5::jsonb)`,
        [
          generateUuid(),
          gymId,
          actorUserId,
          reversalId,
          JSON.stringify({ reverses_payment_id: orig.id, amount_paise: reversalAmount.toString(10), reason }),
        ]
      );

      return {
        replayed: false,
        reversalId,
        reversesPaymentId: String(orig.id),
        reversalAmountPaise: serializePaise(reversalAmount),
        amountPaidPaise: serializePaise(newPaid),
        outstandingPaise: serializePaise(due - newPaid),
        feeStatus: newStatus,
      };
    });
  } catch (err) {
    if (isPgUniqueViolation(err)) {
      const replay = await withTenantTx('app', gymId, (c) =>
        lookupReversalReplay(c, gymId, input.idempotencyKey, fingerprint)
      );
      if (replay) return replay;
    }
    throw err;
  }
}

async function lookupRenewalReplay(
  client: import('pg').PoolClient,
  gymId: string,
  renewalIdempotencyKey: string,
  fingerprint: string
) {
  const replayRes = await client.query(
    `SELECT ms.id, ms.previous_membership_id, ms.plan_id, ms.start_date, ms.end_date,
            ms.status, ms.renewal_type, ms.request_fingerprint,
            fo.id AS fee_id, fo.amount_due_paise, fo.amount_paid_paise, fo.status AS fee_status
     FROM memberships ms
     LEFT JOIN fee_obligations fo ON fo.gym_id = ms.gym_id AND fo.membership_id = ms.id
     WHERE ms.gym_id = $1 AND ms.renewal_idempotency_key = $2`,
    [gymId, renewalIdempotencyKey]
  );
  const row = replayRes.rows[0];
  if (!row) return null;

  // Conservative handling for legacy pre-007 rows lacking a canonical request_fingerprint
  if (!row.request_fingerprint) {
    throw new ConflictError(
      'Legacy renewal record has no request fingerprint; cannot safely confirm idempotent replay'
    );
  }
  if (String(row.request_fingerprint) !== fingerprint) {
    throw new ConflictError('Renewal idempotency key already used for a different renewal request');
  }

  return {
    replayed: true,
    membershipId: String(row.id),
    previousMembershipId: String(row.previous_membership_id),
    feeId: row.fee_id ? String(row.fee_id) : null,
    renewalType: String(row.renewal_type),
    startDate: String(row.start_date).slice(0, 10),
    endDate: String(row.end_date).slice(0, 10),
    status: String(row.status),
    amountDuePaise: row.amount_due_paise !== null ? serializePaise(String(row.amount_due_paise)) : '0',
    amountPaidPaise: row.amount_paid_paise !== null ? serializePaise(String(row.amount_paid_paise)) : '0',
    feeStatus: row.fee_status ? String(row.fee_status) : 'paid',
  };
}

/**
 * Workflow 3: Atomic membership renewal with:
 * - Complete canonical SHA-256 request fingerprint on renewalIdempotencyKey
 * - Post-lock replay re-check (guarantees identical concurrent waiting retries succeed!)
 * - Conservative ConflictError for legacy rows with NULL request_fingerprint
 * - Early renewal creates a `scheduled` future membership (current stays valid!)
 */
export async function renewMembership(
  gymId: string,
  actorUserId: string,
  input: {
    membershipId: string;
    planId: string;
    renewalIdempotencyKey: string;
    approvedStartDate?: string;
    paymentRupees?: string;
    paymentMethodNote?: string;
    paymentIdempotencyKey?: string;
    deferredFeeApproved?: boolean;
    deferredFeeNote?: string;
  }
) {
  const fingerprint = fingerprintRenewalRequest(input);

  try {
    return await withTenantTx('app', gymId, async (client) => {
      const replayBefore = await lookupRenewalReplay(client, gymId, input.renewalIdempotencyKey, fingerprint);
      if (replayBefore) return replayBefore;

      const gymRes = await client.query('SELECT timezone, expiring_window_days FROM gyms WHERE id = $1', [gymId]);
      const todayIst = getBusinessDate(new Date(), String(gymRes.rows[0]!.timezone));
      const expiringWindowDays = Number(gymRes.rows[0]!.expiring_window_days);

      const curRes = await client.query(
        `SELECT id, member_id, plan_id, start_date, end_date
         FROM memberships WHERE gym_id = $1 AND id = $2 FOR UPDATE`,
        [gymId, input.membershipId]
      );
      const cur = curRes.rows[0];
      if (!cur) {
        throw new NotFoundError('Membership not found');
      }

      // CRITICAL (Third Audit — Task 2): Re-check idempotency AFTER acquiring the row lock
      // so a waiting identical renewal sees the winner's committed row instead of failing successor check.
      const replayAfter = await lookupRenewalReplay(client, gymId, input.renewalIdempotencyKey, fingerprint);
      if (replayAfter) return replayAfter;

      const succRes = await client.query(
        'SELECT id, start_date, end_date FROM memberships WHERE gym_id = $1 AND previous_membership_id = $2',
        [gymId, cur.id]
      );
      if (succRes.rows[0]) {
        throw new ConflictError('This membership already has a successor renewal period');
      }

      const scheduledRes = await client.query(
        `SELECT id, start_date, end_date FROM memberships
         WHERE gym_id = $1 AND member_id = $2 AND start_date > $3 LIMIT 1`,
        [gymId, cur.member_id, todayIst]
      );
      if (scheduledRes.rows[0]) {
        throw new ConflictError(
          `Member already has a scheduled future membership from ${String(scheduledRes.rows[0].start_date).slice(0, 10)} to ${String(scheduledRes.rows[0].end_date).slice(0, 10)}`
        );
      }

      const planRes = await client.query(
        'SELECT id, name, duration_days, price_paise FROM membership_plans WHERE gym_id = $1 AND id = $2 AND is_active = TRUE',
        [gymId, input.planId]
      );
      const plan = planRes.rows[0];
      if (!plan) {
        throw new Error('Selected membership plan not found or inactive');
      }

      const pricePaise = BigInt(String(plan.price_paise));
      const paidPaise = input.paymentRupees?.trim() ? rupeesStringToPaise(input.paymentRupees) : 0n;
      if (paidPaise > pricePaise) {
        throw new Error('Payment exceeds plan price (overpayment rejected)');
      }

      const feeFullySatisfied = paidPaise === pricePaise;
      const deferredApproved = Boolean(input.deferredFeeApproved);
      const deferredNote = input.deferredFeeNote?.trim() ?? '';

      if (!feeFullySatisfied && (!deferredApproved || !deferredNote)) {
        throw new Error(
          'Full payment is required for renewal unless you approve the deferred-fee exception with an audit note'
        );
      }

      const curEndDate = String(cur.end_date).slice(0, 10);
      const isEarlyRenewal = todayIst <= curEndDate;

      let newStartDate: string;
      let newEndDate: string;
      let renewalType: 'early_renewal' | 'expired_renewal';

      if (isEarlyRenewal) {
        const period = calculateEarlyRenewalPeriod(curEndDate, Number(plan.duration_days));
        newStartDate = period.startDate;
        newEndDate = period.endDate;
        renewalType = 'early_renewal';
      } else {
        newStartDate = input.approvedStartDate ? assertIsoDate(input.approvedStartDate) : todayIst;
        if (newStartDate <= curEndDate) {
          throw new Error(`New start date (${newStartDate}) must be after previous end date (${curEndDate})`);
        }
        newEndDate = calculateInclusiveEndDate(newStartDate, Number(plan.duration_days));
        renewalType = 'expired_renewal';
      }

      const newStatus = computeEffectiveMembershipStatus({
        startDate: newStartDate,
        endDate: newEndDate,
        businessDate: todayIst,
        expiringWindowDays,
        hasSuccessor: false,
      });

      const newMembershipId = generateUuid();
      const newFeeId = generateUuid();

      await client.query(
        `INSERT INTO memberships (
           id, gym_id, member_id, plan_id, previous_membership_id,
           plan_name_snapshot, duration_days_snapshot, start_date, end_date,
           status, renewal_type, renewal_idempotency_key, request_fingerprint,
           deferred_fee_approved, deferred_fee_note, renewed_by_user_id
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)`,
        [
          newMembershipId,
          gymId,
          cur.member_id,
          plan.id,
          cur.id,
          plan.name,
          plan.duration_days,
          newStartDate,
          newEndDate,
          newStatus,
          renewalType,
          input.renewalIdempotencyKey,
          fingerprint,
          !feeFullySatisfied && deferredApproved,
          !feeFullySatisfied && deferredApproved ? deferredNote : null,
          actorUserId,
        ]
      );

      const feeStatus = computeFeeStatus(pricePaise, paidPaise);
      await client.query(
        `INSERT INTO fee_obligations (
           id, gym_id, membership_id, member_id, amount_due_paise, amount_paid_paise, status, due_date, authority_source
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'gym_manager')`,
        [newFeeId, gymId, newMembershipId, cur.member_id, pricePaise.toString(10), paidPaise.toString(10), feeStatus, newStartDate]
      );

      if (paidPaise > 0n) {
        const payKey = input.paymentIdempotencyKey?.trim() || `pay-renew:${input.renewalIdempotencyKey}`;
        const payFp = fingerprintPaymentRequest({
          feeId: newFeeId,
          amountRupees: input.paymentRupees ?? '0',
          paymentDate: todayIst,
          paymentMethodNote: input.paymentMethodNote ?? 'renewal_payment',
        });
        await client.query(
          `INSERT INTO payment_records (
             id, gym_id, fee_obligation_id, membership_id, member_id,
             entry_type, amount_paise, payment_date, payment_method_note,
             authority_source, idempotency_key, request_fingerprint, recorded_by_user_id
           ) VALUES ($1, $2, $3, $4, $5, 'manual_payment', $6, $7, $8, 'gym_manager', $9, $10, $11)`,
          [
            generateUuid(),
            gymId,
            newFeeId,
            newMembershipId,
            cur.member_id,
            paidPaise.toString(10),
            todayIst,
            input.paymentMethodNote?.trim() || 'renewal_payment',
            payKey,
            payFp,
            actorUserId,
          ]
        );
      }

      const cancelledRes = await client.query(
        `UPDATE follow_up_tasks
         SET status = 'cancelled_renewed',
             cancelled_reason = $3,
             updated_at = NOW()
         WHERE gym_id = $1 AND membership_id = $2 AND status IN ('pending', 'whatsapp_opened')`,
        [gymId, cur.id, isEarlyRenewal ? 'early_renewal_scheduled' : 'membership_renewed']
      );

      await client.query(
        `INSERT INTO audit_logs (id, gym_id, actor_user_id, actor_type, action, entity_type, entity_id, metadata)
         VALUES ($1, $2, $3, 'owner', 'membership_renewed', 'membership', $4, $5::jsonb)`,
        [
          generateUuid(),
          gymId,
          actorUserId,
          newMembershipId,
          JSON.stringify({
            previous_membership_id: cur.id,
            renewal_type: renewalType,
            start_date: newStartDate,
            end_date: newEndDate,
            deferred_fee_approved: !feeFullySatisfied && deferredApproved,
            cancelled_tasks: cancelledRes.rowCount ?? 0,
          }),
        ]
      );

      return {
        replayed: false,
        membershipId: newMembershipId,
        previousMembershipId: String(cur.id),
        feeId: newFeeId,
        renewalType,
        startDate: newStartDate,
        endDate: newEndDate,
        status: newStatus,
        amountDuePaise: serializePaise(pricePaise),
        amountPaidPaise: serializePaise(paidPaise),
        feeStatus,
        cancelledFollowUps: cancelledRes.rowCount ?? 0,
      };
    });
  } catch (err) {
    if (isPgUniqueViolation(err)) {
      const replay = await withTenantTx('app', gymId, (c) =>
        lookupRenewalReplay(c, gymId, input.renewalIdempotencyKey, fingerprint)
      );
      if (replay) return replay;
    }
    throw err;
  }
}
