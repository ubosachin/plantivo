import { ALL_MODULE_CODES, RESERVED_SUBDOMAINS } from "@plantivo/contracts";
import { z } from "zod";

import { authEmailSchema } from "./auth.js";
import { normalizedHostnameSchema, safeDisplayTextSchema, tenantSlugSchema } from "./common.js";

const DATE_PRESETS = ["today", "7d", "30d", "90d", "fy", "custom"] as const;
const USAGE_RESOURCES = [
  "MAX_USERS",
  "MAX_COMPANIES",
  "MAX_PLANTS",
  "MAX_WAREHOUSES",
  "STORAGE_BYTES",
  "MONTHLY_API_CALLS",
  "MONTHLY_EXPORTS",
] as const;

export const dashboardRangeQuerySchema = z.object({
  preset: z.enum(DATE_PRESETS).default("30d"),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
});

export const tenantListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(120).optional(),
  status: z.enum(["PROVISIONING", "TRIAL", "ACTIVE", "SUSPENDED", "ARCHIVED"]).optional(),
  subscriptionStatus: z
    .enum(["TRIALING", "ACTIVE", "PAST_DUE", "GRACE_PERIOD", "SUSPENDED", "CANCELLED", "EXPIRED"])
    .optional(),
  planCode: z.enum(["STARTER", "PROFESSIONAL", "ENTERPRISE", "CUSTOM"]).optional(),
  industry: z.string().trim().max(80).optional(),
  domainStatus: z.enum(["PENDING", "VERIFIED", "FAILED", "REVOKED"]).optional(),
  usageThreshold: z.enum(["all", "approaching", "reached", "over"]).default("all"),
  createdFrom: z.string().datetime().optional(),
  createdTo: z.string().datetime().optional(),
  expiryBefore: z.string().datetime().optional(),
  sortBy: z
    .enum(["created_at", "display_name", "tenant_code", "status", "period_end"])
    .default("created_at"),
  sortDir: z.enum(["asc", "desc"]).default("desc"),
});

export const updateTenantMetadataSchema = z.object({
  displayName: safeDisplayTextSchema,
  legalName: z.string().trim().max(180).nullable().optional(),
  industry: z.string().trim().min(2).max(80),
  country: z.string().trim().max(80).nullable().optional(),
  defaultTimezone: z.string().trim().min(2).max(64),
  defaultCurrency: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{3}$/),
  defaultLanguage: z.string().trim().min(2).max(16),
  primaryContactEmail: authEmailSchema.nullable().optional(),
  primaryContactPhone: z.string().trim().max(32).nullable().optional(),
  expectedVersion: z.number().int().min(1),
});

export const provisionTenantSchema = z.object({
  idempotencyKey: z
    .string()
    .trim()
    .min(8)
    .max(128)
    .regex(/^[A-Za-z0-9._:-]+$/),
  displayName: safeDisplayTextSchema,
  legalName: z.string().trim().max(180).optional(),
  tenantCode: z
    .string()
    .trim()
    .toUpperCase()
    .min(3)
    .max(32)
    .regex(
      /^[A-Z0-9][A-Z0-9-]{1,30}[A-Z0-9]$/,
      "Tenant code must be uppercase alphanumeric/hyphens.",
    ),
  slug: tenantSlugSchema,
  industry: z.string().trim().min(2).max(80),
  country: z.string().trim().max(80).optional(),
  defaultTimezone: z.string().trim().min(2).max(64).default("Asia/Kolkata"),
  defaultCurrency: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{3}$/)
    .default("INR"),
  defaultLanguage: z.string().trim().min(2).max(16).default("en"),
  primaryContactEmail: authEmailSchema,
  primaryContactPhone: z.string().trim().max(32).optional(),
  subdomainSlug: tenantSlugSchema,
  initialCompanyName: safeDisplayTextSchema,
  initialCompanyCode: z
    .string()
    .trim()
    .toUpperCase()
    .min(2)
    .max(32)
    .regex(
      /^[A-Z0-9][A-Z0-9-]{0,30}[A-Z0-9]$/,
      "Company code must be uppercase alphanumeric/hyphens.",
    ),
  organizationStatus: z.enum(["TRIAL", "ACTIVE"]),
  planVersionId: z.string().uuid(),
  subscriptionStatus: z.enum(["TRIALING", "ACTIVE"]),
  billingCycle: z.enum(["MONTHLY", "ANNUAL", "CUSTOM"]).default("ANNUAL"),
  startsAt: z.string().datetime().optional(),
  trialEndsAt: z.string().datetime().optional(),
  periodEnd: z.string().datetime(),
  initialAdminName: safeDisplayTextSchema,
  initialAdminEmail: authEmailSchema,
  initialAdminEmployeeCode: z
    .string()
    .trim()
    .toUpperCase()
    .min(2)
    .max(40)
    .regex(/^[A-Z0-9][A-Z0-9_-]*$/, "Invalid employee identifier."),
  initialAdminRole: z.enum(["OWNER", "ADMIN"]).default("OWNER"),
  sendInvitation: z.boolean().default(true),
});

export const tenantSuspendSchema = z.object({
  confirmOrganizationName: z.string().trim().min(1).max(160),
  reason: z.string().trim().min(8).max(400),
  referenceCode: z.string().trim().max(64).optional(),
  expectedVersion: z.number().int().min(1),
});

export const tenantReactivateSchema = z.object({
  reason: z.string().trim().min(5).max(400),
  targetStatus: z.enum(["ACTIVE", "TRIAL"]).default("ACTIVE"),
  expectedVersion: z.number().int().min(1),
});

