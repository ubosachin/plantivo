import type {
  ModuleCode,
  PaginatedResult,
  PlanCatalogItem,
  PlanCode,
  SubscriptionOverviewItem,
  SubscriptionStatus,
  UsageResourceType,
  UsageUnit,
} from "@plantivo/contracts";
import { recordAuditEvent, withUserTransaction } from "@plantivo/database";
import type { assignSubscriptionSchema, z } from "@plantivo/validation";
import type { Pool } from "pg";

import { AppError } from "../../../common/errors.js";

export type AssignSubscriptionInput = z.infer<typeof assignSubscriptionSchema>;

export async function listSubscriptions(params: {
  platformPool: Pool;
  actorUserId: string;
  status?: string | undefined;
  expiringWithinDays?: number | undefined;
  search?: string | undefined;
  page?: number | undefined;
  pageSize?: number | undefined;
}): Promise<PaginatedResult<SubscriptionOverviewItem>> {
  return withUserTransaction(params.platformPool, params.actorUserId, async ({ client }) => {
    const conditions: string[] = [];
    const values: unknown[] = [];

    if (params.status && params.status !== "all") {
      values.push(params.status);
      conditions.push(`s.subscription_status = $${values.length}`);
    }
    if (params.expiringWithinDays) {
      values.push(params.expiringWithinDays);
      conditions.push(
        `s.subscription_status IN ('ACTIVE','TRIALING','GRACE_PERIOD','PAST_DUE') AND s.current_period_end <= now() + ($${values.length}::integer * interval '1 day')`,
      );
    }
    if (params.search) {
      values.push(`%${params.search.trim().toLowerCase()}%`);
      const p = `$${values.length}`;
      conditions.push(`(lower(t.display_name) LIKE ${p} OR lower(t.tenant_code) LIKE ${p})`);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
    const res = await client.query<{
      subscription_id: string;
      tenant_id: string;
      tenant_name: string;
      tenant_code: string;
      plan_id: string;
      plan_code: PlanCode;
      plan_name: string;
      plan_version_id: string;
      plan_version: number;
      billing_cycle: "MONTHLY" | "ANNUAL" | "CUSTOM";
      subscription_status: SubscriptionStatus;
      starts_at: Date;
      trial_ends_at: Date | null;
      current_period_start: Date;
      current_period_end: Date;
      grace_period_ends_at: Date | null;
      cancel_at_period_end: boolean;
      created_at: Date;
    }>(
      `SELECT
         s.id AS subscription_id,
         s.tenant_id,
         t.display_name AS tenant_name,
         t.tenant_code,
         p.id AS plan_id,
         p.plan_code,
         p.name AS plan_name,
         s.plan_version_id,
         pv.version AS plan_version,
         s.billing_cycle,
         s.subscription_status,
         s.starts_at,
         s.trial_ends_at,
         s.current_period_start,
         s.current_period_end,
         s.grace_period_ends_at,
         s.cancel_at_period_end,
         s.created_at
       FROM platform.subscriptions s
       INNER JOIN platform.tenants t ON t.id = s.tenant_id
       INNER JOIN platform.plan_versions pv ON pv.id = s.plan_version_id
       INNER JOIN platform.plans p ON p.id = pv.plan_id
       ${whereClause}
       ORDER BY s.created_at DESC`,
      values,
    );

    const nowMs = Date.now();
    const mapped: SubscriptionOverviewItem[] = res.rows.map((r) => ({
      subscriptionId: r.subscription_id,
      tenantId: r.tenant_id,
      tenantName: r.tenant_name,
      tenantCode: r.tenant_code,
      planId: r.plan_id,
      planCode: r.plan_code,
      planName: r.plan_name,
      planVersionId: r.plan_version_id,
      planVersion: r.plan_version,
      billingCycle: r.billing_cycle,
      subscriptionStatus: r.subscription_status,
      startsAt: new Date(r.starts_at).toISOString(),
      trialEndsAt: r.trial_ends_at ? new Date(r.trial_ends_at).toISOString() : null,
      currentPeriodStart: new Date(r.current_period_start).toISOString(),
      currentPeriodEnd: new Date(r.current_period_end).toISOString(),
      gracePeriodEndsAt: r.grace_period_ends_at
        ? new Date(r.grace_period_ends_at).toISOString()
        : null,
      daysRemaining: Math.ceil(
        (new Date(r.current_period_end).getTime() - nowMs) / (24 * 60 * 60 * 1000),
      ),
      cancelAtPeriodEnd: r.cancel_at_period_end,
      createdAt: new Date(r.created_at).toISOString(),
    }));

    const page = params.page ?? 1;
    const pageSize = params.pageSize ?? 25;
    const total = mapped.length;
    const offset = (page - 1) * pageSize;
    return {
      items: mapped.slice(offset, offset + pageSize),
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  });
}

export async function getSubscriptionDetail(params: {
  platformPool: Pool;
  actorUserId: string;
  subscriptionId: string;
}) {
  return withUserTransaction(params.platformPool, params.actorUserId, async ({ client }) => {
    const res = await client.query<{
      subscription_id: string;
      tenant_id: string;
      tenant_name: string;
      tenant_code: string;
      plan_id: string;
      plan_code: PlanCode;
      plan_name: string;
      plan_version_id: string;
      plan_version: number;
      billing_cycle: "MONTHLY" | "ANNUAL" | "CUSTOM";
      subscription_status: SubscriptionStatus;
      starts_at: Date;
      trial_ends_at: Date | null;
      current_period_start: Date;
      current_period_end: Date;
      grace_period_ends_at: Date | null;
      cancel_at_period_end: boolean;
      created_at: Date;
    }>(
      `SELECT
         s.id AS subscription_id, s.tenant_id, t.display_name AS tenant_name, t.tenant_code,
         p.id AS plan_id, p.plan_code, p.name AS plan_name, s.plan_version_id, pv.version AS plan_version,
         s.billing_cycle, s.subscription_status, s.starts_at, s.trial_ends_at,
         s.current_period_start, s.current_period_end, s.grace_period_ends_at,
         s.cancel_at_period_end, s.created_at
       FROM platform.subscriptions s
       INNER JOIN platform.tenants t ON t.id = s.tenant_id
       INNER JOIN platform.plan_versions pv ON pv.id = s.plan_version_id
       INNER JOIN platform.plans p ON p.id = pv.plan_id
       WHERE s.id = $1
       LIMIT 1`,
      [params.subscriptionId],
    );
    const r = res.rows[0];
    if (!r) {
      throw new AppError({
        statusCode: 404,
        code: "NOT_FOUND",
        message: "Subscription record not found.",
      });
    }

    const [modRes, limRes, historyRes] = await Promise.all([
      client.query<{ module_code: ModuleCode }>(
        `SELECT m.module_code
         FROM platform.plan_modules pm
         INNER JOIN platform.modules m ON m.id = pm.module_id
         WHERE pm.plan_version_id = $1 AND pm.enabled = true`,
        [r.plan_version_id],
      ),
      client.query<{
        resource_type: UsageResourceType;
        unit: UsageUnit;
        limit_value: string | null;
        is_unlimited: boolean;
      }>(
        `SELECT resource_type, unit, limit_value::text, is_unlimited
         FROM platform.usage_limits WHERE plan_version_id = $1`,
        [r.plan_version_id],
      ),
      client.query<{
        id: string;
        subscription_status: SubscriptionStatus;
        plan_code: PlanCode;
        version: number;
        current_period_start: Date;
        current_period_end: Date;
        created_at: Date;
      }>(
        `SELECT s.id, s.subscription_status, p.plan_code, pv.version, s.current_period_start, s.current_period_end, s.created_at
         FROM platform.subscriptions s
         INNER JOIN platform.plan_versions pv ON pv.id = s.plan_version_id
         INNER JOIN platform.plans p ON p.id = pv.plan_id
         WHERE s.tenant_id = $1
         ORDER BY s.created_at DESC`,
        [r.tenant_id],
      ),
    ]);

    return {
      subscription: {
        subscriptionId: r.subscription_id,
        tenantId: r.tenant_id,
        tenantName: r.tenant_name,
        tenantCode: r.tenant_code,
        planId: r.plan_id,
        planCode: r.plan_code,
        planName: r.plan_name,
        planVersionId: r.plan_version_id,
        planVersion: r.plan_version,
        billingCycle: r.billing_cycle,
        subscriptionStatus: r.subscription_status,
        startsAt: new Date(r.starts_at).toISOString(),
        trialEndsAt: r.trial_ends_at ? new Date(r.trial_ends_at).toISOString() : null,
        currentPeriodStart: new Date(r.current_period_start).toISOString(),
        currentPeriodEnd: new Date(r.current_period_end).toISOString(),
        gracePeriodEndsAt: r.grace_period_ends_at
          ? new Date(r.grace_period_ends_at).toISOString()
          : null,
        daysRemaining: Math.ceil(
          (new Date(r.current_period_end).getTime() - Date.now()) / (24 * 60 * 60 * 1000),
        ),
        cancelAtPeriodEnd: r.cancel_at_period_end,
        createdAt: new Date(r.created_at).toISOString(),
      },
      includedModules: modRes.rows.map((m) => m.module_code),
      planLimits: limRes.rows.map((l) => ({
        resourceType: l.resource_type,
        unit: l.unit,
        limitValue: l.limit_value !== null ? Number(l.limit_value) : null,
        isUnlimited: l.is_unlimited,
      })),
      tenantSubscriptionHistory: historyRes.rows.map((h) => ({
        id: h.id,
        subscriptionStatus: h.subscription_status,
        planCode: h.plan_code,
        planVersion: h.version,
        periodStart: new Date(h.current_period_start).toISOString(),
        periodEnd: new Date(h.current_period_end).toISOString(),
        createdAt: new Date(h.created_at).toISOString(),
      })),
    };
  });
}

export async function listPlansCatalog(params: {
  platformPool: Pool;
  actorUserId: string;
}): Promise<PlanCatalogItem[]> {
  return withUserTransaction(params.platformPool, params.actorUserId, async ({ client }) => {
    const [plansRes, versionsRes, modsRes, limitsRes] = await Promise.all([
      client.query<{
        id: string;
        plan_code: PlanCode;
        name: string;
        description: string | null;
        status: string;
      }>(`SELECT id, plan_code, name, description, status FROM platform.plans ORDER BY name ASC`),
      client.query<{
        id: string;
        plan_id: string;
        version: number;
        status: string;
        effective_from: Date;
      }>(
        `SELECT id, plan_id, version, status, effective_from FROM platform.plan_versions ORDER BY version DESC`,
      ),
      client.query<{ plan_version_id: string; module_code: ModuleCode }>(
        `SELECT pm.plan_version_id, m.module_code
         FROM platform.plan_modules pm
         INNER JOIN platform.modules m ON m.id = pm.module_id
         WHERE pm.enabled = true`,
      ),
      client.query<{
        plan_version_id: string;
        resource_type: UsageResourceType;
        unit: UsageUnit;
        limit_value: string | null;
        is_unlimited: boolean;
      }>(
        `SELECT plan_version_id, resource_type, unit, limit_value::text, is_unlimited
         FROM platform.usage_limits WHERE plan_version_id IS NOT NULL`,
      ),
    ]);

    return plansRes.rows.map((p) => ({
      planId: p.id,
      planCode: p.plan_code,
      name: p.name,
      description: p.description,
      status: p.status,
      versions: versionsRes.rows
        .filter((v) => v.plan_id === p.id)
        .map((v) => ({
          planVersionId: v.id,
          version: v.version,
          status: v.status,
          effectiveFrom: new Date(v.effective_from).toISOString(),
          moduleCodes: modsRes.rows
            .filter((m) => m.plan_version_id === v.id)
            .map((m) => m.module_code),
          limits: limitsRes.rows
            .filter((l) => l.plan_version_id === v.id)
            .map((l) => ({
              resourceType: l.resource_type,
              unit: l.unit,
              limitValue: l.limit_value !== null ? Number(l.limit_value) : null,
              isUnlimited: l.is_unlimited,
            })),
        })),
    }));
  });
}

export async function listPlanVersions(params: {
  platformPool: Pool;
  actorUserId: string;
  planId: string;
}) {
  const catalog = await listPlansCatalog({
    platformPool: params.platformPool,
    actorUserId: params.actorUserId,
  });
  const plan = catalog.find((p) => p.planId === params.planId);
  if (!plan) {
    throw new AppError({
      statusCode: 404,
      code: "NOT_FOUND",
      message: "Subscription plan not found.",
    });
  }
  return plan;
}

export async function assignTenantSubscription(params: {
  platformPool: Pool;
  actorUserId: string;
  tenantId: string;
  input: AssignSubscriptionInput;
  requestId: string;
}) {
  const startsAt = params.input.startsAt ? new Date(params.input.startsAt) : new Date();
  const periodEnd = new Date(params.input.periodEnd);
  if (periodEnd <= startsAt) {
    throw new AppError({
      statusCode: 400,
      code: "VALIDATION_ERROR",
      message: "Subscription period end must be after start timestamp.",
    });
  }

  return withUserTransaction(params.platformPool, params.actorUserId, async ({ client }) => {
    const tenantRes = await client.query<{ id: string; status: string }>(
      `SELECT id, status FROM platform.tenants WHERE id = $1 FOR UPDATE`,
      [params.tenantId],
    );
    const tenant = tenantRes.rows[0];
    if (!tenant) {
      throw new AppError({
        statusCode: 404,
        code: "TENANT_NOT_FOUND",
        message: "Organization was not found.",
      });
    }
    if (tenant.status === "ARCHIVED") {
      throw new AppError({
        statusCode: 400,
        code: "INVALID_LIFECYCLE_TRANSITION",
        message: "Cannot assign subscription to an archived organization.",
      });
    }

    const pvRes = await client.query<{
      id: string;
      plan_code: PlanCode;
      version: number;
      status: string;
    }>(
      `SELECT pv.id, p.plan_code, pv.version, pv.status
       FROM platform.plan_versions pv
       INNER JOIN platform.plans p ON p.id = pv.plan_id
       WHERE pv.id = $1 LIMIT 1`,
      [params.input.planVersionId],
    );
    const nextPlanVersion = pvRes.rows[0];
    if (!nextPlanVersion || nextPlanVersion.status !== "ACTIVE") {
      throw new AppError({
        statusCode: 400,
        code: "VALIDATION_ERROR",
        message: "Target plan version does not exist or is not ACTIVE.",
      });
    }

    const prevSubRes = await client.query<{
      id: string;
      plan_version_id: string;
      subscription_status: SubscriptionStatus;
      plan_code: PlanCode;
      version: number;
    }>(
      `SELECT s.id, s.plan_version_id, s.subscription_status, p.plan_code, pv.version
       FROM platform.subscriptions s
       INNER JOIN platform.plan_versions pv ON pv.id = s.plan_version_id
       INNER JOIN platform.plans p ON p.id = pv.plan_id
       WHERE s.tenant_id = $1
         AND s.subscription_status IN ('TRIALING', 'ACTIVE', 'PAST_DUE', 'GRACE_PERIOD')
       FOR UPDATE`,
      [params.tenantId],
    );

    const prevSub = prevSubRes.rows[0] ?? null;
    if (prevSub) {
      await client.query(
        `UPDATE platform.subscriptions
         SET subscription_status = 'CANCELLED',
             cancelled_at = now(),
             updated_at = now()
         WHERE id = $1`,
        [prevSub.id],
      );
    }

    const insRes = await client.query<{ id: string }>(
      `INSERT INTO platform.subscriptions (
        tenant_id, plan_version_id, subscription_status, billing_cycle,
        starts_at, trial_ends_at, current_period_start, current_period_end
      ) VALUES ($1, $2, $3, $4, $5, $6, $5, $7)
      RETURNING id`,
      [
        params.tenantId,
        params.input.planVersionId,
        params.input.subscriptionStatus,
        params.input.billingCycle,
        startsAt.toISOString(),
        params.input.trialEndsAt ?? null,
        periodEnd.toISOString(),
      ],
    );
    const newSubId = insRes.rows[0]!.id;

    // Align TRIAL -> ACTIVE tenant status if activating a paid/active plan subscription
    if (tenant.status === "TRIAL" && params.input.subscriptionStatus === "ACTIVE") {
      await client.query(
        `UPDATE platform.tenants
         SET status = 'ACTIVE', version = version + 1, updated_at = now()
         WHERE id = $1`,
        [params.tenantId],
      );
      await client.query(
        `INSERT INTO platform.tenant_status_history (
          tenant_id, previous_status, new_status, reason, actor_id, request_id
        ) VALUES ($1, 'TRIAL', 'ACTIVE', $2, $3, $4)`,
        [
          params.tenantId,
          `Subscription upgraded: ${params.input.reason}`,
          params.actorUserId,
          params.requestId,
        ],
      );
    }

    await recordAuditEvent(client, {
      scope: "PLATFORM",
      tenantId: params.tenantId,
      actorUserId: params.actorUserId,
      actorType: "PLATFORM_ADMIN",
      eventType: "SUBSCRIPTION_ASSIGNED",
      entityType: "subscription",
      entityId: newSubId,
      requestId: params.requestId,
      outcome: "success",
      safeMetadata: {
        previousPlan: prevSub ? `${prevSub.plan_code}@v${prevSub.version}` : null,
        previousStatus: prevSub?.subscription_status ?? null,
        newPlan: `${nextPlanVersion.plan_code}@v${nextPlanVersion.version}`,
        newStatus: params.input.subscriptionStatus,
        reason: params.input.reason,
      },
    });

    return {
      subscriptionId: newSubId,
      previousPlanCode: prevSub?.plan_code ?? null,
      newPlanCode: nextPlanVersion.plan_code,
      newPlanVersion: nextPlanVersion.version,
      subscriptionStatus: params.input.subscriptionStatus,
    };
  });
}
