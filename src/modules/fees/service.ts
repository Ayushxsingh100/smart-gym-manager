import { withTenantTx } from '@/lib/db';
import {
  assertIsoDate,
  calculateEarlyRenewalPeriod,
  calculateInclusiveEndDate,
  computeEffectiveMembershipStatus,
  getBusinessDate,
} from '@/lib/dates';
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

export async function listFees(gymId: string, opts: { status?: string } = {}) {
  return withTenantTx('app', gymId, async (client) => {
    const params: unknown[] = [gymId];
    let statusClause = '';
    if (opts.status && ['unpaid', 'partially_paid', 'paid'].includes(opts.status)) {
      params.push(opts.status);
      statusClause = 'AND fo.status = $2';
    }

    const res = await client.query(
      `SELECT fo.id, fo.membership_id, fo.member_id, fo.amount_due_paise, fo.amount_paid_paise,
              fo.status, fo.due_date, fo.updated_at,
              m.full_name AS member_name, m.phone_e164,
              ms.plan_name_snapshot, ms.start_date, ms.end_date
       FROM fee_obligations fo
       JOIN members m ON m.gym_id = fo.gym_id AND m.id = fo.member_id
       JOIN memberships ms ON ms.gym_id = fo.gym_id AND ms.id = fo.membership_id
       WHERE fo.gym_id = $1 ${statusClause}
       ORDER BY fo.due_date DESC, lower(m.full_name) ASC
       LIMIT 500`,
      params
    );

    return res.rows.map((r) => {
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
  });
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

  return withTenantTx('app', gymId, async (client) => {
    // Idempotency replay check (Fix 5: validate payload matches original request)
    const existing = await client.query(
      `SELECT id, fee_obligation_id, amount_paise, payment_date, entry_type
       FROM payment_records WHERE gym_id = $1 AND idempotency_key = $2`,
      [gymId, input.idempotencyKey]
    );
    if (existing.rows[0]) {
      const row = existing.rows[0];
      const matches =
        String(row.fee_obligation_id) === input.feeId &&
        String(row.entry_type) === 'manual_payment' &&
        BigInt(String(row.amount_paise)) === amountPaise &&
        String(row.payment_date).slice(0, 10) === input.paymentDate;
      if (!matches) {
        throw new ConflictError('Idempotency key already used for a different payment request');
      }
      return {
        replayed: true,
        paymentId: String(row.id),
        amountPaise: serializePaise(String(row.amount_paise)),
      };
    }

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
         reference_note, authority_source, idempotency_key, recorded_by_user_id
       ) VALUES ($1, $2, $3, $4, $5, 'manual_payment', $6, $7, $8, $9, 'gym_manager', $10, $11)`,
      [
        paymentId,
        gymId,
        fee.id,
        fee.membership_id,
        fee.member_id,
        amountPaise.toString(10),
        input.paymentDate,
        input.paymentMethodNote ?? null,
        input.referenceNote ?? null,
        input.idempotencyKey,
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

  return withTenantTx('app', gymId, async (client) => {
    // Idempotency replay check for reversals (Fix 5)
    const replayRes = await client.query(
      `SELECT id, reverses_payment_id, amount_paise, reversal_reason, entry_type
       FROM payment_records WHERE gym_id = $1 AND idempotency_key = $2`,
      [gymId, input.idempotencyKey]
    );
    if (replayRes.rows[0]) {
      const row = replayRes.rows[0];
      if (
        String(row.entry_type) !== 'reversal' ||
        String(row.reverses_payment_id) !== input.paymentId ||
        String(row.reversal_reason ?? '') !== reason
      ) {
        throw new ConflictError('Idempotency key already used for a different reversal request');
      }
      return {
        replayed: true,
        reversalId: String(row.id),
        reversesPaymentId: String(row.reverses_payment_id),
        reversalAmountPaise: serializePaise(String(row.amount_paise)),
      };
    }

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

    const alreadyReversed = await client.query(
      'SELECT 1 FROM payment_records WHERE gym_id = $1 AND reverses_payment_id = $2',
      [gymId, input.paymentId]
    );
    if (alreadyReversed.rowCount && alreadyReversed.rowCount > 0) {
      throw new ConflictError('This payment has already been reversed');
    }

    // Lock obligation before mutating cached total
    const feeRes = await client.query(
      'SELECT id, amount_due_paise FROM fee_obligations WHERE gym_id = $1 AND id = $2 FOR UPDATE',
      [gymId, orig.fee_obligation_id]
    );
    const due = BigInt(String(feeRes.rows[0]!.amount_due_paise));
    const origAmount = BigInt(String(orig.amount_paise));
    const reversalAmount = -origAmount; // Exact full reversal matching original amount

    const reversalId = generateUuid();
    await client.query(
      `INSERT INTO payment_records (
         id, gym_id, fee_obligation_id, membership_id, member_id,
         entry_type, amount_paise, reverses_payment_id, reversal_reason,
         payment_date, authority_source, idempotency_key, recorded_by_user_id
       ) VALUES ($1, $2, $3, $4, $5, 'reversal', $6, $7, $8, $9, 'gym_manager', $10, $11)`,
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
      reversalId,
      reversesPaymentId: String(orig.id),
      reversalAmountPaise: serializePaise(reversalAmount),
      amountPaidPaise: serializePaise(newPaid),
      outstandingPaise: serializePaise(due - newPaid),
      feeStatus: newStatus,
    };
  });
}

/**
 * Workflow 3: Atomic membership renewal with:
 * - Independent renewalIdempotencyKey
 * - Early renewal creates a `scheduled` future membership (current stays valid!)
 * - Rejects stacking if member already has a `scheduled` future period (409)
 * - Default full fee satisfaction; supports Q-03 deferred-fee exception with mandatory note
 * - Cancels obsolete reminders on the previous membership (FR-21)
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
  return withTenantTx('app', gymId, async (client) => {
    // Independent renewal idempotency check (Fix 5: verify request parameters match)
    const replayRes = await client.query(
      `SELECT id, previous_membership_id, plan_id, start_date, end_date, status, renewal_type
       FROM memberships WHERE gym_id = $1 AND renewal_idempotency_key = $2`,
      [gymId, input.renewalIdempotencyKey]
    );
    if (replayRes.rows[0]) {
      const row = replayRes.rows[0];
      if (
        String(row.previous_membership_id) !== input.membershipId ||
        String(row.plan_id) !== input.planId
      ) {
        throw new ConflictError('Renewal idempotency key already used for a different renewal request');
      }
      return {
        replayed: true,
        membershipId: String(row.id),
        startDate: String(row.start_date).slice(0, 10),
        endDate: String(row.end_date).slice(0, 10),
        status: String(row.status),
      };
    }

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

    // Check if already has a successor renewal
    const succRes = await client.query(
      'SELECT id, start_date, end_date FROM memberships WHERE gym_id = $1 AND previous_membership_id = $2',
      [gymId, cur.id]
    );
    if (succRes.rows[0]) {
      throw new ConflictError('This membership already has a successor renewal period');
    }

    // Block stacking beyond one scheduled future membership in V1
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

    // FR-15 / Q-03 fee satisfaction check
    const feeFullySatisfied = paidPaise === pricePaise;
    const deferredApproved = Boolean(input.deferredFeeApproved);
    const deferredNote = input.deferredFeeNote?.trim() ?? '';

    if (!feeFullySatisfied) {
      if (!deferredApproved || !deferredNote) {
        throw new Error(
          'Full payment is required for renewal unless you approve the deferred-fee exception with an audit note'
        );
      }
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

    // NOTE: On early renewal, cur.id is NOT invalidated — it stays valid until curEndDate!
    await client.query(
      `INSERT INTO memberships (
         id, gym_id, member_id, plan_id, previous_membership_id,
         plan_name_snapshot, duration_days_snapshot, start_date, end_date,
         status, renewal_type, renewal_idempotency_key,
         deferred_fee_approved, deferred_fee_note, renewed_by_user_id
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`,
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
      await client.query(
        `INSERT INTO payment_records (
           id, gym_id, fee_obligation_id, membership_id, member_id,
           entry_type, amount_paise, payment_date, payment_method_note,
           authority_source, idempotency_key, recorded_by_user_id
         ) VALUES ($1, $2, $3, $4, $5, 'manual_payment', $6, $7, $8, 'gym_manager', $9, $10)`,
        [
          generateUuid(),
          gymId,
          newFeeId,
          newMembershipId,
          cur.member_id,
          paidPaise.toString(10),
          todayIst,
          input.paymentMethodNote ?? 'renewal_payment',
          input.paymentIdempotencyKey ?? `pay-renew:${input.renewalIdempotencyKey}`,
          actorUserId,
        ]
      );
    }

    // Cancel obsolete follow-up reminders on the previous membership (FR-21)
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
}