export const tenantArchiveSchema = z.object({
  confirmOrganizationName: z.string().trim().min(1).max(160),
  reason: z.string().trim().min(8).max(400),
  expectedVersion: z.number().int().min(1),
});

export const inviteTenantAdminSchema = z.object({
  fullName: safeDisplayTextSchema,
  email: authEmailSchema,
  companyId: z.string().uuid(),
  employeeCode: z
    .string()
    .trim()
    .toUpperCase()
    .min(2)
    .max(40)
    .regex(/^[A-Z0-9][A-Z0-9_-]*$/),
  role: z.enum(["OWNER", "ADMIN"]).default("ADMIN"),
});

export const membershipReasonSchema = z.object({
  reason: z.string().trim().min(5).max(300),
});

export const membershipStatusUpdateSchema = z.object({
  status: z.enum(["active", "suspended"]),
  reason: z.string().trim().min(5).max(300),
});

export const assignSubscriptionSchema = z.object({
  planVersionId: z.string().uuid(),
  subscriptionStatus: z.enum(["TRIALING", "ACTIVE", "PAST_DUE", "GRACE_PERIOD"]).default("ACTIVE"),
  billingCycle: z.enum(["MONTHLY", "ANNUAL", "CUSTOM"]).default("ANNUAL"),
  startsAt: z.string().datetime().optional(),
  trialEndsAt: z.string().datetime().nullable().optional(),
  periodEnd: z.string().datetime(),
  reason: z.string().trim().min(5).max(300),
});

export const upsertEntitlementSchema = z.object({
  moduleId: z.string().uuid(),
  entitlementType: z.enum(["ENABLE", "DISABLE"]),
  effectiveFrom: z.string().datetime().optional(),
  effectiveUntil: z.string().datetime().nullable().optional(),
  reason: z.string().trim().min(5).max(300),
  enableMissingDependencies: z.boolean().default(false),
});

export const patchEntitlementSchema = z.object({
  entitlementType: z.enum(["ENABLE", "DISABLE"]).optional(),
  effectiveUntil: z.string().datetime().nullable().optional(),
  reason: z.string().trim().min(5).max(300),
});

export const updateUsageLimitSchema = z.object({
  isUnlimited: z.boolean(),
  limitValue: z.number().int().min(0).nullable(),
  reason: z.string().trim().min(5).max(300),
});

export const registerDomainSchema = z.object({
  domainType: z.enum(["SUBDOMAIN", "CUSTOM_DOMAIN"]),
  subdomainSlug: tenantSlugSchema.optional(),
  hostname: normalizedHostnameSchema.optional(),
  isPrimary: z.boolean().default(false),
});

export const invitePlatformStaffSchema = z.object({
  fullName: safeDisplayTextSchema,
  email: authEmailSchema,
  platformRole: z.enum([
    "PLATFORM_OWNER",
    "PLATFORM_ADMIN",
    "PLATFORM_SUPPORT",
    "PLATFORM_BILLING",
    "PLATFORM_AUDITOR",
  ]),
});

export const updatePlatformRoleSchema = z.object({
  platformRole: z.enum([
    "PLATFORM_OWNER",
    "PLATFORM_ADMIN",
    "PLATFORM_SUPPORT",
    "PLATFORM_BILLING",
    "PLATFORM_AUDITOR",
  ]),
  reason: z.string().trim().min(5).max(300),
});

export const updatePlatformSettingsSchema = z.object({
  general: z
    .object({
      productDisplayName: safeDisplayTextSchema,
      supportEmail: authEmailSchema,
      supportPhone: z.string().trim().max(32),
      defaultTimezone: z.string().trim().min(2).max(64),
      defaultLanguage: z.string().trim().min(2).max(16),
      defaultCurrency: z
        .string()
        .trim()
        .toUpperCase()
        .regex(/^[A-Z]{3}$/),
      dateDisplayFormat: z.enum(["YYYY-MM-DD", "DD/MM/YYYY", "MM/DD/YYYY", "MEDIUM_TEXT"]),
    })
    .optional(),
  organizationDefaults: z
    .object({
      defaultTrialPlanCode: z.enum(["STARTER", "PROFESSIONAL", "ENTERPRISE", "CUSTOM"]),
      defaultTrialDays: z.number().int().min(1).max(90),
      usageWarningThresholdPercent: z.number().int().min(50).max(99),
      defaultLanguage: z.string().trim().min(2).max(16),
      defaultTimezone: z.string().trim().min(2).max(64),
    })
    .optional(),
  notifications: z
    .object({
      trialReminderDaysBefore: z.number().int().min(1).max(30),
      subscriptionExpiryReminderDaysBefore: z.number().int().min(1).max(60),
      usageWarningThresholdPercent: z.number().int().min(50).max(99),
      notifyOnJobFailures: z.boolean(),
      notifyOnSecurityEvents: z.boolean(),
    })
    .optional(),
  reason: z.string().trim().min(5).max(300),
});

export const exportReportSchema = z.object({
  format: z.enum(["csv", "xlsx"]),
  tenantId: z.string().uuid().optional(),
  status: z.string().trim().max(40).optional(),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
});

export const retryJobSchema = z.object({
  queueName: z.enum(["tenant-verification", "platform-notifications"]),
  reason: z.string().trim().min(5).max(300),
});

export function validatePlatformSubdomainSlug(slug: string): boolean {
  return !(RESERVED_SUBDOMAINS as readonly string[]).includes(slug.trim().toLowerCase());
}

export { ALL_MODULE_CODES, USAGE_RESOURCES };
