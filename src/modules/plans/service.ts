import { withTenantTx } from '@/lib/db';
import { rupeesStringToPaise, serializePaise } from '@/lib/money';
import { generateUuid } from '@/modules/auth/tokens';

export interface PlanDto {
  id: string;
  name: string;
  duration_days: number;
  price_paise: string;
  is_active: boolean;
  member_count?: number;
  created_at: string;
  updated_at: string;
}

function mapPlanRow(row: Record<string, unknown>): PlanDto {
  return {
    id: String(row.id),
    name: String(row.name),
    duration_days: Number(row.duration_days),
    price_paise: serializePaise(String(row.price_paise)),
    is_active: Boolean(row.is_active),
    member_count: row.member_count !== undefined && row.member_count !== null ? Number(row.member_count) : undefined,
    created_at: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
    updated_at: row.updated_at instanceof Date ? row.updated_at.toISOString() : String(row.updated_at),
  };
}

export async function listPlans(gymId: string, includeInactive = false): Promise<PlanDto[]> {
  return withTenantTx('app', gymId, async (client) => {
    const res = await client.query(
      `SELECT p.id, p.name, p.duration_days, p.price_paise, p.is_active, p.created_at, p.updated_at,
              (
                SELECT COUNT(DISTINCT v.member_id)::int
                FROM v_memberships_effective v
                JOIN members m ON m.gym_id = v.gym_id AND m.id = v.member_id
                WHERE v.gym_id = p.gym_id
                  AND v.plan_id = p.id
                  AND m.is_archived = FALSE
                  AND v.effective_status IN ('active', 'expiring', 'scheduled')
              ) AS member_count
       FROM membership_plans p
       WHERE p.gym_id = $1 ${includeInactive ? '' : 'AND p.is_active = TRUE'}
       ORDER BY p.is_active DESC, p.duration_days ASC, lower(p.name) ASC`,
      [gymId]
    );
    return res.rows.map(mapPlanRow);
  });
}

export async function createPlan(
  gymId: string,
  actorUserId: string,
  input: { name: string; durationDays: number; priceRupees: string }
): Promise<PlanDto> {
  const pricePaise = rupeesStringToPaise(input.priceRupees);
  const planId = generateUuid();

  return withTenantTx('app', gymId, async (client) => {
    const res = await client.query(
      `INSERT INTO membership_plans (id, gym_id, name, duration_days, price_paise, is_active)
       VALUES ($1, $2, $3, $4, $5, TRUE)
       RETURNING id, name, duration_days, price_paise, is_active, created_at, updated_at`,
      [planId, gymId, input.name.trim(), input.durationDays, pricePaise.toString(10)]
    );
    await client.query(
      `INSERT INTO audit_logs (id, gym_id, actor_user_id, actor_type, action, entity_type, entity_id, metadata)
       VALUES ($1, $2, $3, 'owner', 'plan_created', 'membership_plan', $4, $5::jsonb)`,
      [
        generateUuid(),
        gymId,
        actorUserId,
        planId,
        JSON.stringify({ name: input.name.trim(), duration_days: input.durationDays, price_paise: pricePaise.toString(10) }),
      ]
    );
    return mapPlanRow(res.rows[0]!);
  });
}

export async function updatePlan(
  gymId: string,
  actorUserId: string,
  planId: string,
  input: { name?: string; durationDays?: number; priceRupees?: string; isActive?: boolean }
): Promise<PlanDto | null> {
  const pricePaise = input.priceRupees !== undefined ? rupeesStringToPaise(input.priceRupees) : undefined;

  return withTenantTx('app', gymId, async (client) => {
    const res = await client.query(
      `UPDATE membership_plans
       SET name = COALESCE($3, name),
           duration_days = COALESCE($4, duration_days),
           price_paise = COALESCE($5, price_paise),
           is_active = COALESCE($6, is_active),
           updated_at = NOW()
       WHERE gym_id = $1 AND id = $2
       RETURNING id, name, duration_days, price_paise, is_active, created_at, updated_at`,
      [
        gymId,
        planId,
        input.name !== undefined ? input.name.trim() : null,
        input.durationDays ?? null,
        pricePaise !== undefined ? pricePaise.toString(10) : null,
        input.isActive ?? null,
      ]
    );
    if (!res.rows[0]) return null;
    await client.query(
      `INSERT INTO audit_logs (id, gym_id, actor_user_id, actor_type, action, entity_type, entity_id, metadata)
       VALUES ($1, $2, $3, 'owner', 'plan_updated', 'membership_plan', $4, '{}'::jsonb)`,
      [generateUuid(), gymId, actorUserId, planId]
    );
    return mapPlanRow(res.rows[0]);
  });
}
