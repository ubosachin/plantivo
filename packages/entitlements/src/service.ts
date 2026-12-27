import { evaluateTenantAuthorization } from "@plantivo/authorization";
import {
  ALL_MODULE_CODES,
  type AuthenticatedPrincipal,
  type EntitlementDecision,
  type ModuleCode,
  type PlanCode,
  type PlatformPrincipal,
  type ResourceScope,
  type SubscriptionStatus,
  type TenantEntitlementsSummary,
  type TenantStatus,
  type TenantUsageSummary,
  type UsageLimitDecision,
  type UsageResourceType,
  type UsageUnit,
} from "@plantivo/contracts";
import { recordAuditEvent, withTenantTransaction } from "@plantivo/database";
import type { Pool, PoolClient } from "pg";

import {
  evaluateModuleDecision,
  evaluateUsageLimit,
  getSubscriptionAccessMode,
  type FeatureFlagSnapshot,
  type ModuleOverrideSnapshot,
  type SubscriptionSnapshot,
} from "./policy.js";

export class ModuleNotLicensedError extends Error {
  readonly code = "MODULE_NOT_LICENSED" as const;
  readonly decision: EntitlementDecision;
  constructor(decision: EntitlementDecision) {
    super(decision.reason);
    this.name = "ModuleNotLicensedError";
    this.decision = decision;
  }
}

export class UsageLimitExceededError extends Error {
  readonly code = "USAGE_LIMIT_EXCEEDED" as const;
  readonly decision: UsageLimitDecision;
  constructor(decision: UsageLimitDecision) {
    super(
      `Usage limit exceeded for ${decision.resourceType}: current=${decision.currentUsage}, delta=${decision.requestedDelta}, limit=${decision.limit}`,
    );
    this.name = "UsageLimitExceededError";
    this.decision = decision;
  }
}

export class AuthorizationDeniedError extends Error {
  readonly code = "UNAUTHORIZED" as const;
  constructor(message: string) {
    super(message);
    this.name = "AuthorizationDeniedError";
  }
}

const DEFAULT_UNITS: Record<UsageResourceType, UsageUnit> = {
  MAX_USERS: "COUNT",
  MAX_COMPANIES: "COUNT",
  MAX_PLANTS: "COUNT",
  MAX_WAREHOUSES: "COUNT",
  STORAGE_BYTES: "BYTES",
  MONTHLY_API_CALLS: "REQUESTS",
  MONTHLY_EXPORTS: "EXPORTS",
};

async function loadTenantAndSubscriptionInClient(
  client: PoolClient,
  tenantId: string,
): Promise<{
  tenantStatus: TenantStatus;
  subscription: SubscriptionSnapshot | null;
}> {
  const tenantRes = await client.query<{ status: TenantStatus }>(
    `SELECT status FROM platform.tenants WHERE id = $1 LIMIT 1`,
    [tenantId],
  );
  const tenantRow = tenantRes.rows[0];
  if (!tenantRow) {
    throw new Error(`Tenant '${tenantId}' not found within RLS context.`);
  }

  const subRes = await client.query<{
    id: string;
    tenant_id: string;
    plan_version_id: string;
    plan_code: string;
    version: number;
    subscription_status: SubscriptionStatus;
    current_period_start: Date;
    current_period_end: Date;
    trial_ends_at: Date | null;
    grace_period_ends_at: Date | null;
  }>(
    `SELECT
       s.id,
       s.tenant_id,
       s.plan_version_id,
       p.plan_code,
       pv.version,
       s.subscription_status,
       s.current_period_start,
       s.current_period_end,
       s.trial_ends_at,
       s.grace_period_ends_at
     FROM platform.subscriptions s
     INNER JOIN platform.plan_versions pv ON pv.id = s.plan_version_id
     INNER JOIN platform.plans p ON p.id = pv.plan_id
     WHERE s.tenant_id = $1
     ORDER BY
       CASE WHEN s.subscription_status IN ('ACTIVE', 'TRIALING', 'GRACE_PERIOD', 'PAST_DUE') THEN 0 ELSE 1 END ASC,
       s.created_at DESC
     LIMIT 1`,
    [tenantId],
  );

  const subRow = subRes.rows[0];
  const subscription: SubscriptionSnapshot | null = subRow
    ? {
        id: subRow.id,
        tenantId: subRow.tenant_id,
        planVersionId: subRow.plan_version_id,
        planCode: subRow.plan_code,
        planVersion: subRow.version,
        subscriptionStatus: subRow.subscription_status,
        currentPeriodStart: new Date(subRow.current_period_start),
        currentPeriodEnd: new Date(subRow.current_period_end),
        trialEndsAt: subRow.trial_ends_at ? new Date(subRow.trial_ends_at) : null,
        gracePeriodEndsAt: subRow.grace_period_ends_at
          ? new Date(subRow.grace_period_ends_at)
          : null,
      }
    : null;

  return {
    tenantStatus: tenantRow.status,
    subscription,
  };
}

