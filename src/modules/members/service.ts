import { withTenantTx } from '@/lib/db';
import {
  assertIsoDate,
  calculateInclusiveEndDate,
  computeEffectiveMembershipStatus,
  getBusinessDate,
} from '@/lib/dates';
import { parseCsv } from '@/lib/csv';
import { computeFeeStatus, rupeesStringToPaise, serializePaise } from '@/lib/money';
import { normalizePhoneE164 } from '@/lib/phone';
import { generateUuid } from '@/modules/auth/tokens';

export interface CsvImportRowPreview {
  rowNumber: number;
  fullName: string;
  phoneRaw: string;
  phoneE164: string | null;
  planName: string;
  planId: string | null;
  startDate: string;
  endDate: string | null;
  openingPaidPaise: string;
  planPricePaise: string | null;
  status: 'valid' | 'error';
  errors: string[];
}

export interface CsvPreviewSummary {
  totalRows: number;
  validRows: number;
  errorRows: number;
  totalOpeningBalancePaise: string;
  rows: CsvImportRowPreview[];
}

/** Pure CSV preview helper (testable without DB). */
export function buildCsvPreviewFromRows(params: {
  csvText: string;
  plans: Array<{ id: string; name: string; duration_days: number; price_paise: string }>;
  existingPhonesE164: Set<string>;
}): CsvPreviewSummary {
  const parsed = parseCsv(params.csvText);
  if (parsed.length === 0) {
    return { totalRows: 0, validRows: 0, errorRows: 0, totalOpeningBalancePaise: '0', rows: [] };
  }

  const headers = parsed[0]!.map((h) => h.toLowerCase().trim());
  const idx = (names: string[]) => headers.findIndex((h) => names.includes(h));

  const nameIdx = idx(['name', 'full_name', 'member_name']);
  const phoneIdx = idx(['phone', 'mobile', 'phone_number']);
  const planIdx = idx(['plan', 'plan_name']);
  const startIdx = idx(['start_date', 'start']);
  const openingPaidIdx = idx(['opening_paid', 'opening_balance_paid', 'paid_amount']);

  const planByLowerName = new Map(params.plans.map((p) => [p.name.toLowerCase().trim(), p]));
  const seenPhones = new Set<string>();
  const rows: CsvImportRowPreview[] = [];
  let totalOpening = 0n;

  for (let i = 1; i < parsed.length; i += 1) {
    const raw = parsed[i]!;
    const rowNumber = i + 1;
    const errors: string[] = [];

    const fullName = nameIdx >= 0 ? (raw[nameIdx] ?? '').trim() : '';
    const phoneRaw = phoneIdx >= 0 ? (raw[phoneIdx] ?? '').trim() : '';
    const planName = planIdx >= 0 ? (raw[planIdx] ?? '').trim() : '';
    const startDate = startIdx >= 0 ? (raw[startIdx] ?? '').trim() : '';
    const openingRaw = openingPaidIdx >= 0 ? (raw[openingPaidIdx] ?? '').trim() : '';

    if (!fullName) errors.push('Missing member name');

    let phoneE164: string | null = null;
    if (!phoneRaw) {
      errors.push('Missing phone number');
    } else {
      try {
        phoneE164 = normalizePhoneE164(phoneRaw);
        if (seenPhones.has(phoneE164)) {
          errors.push(`Duplicate phone in CSV: ${phoneE164}`);
        } else if (params.existingPhonesE164.has(phoneE164)) {
          errors.push(`Member phone already exists in gym: ${phoneE164}`);
        } else {
          seenPhones.add(phoneE164);
        }
      } catch (err) {
        errors.push(err instanceof Error ? err.message : 'Invalid phone number');
      }
    }

    const plan = planByLowerName.get(planName.toLowerCase()) ?? null;
    if (!plan) {
      errors.push(`Unknown membership plan: ${planName || '(empty)'}`);
    }

    let endDate: string | null = null;
    if (!startDate) {
      errors.push('Missing start_date (expected YYYY-MM-DD)');
    } else {
      try {
        assertIsoDate(startDate);
        if (plan) {
          endDate = calculateInclusiveEndDate(startDate, plan.duration_days);
        }
      } catch (err) {
        errors.push(err instanceof Error ? err.message : 'Invalid start_date');
      }
    }

    let openingPaidPaise = 0n;
    if (openingRaw) {
      try {
        openingPaidPaise = rupeesStringToPaise(openingRaw);
        if (plan && openingPaidPaise > BigInt(plan.price_paise)) {
          errors.push('Opening paid amount exceeds plan price');
        }
      } catch {
        errors.push(`Invalid opening_paid amount: ${openingRaw}`);
      }
    }

    const status = errors.length === 0 ? 'valid' : 'error';
    if (status === 'valid') {
      totalOpening += openingPaidPaise;
    }

    rows.push({
      rowNumber,
      fullName,
      phoneRaw,
      phoneE164,
      planName: plan?.name ?? planName,
      planId: plan?.id ?? null,
      startDate,
      endDate,
      openingPaidPaise: openingPaidPaise.toString(10),
      planPricePaise: plan?.price_paise ?? null,
      status,
      errors,
    });
  }

  const validRows = rows.filter((r) => r.status === 'valid').length;
  return {
    totalRows: rows.length,
    validRows,
    errorRows: rows.length - validRows,
    totalOpeningBalancePaise: totalOpening.toString(10),
    rows,
  };
}

