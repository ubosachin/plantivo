export const ALL_MODULE_CODES = [
  "CORE",
  "CRM",
  "ESTIMATION",
  "QUOTATIONS",
  "SALES",
  "PROJECTS",
  "ENGINEERING",
  "BOM",
  "BOQ",
  "MRP",
  "PROCUREMENT",
  "INVENTORY",
  "PRODUCTION",
  "QUALITY",
  "MAINTENANCE",
  "DISPATCH",
  "ERECTION",
  "CONTRACTORS",
  "FINANCE",
  "HRMS",
  "PAYROLL",
  "DOCUMENTS",
  "REPORTS",
  "CUSTOMER_PORTAL",
  "VENDOR_PORTAL",
  "AUTOMATION",
  "AI_ASSISTANT",
] as const;

export type ModuleCode = (typeof ALL_MODULE_CODES)[number];

export type PlanCode = "STARTER" | "PROFESSIONAL" | "ENTERPRISE" | "CUSTOM";

export type SubscriptionStatus =
  "TRIALING" | "ACTIVE" | "PAST_DUE" | "GRACE_PERIOD" | "SUSPENDED" | "CANCELLED" | "EXPIRED";

export type BillingCycle = "MONTHLY" | "ANNUAL" | "CUSTOM";

export type EntitlementType = "ENABLE" | "DISABLE";

export type SubscriptionAccessMode =
  "FULL" | "TRIAL" | "GRACE_READ_ONLY" | "EXPIRED_RESTRICTED" | "BLOCKED";

export interface EntitlementDecision {
  tenantId: string;
  moduleCode: ModuleCode;
  allowed: boolean;
  accessMode: SubscriptionAccessMode;
  source:
    | "CORE_MODULE"
    | "PLAN_MODULE"
    | "TENANT_OVERRIDE_ENABLE"
    | "TENANT_OVERRIDE_DISABLE"
    | "SUBSCRIPTION_BLOCKED"
    | "TENANT_INACTIVE"
    | "MODULE_NOT_IN_PLAN"
    | "FEATURE_FLAG_DISABLED";
  reason: string;
}

export type UsageResourceType =
  | "MAX_USERS"
  | "MAX_COMPANIES"
  | "MAX_PLANTS"
  | "MAX_WAREHOUSES"
  | "STORAGE_BYTES"
  | "MONTHLY_API_CALLS"
  | "MONTHLY_EXPORTS";

export type UsageUnit = "COUNT" | "BYTES" | "REQUESTS" | "EXPORTS";

export interface UsageLimitDecision {
  resourceType: UsageResourceType;
  unit: UsageUnit;
  limit: number | null;
  isUnlimited: boolean;
  currentUsage: number;
  requestedDelta: number;
  projectedUsage: number;
  allowed: boolean;
  exceededBy: number;
  source: "TENANT_OVERRIDE" | "PLAN_DEFAULT" | "UNLIMITED";
}

export interface TenantEntitlementsSummary {
  tenantId: string;
  planCode: PlanCode | null;
  planVersion: number | null;
  subscriptionStatus: SubscriptionStatus | null;
  accessMode: SubscriptionAccessMode;
  modules: Record<ModuleCode, EntitlementDecision>;
}

export interface TenantUsageSummary {
  tenantId: string;
  measurementPeriod: string;
  limits: UsageLimitDecision[];
}