export async function resolveTenantSubscription(
  pool: Pool,
  tenantId: string,
): Promise<{
  tenantStatus: TenantStatus;
  subscription: SubscriptionSnapshot | null;
  accessMode: ReturnType<typeof getSubscriptionAccessMode>;
}> {
  return withTenantTransaction(pool, { tenantId, scopeLevel: "TENANT" }, async ({ client }) => {
    const { tenantStatus, subscription } = await loadTenantAndSubscriptionInClient(
      client,
      tenantId,
    );
    return {
      tenantStatus,
      subscription,
      accessMode: getSubscriptionAccessMode(tenantStatus, subscription),
    };
  });
}

async function resolveEntitlementsInClient(
  client: PoolClient,
  tenantId: string,
): Promise<TenantEntitlementsSummary> {
  const { tenantStatus, subscription } = await loadTenantAndSubscriptionInClient(client, tenantId);
  const accessMode = getSubscriptionAccessMode(tenantStatus, subscription);

  const modRows = await client.query<{
    module_code: ModuleCode;
    is_core: boolean;
    is_active: boolean;
  }>(`SELECT module_code, is_core, is_active FROM platform.modules`);

  const planModules = new Set<ModuleCode>();
  if (subscription) {
    const pmRows = await client.query<{ module_code: ModuleCode }>(
      `SELECT m.module_code
       FROM platform.plan_modules pm
       INNER JOIN platform.modules m ON m.id = pm.module_id
       WHERE pm.plan_version_id = $1 AND pm.enabled = true`,
      [subscription.planVersionId],
    );
    for (const row of pmRows.rows) {
      planModules.add(row.module_code);
    }
  }

  const ovRows = await client.query<{
    module_code: ModuleCode;
    entitlement_type: "ENABLE" | "DISABLE";
    effective_from: Date;
    effective_until: Date | null;
    reason: string;
  }>(
    `SELECT m.module_code, te.entitlement_type, te.effective_from, te.effective_until, te.reason
     FROM platform.tenant_entitlements te
     INNER JOIN platform.modules m ON m.id = te.module_id
     WHERE te.tenant_id = $1`,
    [tenantId],
  );
  const overrides: ModuleOverrideSnapshot[] = ovRows.rows.map((r) => ({
    moduleCode: r.module_code,
    entitlementType: r.entitlement_type,
    effectiveFrom: new Date(r.effective_from),
    effectiveUntil: r.effective_until ? new Date(r.effective_until) : null,
    reason: r.reason,
  }));

  const ffRows = await client.query<{
    flag_key: string;
    tenant_id: string | null;
    enabled: boolean;
    effective_from: Date;
    effective_until: Date | null;
  }>(
    `SELECT flag_key, tenant_id, enabled, effective_from, effective_until
     FROM platform.feature_flags
     WHERE tenant_id IS NULL OR tenant_id = $1`,
    [tenantId],
  );
  const featureFlags: FeatureFlagSnapshot[] = ffRows.rows.map((r) => ({
    flagKey: r.flag_key,
    tenantId: r.tenant_id,
    enabled: r.enabled,
    effectiveFrom: new Date(r.effective_from),
    effectiveUntil: r.effective_until ? new Date(r.effective_until) : null,
  }));

  const modMetaMap = new Map(modRows.rows.map((r) => [r.module_code, r]));
  const decisions = {} as Record<ModuleCode, EntitlementDecision>;

  for (const moduleCode of ALL_MODULE_CODES) {
    const meta = modMetaMap.get(moduleCode);
    decisions[moduleCode] = evaluateModuleDecision({
      tenantId,
      tenantStatus,
      moduleCode,
      isCoreModule: meta?.is_core ?? moduleCode === "CORE",
      isModuleActive: meta?.is_active ?? false,
      subscription,
      planModules,
      overrides,
      featureFlags,
    });
  }

  return {
    tenantId,
    planCode: (subscription?.planCode as PlanCode | undefined) ?? null,
    planVersion: subscription?.planVersion ?? null,
    subscriptionStatus: subscription?.subscriptionStatus ?? null,
    accessMode,
    modules: decisions,
  };
}

