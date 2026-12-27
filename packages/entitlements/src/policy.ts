import type {
  EntitlementDecision,
  EntitlementType,
  ModuleCode,
  SubscriptionAccessMode,
  SubscriptionStatus,
  TenantStatus,
  UsageLimitDecision,
  UsageResourceType,
  UsageUnit,
} from "@plantivo/contracts";

export interface SubscriptionSnapshot {
  id: string;
  tenantId: string;
  planVersionId: string;
  planCode: string;
  planVersion: number;
  subscriptionStatus: SubscriptionStatus;
  currentPeriodStart: Date;
  currentPeriodEnd: Date;
  trialEndsAt: Date | null;
  gracePeriodEndsAt: Date | null;
}

export interface ModuleOverrideSnapshot {
  moduleCode: ModuleCode;
  entitlementType: EntitlementType;
  effectiveFrom: Date;
  effectiveUntil: Date | null;
  reason: string;
}

export interface FeatureFlagSnapshot {
  flagKey: string;
  tenantId: string | null;
  enabled: boolean;
  effectiveFrom: Date;
  effectiveUntil: Date | null;
}

export function getSubscriptionAccessMode(
  tenantStatus: TenantStatus,
  subscription: Pick<
    SubscriptionSnapshot,
    "subscriptionStatus" | "currentPeriodEnd" | "trialEndsAt" | "gracePeriodEndsAt"
  > | null,
  now: Date = new Date(),
): SubscriptionAccessMode {
  if (tenantStatus === "SUSPENDED" || tenantStatus === "ARCHIVED") {
    return "BLOCKED";
  }

  if (!subscription) {
    return "BLOCKED";
  }

  const status = subscription.subscriptionStatus;
  if (status === "SUSPENDED" || status === "CANCELLED") {
    return "BLOCKED";
  }

  if (status === "EXPIRED") {
    return "EXPIRED_RESTRICTED";
  }

  if (status === "GRACE_PERIOD" || status === "PAST_DUE") {
    if (subscription.gracePeriodEndsAt && now > subscription.gracePeriodEndsAt) {
      return "EXPIRED_RESTRICTED";
    }
    return "GRACE_READ_ONLY";
  }

  if (status === "TRIALING" || tenantStatus === "TRIAL") {
    if (subscription.trialEndsAt && now > subscription.trialEndsAt) {
      return "EXPIRED_RESTRICTED";
    }
    return "TRIAL";
  }

  if (status === "ACTIVE") {
    if (now > subscription.currentPeriodEnd) {
      if (subscription.gracePeriodEndsAt && now <= subscription.gracePeriodEndsAt) {
        return "GRACE_READ_ONLY";
      }
      return "EXPIRED_RESTRICTED";
    }
    return "FULL";
  }

  return "BLOCKED";
}

function isEffectiveAt(from: Date, until: Date | null, now: Date): boolean {
  return from <= now && (until === null || until > now);
}

