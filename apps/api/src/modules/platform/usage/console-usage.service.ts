import type { UsageOverviewItem, UsageResourceType, UsageUnit } from "@plantivo/contracts";
import { recordAuditEvent, withUserTransaction } from "@plantivo/database";
import type { updateUsageLimitSchema, z } from "@plantivo/validation";
import type { Pool } from "pg";

import { AppError } from "../../../common/errors.js";
import {
  evaluateUsageHealthStatus,
  getConfiguredWarningThreshold,
  insertDeduplicatedPlatformNotification,
} from "../console/console-helpers.js";
import { loadPerTenantAggregateMap } from "../organizations/organizations.service.js";

export type UpdateUsageLimitInput = z.infer<typeof updateUsageLimitSchema>;

const RESOURCE_UNITS: Record<UsageResourceType, UsageUnit> = {
  MAX_USERS: "COUNT",
  MAX_COMPANIES: "COUNT",
  MAX_PLANTS: "COUNT",
  MAX_WAREHOUSES: "COUNT",
  STORAGE_BYTES: "BYTES",
  MONTHLY_API_CALLS: "REQUESTS",
  MONTHLY_EXPORTS: "EXPORTS",
};

const ALL_RESOURCES: UsageResourceType[] = [
  "MAX_USERS",
  "MAX_COMPANIES",
  "MAX_PLANTS",
  "MAX_WAREHOUSES",
  "STORAGE_BYTES",
  "MONTHLY_API_CALLS",
  "MONTHLY_EXPORTS",
];

export async function listPlatformUsage(params: {
  platformPool: Pool;
  actorUserId: string;
  tenantId?: string | undefined;
  resourceType?: UsageResourceType | undefined;
  statusFilter?: string | undefined;
  unlimitedFilter?: "all" | "unlimited" | "limited" | undefined;
}): Promise<UsageOverviewItem[]> {
  return withUserTransaction(params.platformPool, params.actorUserId, async ({ client }) => {
    const [tenantsRes, limitsRes, usageRes, aggMap, thresholdPct] = await Promise.all([
      client.query<{
        id: string;
        display_name: string;
        tenant_code: string;
        plan_version_id: string | null;
      }>(
        `SELECT t.id, t.display_name, t.tenant_code, sub.plan_version_id
         FROM platform.tenants t
         LEFT JOIN LATERAL (
           SELECT s.plan_version_id FROM platform.subscriptions s
           WHERE s.tenant_id = t.id ORDER BY s.created_at DESC LIMIT 1
         ) sub ON true
         WHERE ($1::uuid IS NULL OR t.id = $1::uuid)
         ORDER BY t.display_name ASC`,
        [params.tenantId ?? null],
      ),
      client.query<{
        tenant_id: string | null;
        plan_version_id: string | null;
        resource_type: UsageResourceType;
        unit: UsageUnit;
        limit_value: string | null;
        is_unlimited: boolean;
      }>(
        `SELECT tenant_id, plan_version_id, resource_type, unit, limit_value::text, is_unlimited FROM platform.usage_limits`,
      ),
      client.query<{
        tenant_id: string;
        resource_type: UsageResourceType;
        quantity: string;
        last_calculated_at: Date;
      }>(
        `SELECT tenant_id, resource_type, quantity::text, last_calculated_at
         FROM platform.usage_records ORDER BY last_calculated_at DESC`,
      ),
      loadPerTenantAggregateMap(client),
      getConfiguredWarningThreshold(client),
    ]);

    const items: UsageOverviewItem[] = [];
    for (const t of tenantsRes.rows) {
      const agg = aggMap.get(t.id);
      const liveCounts = new Map<UsageResourceType, number>([
        ["MAX_USERS", Number(agg?.active_membership_count ?? "0")],
        ["MAX_COMPANIES", Number(agg?.company_count ?? "0")],
        ["MAX_PLANTS", Number(agg?.plant_count ?? "0")],
        ["MAX_WAREHOUSES", Number(agg?.warehouse_count ?? "0")],
      ]);

      for (const resourceType of ALL_RESOURCES) {
        if (params.resourceType && params.resourceType !== resourceType) continue;

        const tenantLimit = limitsRes.rows.find(
          (l) => l.tenant_id === t.id && l.resource_type === resourceType,
        );
        const planLimit = limitsRes.rows.find(
          (l) =>
            t.plan_version_id !== null &&
            l.plan_version_id === t.plan_version_id &&
            l.resource_type === resourceType,
        );
        const chosen = tenantLimit ?? planLimit;
        const isUnlimited = chosen ? chosen.is_unlimited : true;
        const limitValue =
          chosen && !chosen.is_unlimited ? Number(chosen.limit_value ?? "0") : null;
        const source: UsageOverviewItem["source"] = tenantLimit
          ? isUnlimited
            ? "UNLIMITED"
            : "TENANT_OVERRIDE"
          : planLimit
            ? isUnlimited
              ? "UNLIMITED"
              : "PLAN_DEFAULT"
            : "UNLIMITED";

        const rec = usageRes.rows.find(
          (u) => u.tenant_id === t.id && u.resource_type === resourceType,
        );
        const currentUsage = liveCounts.has(resourceType)
          ? (liveCounts.get(resourceType) ?? 0)
          : rec
            ? Number(rec.quantity)
            : null;

        const evalRes = evaluateUsageHealthStatus({
          currentUsage,
          limitValue,
          isUnlimited,
          warningThresholdPercent: thresholdPct,
        });

        items.push({
          tenantId: t.id,
          tenantName: t.display_name,
          tenantCode: t.tenant_code,
          resourceType,
          unit: chosen?.unit ?? RESOURCE_UNITS[resourceType],
          currentUsage,
          limitValue,
          isUnlimited,
          remainingAllowance: evalRes.remainingAllowance,
          consumptionPercent: evalRes.consumptionPercent,
          lastCalculatedAt: rec ? new Date(rec.last_calculated_at).toISOString() : null,
          status: evalRes.status,
          source,
        });
      }
    }

    let filtered = items;
    if (params.statusFilter && params.statusFilter !== "all") {
      filtered = filtered.filter((i) => i.status === params.statusFilter);
    }
    if (params.unlimitedFilter === "unlimited") {
      filtered = filtered.filter((i) => i.isUnlimited);
    } else if (params.unlimitedFilter === "limited") {
      filtered = filtered.filter((i) => !i.isUnlimited);
    }
    return filtered;
  });
}