export async function resolveTenantEntitlements(
  pool: Pool,
  tenantId: string,
): Promise<TenantEntitlementsSummary> {
  return withTenantTransaction(pool, { tenantId, scopeLevel: "TENANT" }, async ({ client }) =>
    resolveEntitlementsInClient(client, tenantId),
  );
}

export async function isModuleEnabled(
  pool: Pool,
  tenantId: string,
  moduleCode: ModuleCode,
): Promise<EntitlementDecision> {
  const summary = await resolveTenantEntitlements(pool, tenantId);
  return summary.modules[moduleCode];
}

export async function requireModule(
  pool: Pool,
  params: {
    tenantId: string;
    moduleCode: ModuleCode;
    principal: AuthenticatedPrincipal | PlatformPrincipal | null;
    requiredPermission: string;
    targetScope: ResourceScope;
    requestId?: string;
  },
): Promise<EntitlementDecision> {
  return withTenantTransaction(
    pool,
    {
      tenantId: params.tenantId,
      companyId: params.targetScope.companyId ?? null,
      plantId: params.targetScope.plantId ?? null,
      userId: params.principal?.userId ?? null,
      scopeLevel: params.targetScope.scopeType === "TENANT" ? "TENANT" : "COMPANY",
    },
    async ({ client }) => {
      const summary = await resolveEntitlementsInClient(client, params.tenantId);
      const entitlement = summary.modules[params.moduleCode];

      if (!entitlement.allowed) {
        await recordAuditEvent(client, {
          scope: "TENANT",
          tenantId: params.tenantId,
          companyId: params.targetScope.companyId ?? null,
          actorUserId: params.principal?.userId ?? null,
          actorType: "SYSTEM",
          eventType: "MODULE_ACCESS_DENIED",
          entityType: "module",
          entityId: params.moduleCode,
          requestId: params.requestId ?? `entitlement-${Date.now()}`,
          outcome: "denied",
          safeMetadata: {
            source: entitlement.source,
            reason: entitlement.reason,
          },
        });
        throw new ModuleNotLicensedError(entitlement);
      }

      const authDecision = evaluateTenantAuthorization(
        params.principal,
        params.requiredPermission,
        params.targetScope,
      );
      if (!authDecision.allowed) {
        await recordAuditEvent(client, {
          scope: "TENANT",
          tenantId: params.tenantId,
          companyId: params.targetScope.companyId ?? null,
          actorUserId: params.principal?.userId ?? null,
          actorType: "TENANT_USER",
          eventType: "TENANT_ACCESS_DENIED",
          entityType: "permission",
          entityId: params.requiredPermission,
          requestId: params.requestId ?? `auth-${Date.now()}`,
          outcome: "denied",
          safeMetadata: {
            scopeType: params.targetScope.scopeType,
            reason: authDecision.reason,
          },
        });
        throw new AuthorizationDeniedError(authDecision.reason);
      }

      return entitlement;
    },
  );
}