export function evaluateModuleDecision(params: {
  tenantId: string;
  tenantStatus: TenantStatus;
  moduleCode: ModuleCode;
  isCoreModule: boolean;
  isModuleActive: boolean;
  subscription: SubscriptionSnapshot | null;
  planModules: Set<ModuleCode>;
  overrides: ModuleOverrideSnapshot[];
  featureFlags: FeatureFlagSnapshot[];
  now?: Date;
}): EntitlementDecision {
  const now = params.now ?? new Date();
  const accessMode = getSubscriptionAccessMode(params.tenantStatus, params.subscription, now);

  if (params.tenantStatus === "SUSPENDED" || params.tenantStatus === "ARCHIVED") {
    return {
      tenantId: params.tenantId,
      moduleCode: params.moduleCode,
      allowed: false,
      accessMode,
      source: "TENANT_INACTIVE",
      reason: `Tenant status '${params.tenantStatus}' blocks business module operations.`,
    };
  }

  if (!params.isModuleActive) {
    return {
      tenantId: params.tenantId,
      moduleCode: params.moduleCode,
      allowed: false,
      accessMode,
      source: "MODULE_NOT_IN_PLAN",
      reason: `Module '${params.moduleCode}' is inactive in the platform registry.`,
    };
  }

  if (accessMode === "BLOCKED") {
    return {
      tenantId: params.tenantId,
      moduleCode: params.moduleCode,
      allowed: false,
      accessMode,
      source: "SUBSCRIPTION_BLOCKED",
      reason: "Tenant lacks an eligible active subscription.",
    };
  }

  if (accessMode === "EXPIRED_RESTRICTED" && !params.isCoreModule) {
    return {
      tenantId: params.tenantId,
      moduleCode: params.moduleCode,
      allowed: false,
      accessMode,
      source: "SUBSCRIPTION_BLOCKED",
      reason: "Subscription has expired; only core read access is permitted.",
    };
  }

  // Feature flags may restrict availability, but NEVER bypass licensing or grant access alone.
  const moduleFlagKey = `module.${params.moduleCode.toLowerCase()}`;
  const activeTenantFlag = params.featureFlags.find(
    (f) =>
      f.flagKey === moduleFlagKey &&
      f.tenantId === params.tenantId &&
      isEffectiveAt(f.effectiveFrom, f.effectiveUntil, now),
  );
  const activeGlobalFlag = params.featureFlags.find(
    (f) =>
      f.flagKey === moduleFlagKey &&
      f.tenantId === null &&
      isEffectiveAt(f.effectiveFrom, f.effectiveUntil, now),
  );

  if (
    activeTenantFlag?.enabled === false ||
    (activeTenantFlag === undefined && activeGlobalFlag?.enabled === false)
  ) {
    return {
      tenantId: params.tenantId,
      moduleCode: params.moduleCode,
      allowed: false,
      accessMode,
      source: "FEATURE_FLAG_DISABLED",
      reason: `Module '${params.moduleCode}' is disabled by feature flag '${moduleFlagKey}'.`,
    };
  }

  // Explicit tenant entitlement overrides take precedence deterministically (DISABLE overrides plan grant).
  const activeOverride = params.overrides.find(
    (ov) =>
      ov.moduleCode === params.moduleCode &&
      isEffectiveAt(ov.effectiveFrom, ov.effectiveUntil, now),
  );

  if (activeOverride) {
    if (activeOverride.entitlementType === "DISABLE") {
      return {
        tenantId: params.tenantId,
        moduleCode: params.moduleCode,
        allowed: false,
        accessMode,
        source: "TENANT_OVERRIDE_DISABLE",
        reason: activeOverride.reason,
      };
    }

    return {
      tenantId: params.tenantId,
      moduleCode: params.moduleCode,
      allowed: true,
      accessMode,
      source: "TENANT_OVERRIDE_ENABLE",
      reason: activeOverride.reason,
    };
  }

  if (params.isCoreModule) {
    return {
      tenantId: params.tenantId,
      moduleCode: params.moduleCode,
      allowed: true,
      accessMode,
      source: "CORE_MODULE",
      reason: "Core platform module is enabled for eligible tenants.",
    };
  }

  if (params.planModules.has(params.moduleCode)) {
    return {
      tenantId: params.tenantId,
      moduleCode: params.moduleCode,
      allowed: true,
      accessMode,
      source: "PLAN_MODULE",
      reason: `Module '${params.moduleCode}' is included in subscription plan '${params.subscription?.planCode ?? "UNKNOWN"}'.`,
    };
  }

  return {
    tenantId: params.tenantId,
    moduleCode: params.moduleCode,
    allowed: false,
    accessMode,
    source: "MODULE_NOT_IN_PLAN",
    reason: `Module '${params.moduleCode}' is not licensed in the tenant's subscription.`,
  };
}

export function evaluateUsageLimit(params: {
  resourceType: UsageResourceType;
  unit: UsageUnit;
  limitValue: number | null;
  isUnlimited: boolean;
  source: "TENANT_OVERRIDE" | "PLAN_DEFAULT" | "UNLIMITED";
  currentUsage: number;
  requestedDelta: number;
}): UsageLimitDecision {
  const projectedUsage = params.currentUsage + params.requestedDelta;

  if (params.isUnlimited || params.limitValue === null) {
    return {
      resourceType: params.resourceType,
      unit: params.unit,
      limit: null,
      isUnlimited: true,
      currentUsage: params.currentUsage,
      requestedDelta: params.requestedDelta,
      projectedUsage,
      allowed: true,
      exceededBy: 0,
      source: "UNLIMITED",
    };
  }

  const exceededBy = Math.max(0, projectedUsage - params.limitValue);
  return {
    resourceType: params.resourceType,
    unit: params.unit,
    limit: params.limitValue,
    isUnlimited: false,
    currentUsage: params.currentUsage,
    requestedDelta: params.requestedDelta,
    projectedUsage,
    allowed: projectedUsage <= params.limitValue,
    exceededBy,
    source: params.source,
  };
}