export interface MemberStatusCounts {
  all: number;
  active: number;
  expiring: number;
  expired: number;
  scheduled: number;
}

export async function listMembers(
  gymId: string,
  opts: { search?: string; status?: string; includeArchived?: boolean; limit?: number } = {}
) {
  const { rows } = await listMembersWithMeta(gymId, {
    search: opts.search,
    status: opts.status,
    includeArchived: opts.includeArchived,
    page: 1,
    pageSize: opts.limit ?? 500,
  });
  return rows;
}

export async function listMembersWithMeta(
  gymId: string,
  opts: { search?: string; status?: string; includeArchived?: boolean; page?: number; pageSize?: number } = {}
) {
  return withTenantTx('app', gymId, async (client) => {
    const search = opts.search?.trim().toLowerCase() ?? '';
    const pageSize = Math.min(Math.max(opts.pageSize ?? 60, 1), 5000);
    const page = Math.max(opts.page ?? 1, 1);
    const offset = (page - 1) * pageSize;

    const normalizedStatus = opts.status === 'ending' ? 'expiring' : opts.status;
    const baseWhere: string[] = ['m.gym_id = $1'];
    const baseParams: unknown[] = [gymId];
    if (!opts.includeArchived) {
      baseWhere.push('m.is_archived = FALSE');
    }
    if (search) {
      baseParams.push(`%${search}%`);
      baseWhere.push(
        `(lower(m.full_name) LIKE $${baseParams.length} OR m.phone_e164 LIKE $${baseParams.length} OR lower(COALESCE(m.member_code, '')) LIKE $${baseParams.length})`
      );
    }

    const lateralJoin = `
       LEFT JOIN LATERAL (
         SELECT id, plan_name_snapshot, duration_days_snapshot, start_date, end_date, effective_status, has_successor
         FROM v_memberships_effective v
         WHERE v.gym_id = m.gym_id AND v.member_id = m.id
         ORDER BY
           CASE v.effective_status
             WHEN 'active' THEN 1
             WHEN 'expiring' THEN 2
             WHEN 'scheduled' THEN 3
             WHEN 'expired' THEN 4
             ELSE 5
           END,
           v.end_date DESC
         LIMIT 1
       ) cur ON TRUE`;

    // Authoritative server-side status counts across ALL matching members (never truncated by pageSize!)
    const countsRes = await client.query(
      `SELECT
         COUNT(*)::int AS all_count,
         COUNT(*) FILTER (WHERE cur.effective_status = 'active')::int AS active_count,
         COUNT(*) FILTER (WHERE cur.effective_status = 'expiring')::int AS expiring_count,
         COUNT(*) FILTER (WHERE cur.effective_status = 'expired')::int AS expired_count,
         COUNT(*) FILTER (WHERE cur.effective_status = 'scheduled')::int AS scheduled_count
       FROM members m
       ${lateralJoin}
       WHERE ${baseWhere.join(' AND ')}`,
      baseParams
    );

    const counts: MemberStatusCounts = {
      all: Number(countsRes.rows[0]!.all_count),
      active: Number(countsRes.rows[0]!.active_count),
      expiring: Number(countsRes.rows[0]!.expiring_count),
      expired: Number(countsRes.rows[0]!.expired_count),
      scheduled: Number(countsRes.rows[0]!.scheduled_count),
    };

    const pageWhere = [...baseWhere];
    const pageParams = [...baseParams];
    if (
      normalizedStatus &&
      ['active', 'expiring', 'expired', 'scheduled'].includes(normalizedStatus)
    ) {
      pageParams.push(normalizedStatus);
      pageWhere.push(`cur.effective_status = $${pageParams.length}`);
    }

    const filteredTotal =
      normalizedStatus === 'active'
        ? counts.active
        : normalizedStatus === 'expiring'
          ? counts.expiring
          : normalizedStatus === 'expired'
            ? counts.expired
            : normalizedStatus === 'scheduled'
              ? counts.scheduled
              : counts.all;
    const totalPages = Math.max(1, Math.ceil(filteredTotal / pageSize));

    pageParams.push(pageSize, offset);
    const limitIdx = pageParams.length - 1;
    const offsetIdx = pageParams.length;

    const res = await client.query(
      `SELECT
         m.id, m.member_code, m.full_name, m.phone_e164, m.phone_display, m.notes, m.is_archived, m.created_at,
         cur.id AS membership_id,
         cur.plan_name_snapshot,
         cur.duration_days_snapshot,
         cur.start_date,
         cur.end_date,
         cur.effective_status,
         cur.has_successor,
         fo.id AS fee_id,
         fo.amount_due_paise,
         fo.amount_paid_paise,
         fo.status AS fee_status
       FROM members m
       ${lateralJoin}
       LEFT JOIN fee_obligations fo
         ON fo.gym_id = m.gym_id AND fo.membership_id = cur.id
       WHERE ${pageWhere.join(' AND ')}
       ORDER BY
         CASE cur.effective_status
           WHEN 'expired' THEN 0
           WHEN 'expiring' THEN 1
           WHEN 'active' THEN 2
           WHEN 'scheduled' THEN 3
           ELSE 4
         END ASC,
         cur.end_date ASC NULLS LAST,
         lower(m.full_name) ASC
       LIMIT $${limitIdx} OFFSET $${offsetIdx}`,
      pageParams
    );

    const rows = res.rows.map((r) => ({
      id: String(r.id),
      member_code: r.member_code ? String(r.member_code) : null,
      full_name: String(r.full_name),
      phone_e164: String(r.phone_e164),
      phone_display: String(r.phone_display),
      notes: r.notes ? String(r.notes) : null,
      is_archived: Boolean(r.is_archived),
      membership_id: r.membership_id ? String(r.membership_id) : null,
      plan_name: r.plan_name_snapshot ? String(r.plan_name_snapshot) : null,
      duration_days: r.duration_days_snapshot !== null && r.duration_days_snapshot !== undefined ? Number(r.duration_days_snapshot) : null,
      start_date: r.start_date ? String(r.start_date).slice(0, 10) : null,
      end_date: r.end_date ? String(r.end_date).slice(0, 10) : null,
      effective_status: r.effective_status ? String(r.effective_status) : null,
      has_successor: Boolean(r.has_successor),
      fee_id: r.fee_id ? String(r.fee_id) : null,
      amount_due_paise: r.amount_due_paise !== null && r.amount_due_paise !== undefined ? serializePaise(String(r.amount_due_paise)) : null,
      amount_paid_paise: r.amount_paid_paise !== null && r.amount_paid_paise !== undefined ? serializePaise(String(r.amount_paid_paise)) : null,
      fee_status: r.fee_status ? String(r.fee_status) : null,
    }));

    return {
      rows,
      counts,
      pagination: {
        page: Math.min(page, totalPages),
        pageSize,
        totalCount: filteredTotal,
        totalPages,
      },
    };
  });
}