async function getUsageLimitInClient(
  client: PoolClient,
  tenantId: string,
  resourceType: UsageResourceType,
  planVersionId: string | null,
): Promise<{
  unit: UsageUnit;
  limitValue: number | null;
  isUnlimited: boolean;
  source: "TENANT_OVERRIDE" | "PLAN_DEFAULT" | "UNLIMITED";
}> {
  const overrideRes = await client.query<{
    unit: UsageUnit;
    limit_value: string | null;
    is_unlimited: boolean;
  }>(
    `SELECT unit, limit_value::text, is_unlimited
     FROM platform.usage_limits
     WHERE tenant_id = $1 AND resource_type = $2
     LIMIT 1`,
    [tenantId, resourceType],
  );

  if (overrideRes.rows[0]) {
    const row = overrideRes.rows[0];
    return {
      unit: row.unit,
      limitValue: row.limit_value !== null ? Number(row.limit_value) : null,
      isUnlimited: row.is_unlimited,
      source: row.is_unlimited ? "UNLIMITED" : "TENANT_OVERRIDE",
    };
  }

  if (planVersionId) {
    const planRes = await client.query<{
      unit: UsageUnit;
      limit_value: string | null;
      is_unlimited: boolean;
    }>(
      `SELECT unit, limit_value::text, is_unlimited
       FROM platform.usage_limits
       WHERE plan_version_id = $1 AND resource_type = $2
       LIMIT 1`,
      [planVersionId, resourceType],
    );
    if (planRes.rows[0]) {
      const row = planRes.rows[0];
      return {
        unit: row.unit,
        limitValue: row.limit_value !== null ? Number(row.limit_value) : null,
        isUnlimited: row.is_unlimited,
        source: row.is_unlimited ? "UNLIMITED" : "PLAN_DEFAULT",
      };
    }
  }

  return {
    unit: DEFAULT_UNITS[resourceType],
    limitValue: 0,
    isUnlimited: false,
    source: "PLAN_DEFAULT",
  };
}

export async function getUsageLimit(pool: Pool, tenantId: string, resourceType: UsageResourceType) {
  return withTenantTransaction(pool, { tenantId, scopeLevel: "TENANT" }, async ({ client }) => {
    const { subscription } = await loadTenantAndSubscriptionInClient(client, tenantId);
    return getUsageLimitInClient(
      client,
      tenantId,
      resourceType,
      subscription?.planVersionId ?? null,
    );
  });
}

export async function checkUsageLimit(
  pool: Pool,
  tenantId: string,
  resourceType: UsageResourceType,
  requestedDelta: number = 1,
  measurementPeriod: string = "ALL_TIME",
): Promise<UsageLimitDecision> {
  return withTenantTransaction(pool, { tenantId, scopeLevel: "TENANT" }, async ({ client }) => {
    const { subscription } = await loadTenantAndSubscriptionInClient(client, tenantId);
    const limit = await getUsageLimitInClient(
      client,
      tenantId,
      resourceType,
      subscription?.planVersionId ?? null,
    );

    const usageRes = await client.query<{ quantity: string }>(
      `SELECT quantity::text
       FROM platform.usage_records
       WHERE tenant_id = $1 AND resource_type = $2 AND measurement_period = $3
       LIMIT 1`,
      [tenantId, resourceType, measurementPeriod],
    );
    const currentUsage = Number(usageRes.rows[0]?.quantity ?? "0");

    return evaluateUsageLimit({
      resourceType,
      unit: limit.unit,
      limitValue: limit.limitValue,
      isUnlimited: limit.isUnlimited,
      source: limit.source,
      currentUsage,
      requestedDelta,
    });
  });
}

/**
 * Atomically checks and increments a tenant's usage record under an advisory
 * transaction lock so concurrent requests cannot exceed the configured quota.
 */
