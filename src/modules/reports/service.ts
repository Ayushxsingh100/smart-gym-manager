import { withTenantTx } from '@/lib/db';
import { getBusinessDate } from '@/lib/dates';
import { serializePaise } from '@/lib/money';

export async function getLiveDashboard(gymId: string, opts: { fromDate?: string; toDate?: string } = {}) {
  return withTenantTx('app', gymId, async (client) => {
    const gymRes = await client.query('SELECT name, timezone, currency_code FROM gyms WHERE id = $1', [gymId]);
    const gym = gymRes.rows[0]!;
    const todayIst = getBusinessDate(new Date(), String(gym.timezone));
    const fromDate = opts.fromDate ?? `${todayIst.slice(0, 7)}-01`;
    const toDate = opts.toDate ?? todayIst;

    const memberCountRes = await client.query(
      'SELECT COUNT(*)::int AS total FROM members WHERE gym_id = $1 AND is_archived = FALSE',
      [gymId]
    );

    const statusRes = await client.query(
      `SELECT
         COUNT(*) FILTER (WHERE v.effective_status = 'active')::int AS pure_active_members,
         COUNT(*) FILTER (WHERE v.effective_status IN ('active', 'expiring'))::int AS active_members,
         COUNT(*) FILTER (WHERE v.effective_status = 'scheduled')::int AS scheduled_members,
         COUNT(*) FILTER (WHERE v.effective_status = 'expiring')::int AS expiring_members,
         COUNT(*) FILTER (WHERE v.effective_status = 'expired')::int AS expired_members
       FROM v_memberships_effective v
       JOIN members m ON m.gym_id = v.gym_id AND m.id = v.member_id
       WHERE v.gym_id = $1 AND m.is_archived = FALSE`,
      [gymId]
    );

    // Strictly distinguish new collections vs. NET opening balances vs. reversals
    const moneyRes = await client.query(
      `SELECT
         COALESCE(SUM(p.amount_paise) FILTER (
           WHERE p.entry_type = 'manual_payment'
              OR (p.entry_type = 'reversal' AND orig.entry_type = 'manual_payment')
         ), 0) AS net_collections_paise,
         COALESCE(SUM(p.amount_paise) FILTER (
           WHERE p.entry_type = 'opening_balance'
              OR (p.entry_type = 'reversal' AND orig.entry_type = 'opening_balance')
         ), 0) AS opening_balances_paise,
         COALESCE(SUM(p.amount_paise) FILTER (WHERE p.entry_type = 'reversal' AND orig.entry_type = 'manual_payment'), 0) AS manual_reversals_paise
       FROM payment_records p
       LEFT JOIN payment_records orig ON orig.gym_id = p.gym_id AND orig.id = p.reverses_payment_id
       WHERE p.gym_id = $1 AND p.payment_date BETWEEN $2 AND $3`,
      [gymId, fromDate, toDate]
    );

    const outstandingRes = await client.query(
      `SELECT COALESCE(SUM(amount_due_paise - amount_paid_paise), 0) AS total
       FROM fee_obligations
       WHERE gym_id = $1 AND status IN ('unpaid', 'partially_paid')`,
      [gymId]
    );

    const pendingFollowUpsRes = await client.query(
      `SELECT COUNT(*)::int AS total
       FROM follow_up_tasks f
       JOIN members m ON m.gym_id = f.gym_id AND m.id = f.member_id
       WHERE f.gym_id = $1 AND m.is_archived = FALSE AND f.status IN ('pending', 'whatsapp_opened')`,
      [gymId]
    );

    return {
      gymName: String(gym.name),
      businessDate: todayIst,
      filter: { fromDate, toDate },
      currencyCode: String(gym.currency_code),
      dataMode: 'live' as const,
      totalMembers: Number(memberCountRes.rows[0]!.total),
      pureActiveMembers: Number(statusRes.rows[0]!.pure_active_members),
      activeMembers: Number(statusRes.rows[0]!.active_members),
      scheduledMembers: Number(statusRes.rows[0]!.scheduled_members),
      expiringMembers: Number(statusRes.rows[0]!.expiring_members),
      expiredMembers: Number(statusRes.rows[0]!.expired_members),
      netCollectionsPaise: serializePaise(String(moneyRes.rows[0]!.net_collections_paise)),
      openingBalancesPaise: serializePaise(String(moneyRes.rows[0]!.opening_balances_paise)),
      manualReversalsPaise: serializePaise(String(moneyRes.rows[0]!.manual_reversals_paise)),
      outstandingFeesPaise: serializePaise(String(outstandingRes.rows[0]!.total)),
      pendingFollowUps: Number(pendingFollowUpsRes.rows[0]!.total),
    };
  });
}