export async function registerMemberWithPlan(
  gymId: string,
  actorUserId: string,
  input: {
    fullName: string;
    phone: string;
    planId: string;
    startDate: string;
    memberCode?: string | null;
    notes?: string | null;
    initialPaymentRupees?: string;
    paymentMethodNote?: string;
    idempotencyKey?: string;
  }
) {
  const phoneE164 = normalizePhoneE164(input.phone);
  assertIsoDate(input.startDate);
  const initialPaymentPaise = input.initialPaymentRupees?.trim()
    ? rupeesStringToPaise(input.initialPaymentRupees)
    : 0n;

  return withTenantTx('app', gymId, async (client) => {
    const gymRes = await client.query('SELECT timezone, expiring_window_days FROM gyms WHERE id = $1', [gymId]);
    const gym = gymRes.rows[0]!;
    const todayIst = getBusinessDate(new Date(), String(gym.timezone));

    const planRes = await client.query(
      'SELECT id, name, duration_days, price_paise FROM membership_plans WHERE gym_id = $1 AND id = $2 AND is_active = TRUE',
      [gymId, input.planId]
    );
    const plan = planRes.rows[0];
    if (!plan) {
      throw new Error('Selected membership plan not found or inactive');
    }

    const pricePaise = BigInt(String(plan.price_paise));
    if (initialPaymentPaise > pricePaise) {
      throw new Error('Initial payment cannot exceed plan price');
    }

    const endDate = calculateInclusiveEndDate(input.startDate, Number(plan.duration_days));
    const effectiveStatus = computeEffectiveMembershipStatus({
      startDate: input.startDate,
      endDate,
      businessDate: todayIst,
      expiringWindowDays: Number(gym.expiring_window_days),
      hasSuccessor: false,
    });

    const memberId = generateUuid();
    const membershipId = generateUuid();
    const feeId = generateUuid();
    const renewalKey = input.idempotencyKey ?? `init:${memberId}`;

    await client.query(
      `INSERT INTO members (id, gym_id, member_code, full_name, phone_e164, phone_display, notes)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [memberId, gymId, input.memberCode ?? null, input.fullName.trim(), phoneE164, phoneE164, input.notes ?? null]
    );

    await client.query(
      `INSERT INTO memberships (
         id, gym_id, member_id, plan_id, previous_membership_id,
         plan_name_snapshot, duration_days_snapshot, start_date, end_date,
         status, renewal_type, renewal_idempotency_key, renewed_by_user_id
       ) VALUES ($1, $2, $3, $4, NULL, $5, $6, $7, $8, $9, 'initial', $10, $11)`,
      [
        membershipId,
        gymId,
        memberId,
        plan.id,
        plan.name,
        plan.duration_days,
        input.startDate,
        endDate,
        effectiveStatus,
        renewalKey,
        actorUserId,
      ]
    );

    const feeStatus = computeFeeStatus(pricePaise, initialPaymentPaise);
    await client.query(
      `INSERT INTO fee_obligations (
         id, gym_id, membership_id, member_id, amount_due_paise, amount_paid_paise, status, due_date, authority_source
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'gym_manager')`,
      [feeId, gymId, membershipId, memberId, pricePaise.toString(10), initialPaymentPaise.toString(10), feeStatus, input.startDate]
    );

    if (initialPaymentPaise > 0n) {
      await client.query(
        `INSERT INTO payment_records (
           id, gym_id, fee_obligation_id, membership_id, member_id,
           entry_type, amount_paise, payment_date, payment_method_note,
           authority_source, idempotency_key, recorded_by_user_id
         ) VALUES ($1, $2, $3, $4, $5, 'manual_payment', $6, $7, $8, 'gym_manager', $9, $10)`,
        [
          generateUuid(),
          gymId,
          feeId,
          membershipId,
          memberId,
          initialPaymentPaise.toString(10),
          todayIst,
          input.paymentMethodNote ?? 'initial_payment',
          `pay-init:${membershipId}`,
          actorUserId,
        ]
      );
    }

    await client.query(
      `INSERT INTO audit_logs (id, gym_id, actor_user_id, actor_type, action, entity_type, entity_id, metadata)
       VALUES ($1, $2, $3, 'owner', 'member_registered', 'member', $4, $5::jsonb)`,
      [
        generateUuid(),
        gymId,
        actorUserId,
        memberId,
        JSON.stringify({ membership_id: membershipId, plan_id: plan.id, start_date: input.startDate, end_date: endDate }),
      ]
    );

    return {
      memberId,
      membershipId,
      feeId,
      phoneE164,
      startDate: input.startDate,
      endDate,
      effectiveStatus,
      amountDuePaise: pricePaise.toString(10),
      amountPaidPaise: initialPaymentPaise.toString(10),
      feeStatus,
    };
  });
}

export async function getMemberProfile(gymId: string, memberId: string) {
  return withTenantTx('app', gymId, async (client) => {
    const memberRes = await client.query(
      `SELECT id, member_code, full_name, phone_e164, phone_display, notes, is_archived, created_at, updated_at
       FROM members WHERE gym_id = $1 AND id = $2`,
      [gymId, memberId]
    );
    const member = memberRes.rows[0];
    if (!member) return null;

    const membershipsRes = await client.query(
      `SELECT v.id, v.plan_id, v.previous_membership_id, v.plan_name_snapshot, v.duration_days_snapshot,
              v.start_date, v.end_date, v.effective_status, v.renewal_type, v.deferred_fee_approved,
              v.deferred_fee_note, v.has_successor, v.created_at,
              fo.id AS fee_id, fo.amount_due_paise, fo.amount_paid_paise, fo.status AS fee_status
       FROM v_memberships_effective v
       LEFT JOIN fee_obligations fo ON fo.gym_id = v.gym_id AND fo.membership_id = v.id
       WHERE v.gym_id = $1 AND v.member_id = $2
       ORDER BY v.start_date DESC`,
      [gymId, memberId]
    );

    const paymentsRes = await client.query(
      `SELECT id, fee_obligation_id, membership_id, entry_type, amount_paise, reverses_payment_id,
              reversal_reason, payment_date, payment_method_note, reference_note, created_at
       FROM payment_records
       WHERE gym_id = $1 AND member_id = $2
       ORDER BY created_at DESC`,
      [gymId, memberId]
    );

    const followUpsRes = await client.query(
      `SELECT id, membership_id, milestone, channel, scheduled_for_date, is_catchup,
              status, message_text, whatsapp_opened_at, outcome, outcome_note, completed_at, cancelled_reason
       FROM follow_up_tasks
       WHERE gym_id = $1 AND member_id = $2
       ORDER BY scheduled_for_date DESC, created_at DESC`,
      [gymId, memberId]
    );

    return {
      member,
      memberships: membershipsRes.rows.map((r) => ({
        ...r,
        start_date: String(r.start_date).slice(0, 10),
        end_date: String(r.end_date).slice(0, 10),
        amount_due_paise: r.amount_due_paise !== null ? serializePaise(String(r.amount_due_paise)) : null,
        amount_paid_paise: r.amount_paid_paise !== null ? serializePaise(String(r.amount_paid_paise)) : null,
      })),
      payments: paymentsRes.rows.map((p) => ({
        ...p,
        payment_date: String(p.payment_date).slice(0, 10),
        amount_paise: serializePaise(String(p.amount_paise)),
      })),
      followUps: followUpsRes.rows.map((f) => ({
        ...f,
        scheduled_for_date: String(f.scheduled_for_date).slice(0, 10),
      })),
    };
  });
}

export async function previewMemberCsvImport(gymId: string, csvText: string): Promise<CsvPreviewSummary> {
  return withTenantTx('app', gymId, async (client) => {
    const plansRes = await client.query(
      'SELECT id, name, duration_days, price_paise FROM membership_plans WHERE gym_id = $1 AND is_active = TRUE',
      [gymId]
    );
    const phonesRes = await client.query('SELECT phone_e164 FROM members WHERE gym_id = $1', [gymId]);
    const existingPhones = new Set(phonesRes.rows.map((r) => String(r.phone_e164)));
    return buildCsvPreviewFromRows({
      csvText,
      plans: plansRes.rows.map((p) => ({
        id: String(p.id),
        name: String(p.name),
        duration_days: Number(p.duration_days),
        price_paise: String(p.price_paise),
      })),
      existingPhonesE164: existingPhones,
    });
  });
}

export async function commitMemberCsvImport(gymId: string, actorUserId: string, csvText: string) {
  return withTenantTx('app', gymId, async (client) => {
    const gymRes = await client.query('SELECT timezone, expiring_window_days FROM gyms WHERE id = $1', [gymId]);
    const gym = gymRes.rows[0]!;
    const todayIst = getBusinessDate(new Date(), String(gym.timezone));

    const plansRes = await client.query(
      'SELECT id, name, duration_days, price_paise FROM membership_plans WHERE gym_id = $1 AND is_active = TRUE',
      [gymId]
    );
    const phonesRes = await client.query('SELECT phone_e164 FROM members WHERE gym_id = $1', [gymId]);
    const preview = buildCsvPreviewFromRows({
      csvText,
      plans: plansRes.rows.map((p) => ({
        id: String(p.id),
        name: String(p.name),
        duration_days: Number(p.duration_days),
        price_paise: String(p.price_paise),
      })),
      existingPhonesE164: new Set(phonesRes.rows.map((r) => String(r.phone_e164))),
    });

    if (preview.totalRows === 0) {
      throw new Error('CSV import aborted: no member rows found');
    }
    if (preview.errorRows > 0) {
      throw new Error(`CSV import aborted: ${preview.errorRows} row(s) have validation errors`);
    }

    const planMap = new Map(plansRes.rows.map((p) => [String(p.id), p]));
    let importedCount = 0;

    for (const row of preview.rows) {
      const plan = planMap.get(row.planId!)!;
      const memberId = generateUuid();
      const membershipId = generateUuid();
      const feeId = generateUuid();
      const pricePaise = BigInt(String(plan.price_paise));
      const openingPaidPaise = BigInt(row.openingPaidPaise);
      const effectiveStatus = computeEffectiveMembershipStatus({
        startDate: row.startDate,
        endDate: row.endDate!,
        businessDate: todayIst,
        expiringWindowDays: Number(gym.expiring_window_days),
        hasSuccessor: false,
      });

      await client.query(
        `INSERT INTO members (id, gym_id, full_name, phone_e164, phone_display)
         VALUES ($1, $2, $3, $4, $4)`,
        [memberId, gymId, row.fullName, row.phoneE164]
      );

      await client.query(
        `INSERT INTO memberships (
           id, gym_id, member_id, plan_id, previous_membership_id,
           plan_name_snapshot, duration_days_snapshot, start_date, end_date,
           status, renewal_type, renewal_idempotency_key, renewed_by_user_id
         ) VALUES ($1, $2, $3, $4, NULL, $5, $6, $7, $8, $9, 'csv_import', $10, $11)`,
        [
          membershipId,
          gymId,
          memberId,
          plan.id,
          plan.name,
          plan.duration_days,
          row.startDate,
          row.endDate,
          effectiveStatus,
          `csv:${membershipId}`,
          actorUserId,
        ]
      );

      const feeStatus = computeFeeStatus(pricePaise, openingPaidPaise);
      await client.query(
        `INSERT INTO fee_obligations (
           id, gym_id, membership_id, member_id, amount_due_paise, amount_paid_paise, status, due_date, authority_source
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'gym_manager')`,
        [feeId, gymId, membershipId, memberId, pricePaise.toString(10), openingPaidPaise.toString(10), feeStatus, row.startDate]
      );

      if (openingPaidPaise > 0n) {
        // Strictly recorded as opening_balance so it NEVER inflates daily/monthly new collections (Q-02)
        await client.query(
          `INSERT INTO payment_records (
             id, gym_id, fee_obligation_id, membership_id, member_id,
             entry_type, amount_paise, payment_date, payment_method_note,
             reference_note, authority_source, idempotency_key, recorded_by_user_id
           ) VALUES ($1, $2, $3, $4, $5, 'opening_balance', $6, $7, 'csv_import', 'Historical opening balance', 'gym_manager', $8, $9)`,
          [
            generateUuid(),
            gymId,
            feeId,
            membershipId,
            memberId,
            openingPaidPaise.toString(10),
            row.startDate,
            `csv-opening:${membershipId}`,
            actorUserId,
          ]
        );
      }

      importedCount += 1;
    }

    await client.query(
      `INSERT INTO audit_logs (id, gym_id, actor_user_id, actor_type, action, entity_type, entity_id, metadata)
       VALUES ($1, $2, $3, 'owner', 'members_csv_imported', 'member', NULL, $4::jsonb)`,
      [
        generateUuid(),
        gymId,
        actorUserId,
        JSON.stringify({ imported_count: importedCount, total_opening_balance_paise: preview.totalOpeningBalancePaise }),
      ]
    );

    return { importedCount, totalOpeningBalancePaise: preview.totalOpeningBalancePaise };
  });
}