export async function consumeUsageQuotaAtomic(
  pool: Pool,
  params: {
    tenantId: string;
    resourceType: UsageResourceType;
    requestedDelta: number;
    measurementPeriod?: string;
    idempotencyReference?: string;
  },
): Promise<UsageLimitDecision> {
  const measurementPeriod = params.measurementPeriod ?? "ALL_TIME";
  return withTenantTransaction(
    pool,
    { tenantId: params.tenantId, scopeLevel: "TENANT" },
    async ({ client }) => {
      await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
        `${params.tenantId}:${params.resourceType}:${measurementPeriod}`,
      ]);

      if (params.idempotencyReference) {
        const existing = await client.query<{ quantity: string }>(
          `SELECT quantity::text FROM platform.usage_records WHERE tenant_id = $1 AND idempotency_reference = $2 LIMIT 1`,
          [params.tenantId, params.idempotencyReference],
        );
        if (existing.rows[0]) {
          const { subscription } = await loadTenantAndSubscriptionInClient(client, params.tenantId);
          const limit = await getUsageLimitInClient(
            client,
            params.tenantId,
            params.resourceType,
            subscription?.planVersionId ?? null,
          );
          const current = Number(existing.rows[0].quantity);
          return evaluateUsageLimit({
            resourceType: params.resourceType,
            unit: limit.unit,
            limitValue: limit.limitValue,
            isUnlimited: limit.isUnlimited,
            source: limit.source,
            currentUsage: current,
            requestedDelta: 0,
          });
        }
      }

      const { subscription } = await loadTenantAndSubscriptionInClient(client, params.tenantId);
      const limit = await getUsageLimitInClient(
        client,
        params.tenantId,
        params.resourceType,
        subscription?.planVersionId ?? null,
      );

      const usageRes = await client.query<{ quantity: string }>(
        `SELECT quantity::text
         FROM platform.usage_records
         WHERE tenant_id = $1 AND resource_type = $2 AND measurement_period = $3
         FOR UPDATE`,
        [params.tenantId, params.resourceType, measurementPeriod],
      );
      const currentUsage = Number(usageRes.rows[0]?.quantity ?? "0");

      const decision = evaluateUsageLimit({
        resourceType: params.resourceType,
        unit: limit.unit,
        limitValue: limit.limitValue,
        isUnlimited: limit.isUnlimited,
        source: limit.source,
        currentUsage,
        requestedDelta: params.requestedDelta,
      });

      if (!decision.allowed) {
        throw new UsageLimitExceededError(decision);
      }

      await client.query(
        `INSERT INTO platform.usage_records (
           tenant_id, resource_type, measurement_period, quantity, idempotency_reference, last_calculated_at
         )
         VALUES ($1, $2, $3, $4, $5, now())
         ON CONFLICT (tenant_id, resource_type, measurement_period)
         DO UPDATE SET
           quantity = platform.usage_records.quantity + $6,
           idempotency_reference = COALESCE($5, platform.usage_records.idempotency_reference),
           last_calculated_at = now(),
           updated_at = now()`,
        [
          params.tenantId,
          params.resourceType,
          measurementPeriod,
          decision.projectedUsage,
          params.idempotencyReference ?? null,
          params.requestedDelta,
        ],
      );

      return decision;
    },
  );
}

export async function getTenantUsageSummary(
  pool: Pool,
  tenantId: string,
  measurementPeriod: string = "ALL_TIME",
): Promise<TenantUsageSummary> {
  const resources: UsageResourceType[] = [
    "MAX_USERS",
    "MAX_COMPANIES",
    "MAX_PLANTS",
    "MAX_WAREHOUSES",
    "STORAGE_BYTES",
    "MONTHLY_API_CALLS",
    "MONTHLY_EXPORTS",
  ];

  return withTenantTransaction(pool, { tenantId, scopeLevel: "TENANT" }, async ({ client }) => {
    const { subscription } = await loadTenantAndSubscriptionInClient(client, tenantId);
    const usageRows = await client.query<{ resource_type: UsageResourceType; quantity: string }>(
      `SELECT resource_type, quantity::text
       FROM platform.usage_records
       WHERE tenant_id = $1 AND measurement_period = $2`,
      [tenantId, measurementPeriod],
    );
    const usageMap = new Map(usageRows.rows.map((r) => [r.resource_type, Number(r.quantity)]));

    const limits: UsageLimitDecision[] = [];
    for (const resourceType of resources) {
      const limit = await getUsageLimitInClient(
        client,
        tenantId,
        resourceType,
        subscription?.planVersionId ?? null,
      );
      limits.push(
        evaluateUsageLimit({
          resourceType,
          unit: limit.unit,
          limitValue: limit.limitValue,
          isUnlimited: limit.isUnlimited,
          source: limit.source,
          currentUsage: usageMap.get(resourceType) ?? 0,
          requestedDelta: 0,
        }),
      );
    }

    return {
      tenantId,
      measurementPeriod,
      limits,
    };
  });
}