export async function getPlatformUsageSummary(params: { platformPool: Pool; actorUserId: string }) {
  const all = await listPlatformUsage(params);
  return {
    totalTrackedMetrics: all.length,
    approachingLimitCount: all.filter((i) => i.status === "APPROACHING_LIMIT").length,
    limitReachedCount: all.filter((i) => i.status === "LIMIT_REACHED").length,
    overLimitCount: all.filter((i) => i.status === "OVER_LIMIT").length,
    unlimitedCount: all.filter((i) => i.status === "UNLIMITED").length,
  };
}

export async function updateTenantUsageLimit(params: {
  platformPool: Pool;
  actorUserId: string;
  tenantId: string;
  resourceType: UsageResourceType;
  input: UpdateUsageLimitInput;
  requestId: string;
}): Promise<UsageOverviewItem> {
  if (
    !params.input.isUnlimited &&
    (params.input.limitValue === null || params.input.limitValue < 0)
  ) {
    throw new AppError({
      statusCode: 400,
      code: "VALIDATION_ERROR",
      message: "Finite usage limit must be a non-negative integer.",
    });
  }

  const effectiveLimitValue = params.input.isUnlimited ? null : params.input.limitValue;

  await withUserTransaction(params.platformPool, params.actorUserId, async ({ client }) => {
    const tenantRes = await client.query<{ id: string; display_name: string }>(
      `SELECT id, display_name FROM platform.tenants WHERE id = $1 LIMIT 1`,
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

    const prevRes = await client.query<{ limit_value: string | null; is_unlimited: boolean }>(
      `SELECT limit_value::text, is_unlimited
       FROM platform.usage_limits
       WHERE tenant_id = $1 AND resource_type = $2
       LIMIT 1`,
      [params.tenantId, params.resourceType],
    );
    const prev = prevRes.rows[0] ?? null;

    const unit = RESOURCE_UNITS[params.resourceType];
    const upRes = await client.query<{ id: string }>(
      `INSERT INTO platform.usage_limits (
        tenant_id, resource_type, unit, limit_value, is_unlimited, reason
      ) VALUES ($1, $2, $3, $4, $5, $6)
      ON CONFLICT (tenant_id, resource_type) WHERE tenant_id IS NOT NULL
      DO UPDATE SET
        limit_value = EXCLUDED.limit_value,
        is_unlimited = EXCLUDED.is_unlimited,
        reason = EXCLUDED.reason,
        updated_at = now()
      RETURNING id`,
      [
        params.tenantId,
        params.resourceType,
        unit,
        effectiveLimitValue,
        params.input.isUnlimited,
        params.input.reason,
      ],
    );

    await recordAuditEvent(client, {
      scope: "PLATFORM",
      tenantId: params.tenantId,
      actorUserId: params.actorUserId,
      actorType: "PLATFORM_ADMIN",
      eventType: "USAGE_LIMIT_MODIFIED",
      entityType: "usage_limit",
      entityId: upRes.rows[0]!.id,
      requestId: params.requestId,
      outcome: "success",
      safeMetadata: {
        resourceType: params.resourceType,
        previousLimit: prev
          ? prev.is_unlimited
            ? "UNLIMITED"
            : Number(prev.limit_value)
          : "PLAN_DEFAULT",
        newLimit: params.input.isUnlimited ? "UNLIMITED" : effectiveLimitValue,
        reason: params.input.reason,
        preservesExistingRecords: true,
      },
    });

    if (!params.input.isUnlimited && effectiveLimitValue !== null) {
      const aggMap = await loadPerTenantAggregateMap(client);
      const agg = aggMap.get(params.tenantId);
      const currentCount =
        params.resourceType === "MAX_COMPANIES"
          ? Number(agg?.company_count ?? "0")
          : params.resourceType === "MAX_PLANTS"
            ? Number(agg?.plant_count ?? "0")
            : params.resourceType === "MAX_WAREHOUSES"
              ? Number(agg?.warehouse_count ?? "0")
              : params.resourceType === "MAX_USERS"
                ? Number(agg?.active_membership_count ?? "0")
                : null;

      if (currentCount !== null && currentCount >= effectiveLimitValue) {
        await insertDeduplicatedPlatformNotification(client, {
          category: "USAGE_LIMIT_REACHED",
          severity: "warning",
          title: `Quota Threshold Reached: ${tenant.display_name}`,
          message: `${params.resourceType} usage (${currentCount}) is at or above limit (${effectiveLimitValue}). Existing records remain preserved.`,
          relatedTenantId: params.tenantId,
          relatedResource: `/organizations/${params.tenantId}`,
          deduplicationKey: `quota-reached-${params.tenantId}-${params.resourceType}-${effectiveLimitValue}`,
        });
      }
    }
  });

  const updatedList = await listPlatformUsage({
    platformPool: params.platformPool,
    actorUserId: params.actorUserId,
    tenantId: params.tenantId,
    resourceType: params.resourceType,
  });
  return updatedList[0]!;
}