export async function listDailySummaries(gymId: string, limit = 60) {
  return withTenantTx('app', gymId, async (client) => {
    const res = await client.query(
      `SELECT report_date, capture_mode, total_members, active_members, scheduled_members,
              expiring_members, expired_members, prev_day_collections_paise,
              outstanding_fees_paise, pending_follow_ups, generated_at
       FROM daily_business_summaries
       WHERE gym_id = $1
       ORDER BY report_date DESC
       LIMIT $2`,
      [gymId, Math.min(Math.max(limit, 1), 365)]
    );

    return res.rows.map((r) => ({
      report_date: String(r.report_date).slice(0, 10),
      capture_mode: String(r.capture_mode),
      total_members: Number(r.total_members),
      active_members: Number(r.active_members),
      scheduled_members: Number(r.scheduled_members),
      expiring_members: Number(r.expiring_members),
      expired_members: Number(r.expired_members),
      prev_day_collections_paise: serializePaise(String(r.prev_day_collections_paise)),
      outstanding_fees_paise: serializePaise(String(r.outstanding_fees_paise)),
      pending_follow_ups: Number(r.pending_follow_ups),
      generated_at: r.generated_at instanceof Date ? r.generated_at.toISOString() : String(r.generated_at),
    }));
  });
}

export async function getMonthlyCollectionReport(gymId: string, yearMonth?: string) {
  return withTenantTx('app', gymId, async (client) => {
    const gymRes = await client.query('SELECT timezone FROM gyms WHERE id = $1', [gymId]);
    const todayIst = getBusinessDate(new Date(), String(gymRes.rows[0]!.timezone));
    const targetMonth = yearMonth && /^\d{4}-\d{2}$/.test(yearMonth) ? yearMonth : todayIst.slice(0, 7);

    const res = await client.query(
      `SELECT p.id, p.payment_date, p.entry_type, p.amount_paise, p.payment_method_note,
              p.reverses_payment_id, p.reversal_reason,
              orig.entry_type AS reversed_entry_type,
              m.full_name AS member_name,
              ms.plan_name_snapshot,
              ms.duration_days_snapshot
       FROM payment_records p
       JOIN members m ON m.gym_id = p.gym_id AND m.id = p.member_id
       JOIN memberships ms ON ms.gym_id = p.gym_id AND ms.id = p.membership_id
       LEFT JOIN payment_records orig ON orig.gym_id = p.gym_id AND orig.id = p.reverses_payment_id
       WHERE p.gym_id = $1
         AND to_char(p.payment_date, 'YYYY-MM') = $2
       ORDER BY p.payment_date DESC, p.created_at DESC`,
      [gymId, targetMonth]
    );

    let netCollections = 0n;
    let openingBalances = 0n;
    let reversals = 0n;
    const planTotals = new Map<string, { planName: string; durationDays: number; totalPaise: bigint }>();

    const entries = res.rows.map((r) => {
      const amt = BigInt(String(r.amount_paise));
      const pName = String(r.plan_name_snapshot);
      const pDays = Number(r.duration_days_snapshot);
      if (r.entry_type === 'manual_payment') {
        netCollections += amt;
        const cur = planTotals.get(pName) ?? { planName: pName, durationDays: pDays, totalPaise: 0n };
        cur.totalPaise += amt;
        planTotals.set(pName, cur);
      } else if (r.entry_type === 'opening_balance') {
        openingBalances += amt;
      } else if (r.entry_type === 'reversal' && r.reversed_entry_type === 'opening_balance') {
        openingBalances += amt;
      } else if (r.entry_type === 'reversal' && r.reversed_entry_type === 'manual_payment') {
        netCollections += amt;
        reversals += amt;
        const cur = planTotals.get(pName) ?? { planName: pName, durationDays: pDays, totalPaise: 0n };
        cur.totalPaise += amt;
        planTotals.set(pName, cur);
      }
      return {
        id: String(r.id),
        payment_date: String(r.payment_date).slice(0, 10),
        member_name: String(r.member_name),
        plan_name: pName,
        entry_type: String(r.entry_type),
        amount_paise: serializePaise(amt),
        payment_method_note: r.payment_method_note ? String(r.payment_method_note) : null,
        reversal_reason: r.reversal_reason ? String(r.reversal_reason) : null,
      };
    });

    const byPlan = [...planTotals.values()]
      .filter((x) => x.totalPaise !== 0n)
      .sort((a, b) => a.durationDays - b.durationDays)
      .map((x) => ({
        planName: x.planName,
        durationDays: x.durationDays,
        totalPaise: serializePaise(x.totalPaise),
      }));

    return {
      month: targetMonth,
      netCollectionsPaise: serializePaise(netCollections),
      openingBalancesPaise: serializePaise(openingBalances),
      manualReversalsPaise: serializePaise(reversals),
      byPlan,
      entries,
    };
  });
}

export async function getRenewalReport(gymId: string, opts: { fromDate?: string; toDate?: string } = {}) {
  return withTenantTx('app', gymId, async (client) => {
    const gymRes = await client.query('SELECT timezone FROM gyms WHERE id = $1', [gymId]);
    const todayIst = getBusinessDate(new Date(), String(gymRes.rows[0]!.timezone));
    const fromDate = opts.fromDate ?? `${todayIst.slice(0, 7)}-01`;
    const toDate = opts.toDate ?? todayIst;

    const res = await client.query(
      `SELECT v.id, v.member_id, m.full_name AS member_name, v.plan_name_snapshot,
              v.duration_days_snapshot,
              v.start_date, v.end_date, v.effective_status, v.renewal_type,
              v.deferred_fee_approved, v.deferred_fee_note, v.created_at,
              fo.amount_due_paise, fo.amount_paid_paise, fo.status AS fee_status
       FROM v_memberships_effective v
       JOIN members m ON m.gym_id = v.gym_id AND m.id = v.member_id
       LEFT JOIN fee_obligations fo ON fo.gym_id = v.gym_id AND fo.membership_id = v.id
       WHERE v.gym_id = $1
         AND v.renewal_type IN ('early_renewal', 'expired_renewal')
         AND (timezone((SELECT timezone FROM gyms WHERE id = $1), v.created_at))::date BETWEEN $2 AND $3
       ORDER BY v.created_at DESC`,
      [gymId, fromDate, toDate]
    );

    return {
      fromDate,
      toDate,
      renewals: res.rows.map((r) => ({
        id: String(r.id),
        member_id: String(r.member_id),
        member_name: String(r.member_name),
        plan_name: String(r.plan_name_snapshot),
        duration_days: Number(r.duration_days_snapshot),
        start_date: String(r.start_date).slice(0, 10),
        end_date: String(r.end_date).slice(0, 10),
        effective_status: String(r.effective_status),
        renewal_type: String(r.renewal_type),
        deferred_fee_approved: Boolean(r.deferred_fee_approved),
        deferred_fee_note: r.deferred_fee_note ? String(r.deferred_fee_note) : null,
        amount_due_paise: r.amount_due_paise !== null ? serializePaise(String(r.amount_due_paise)) : '0',
        amount_paid_paise: r.amount_paid_paise !== null ? serializePaise(String(r.amount_paid_paise)) : '0',
        fee_status: String(r.fee_status ?? 'paid'),
      })),
    };
  });
}
