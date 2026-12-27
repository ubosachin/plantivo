import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { users } from "./identity.js";
import { platformSchema } from "./schemas.js";

export const tenants = platformSchema.table(
  "tenants",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantCode: text("tenant_code").notNull(),
    slug: text("slug").notNull(),
    displayName: text("display_name").notNull(),
    legalName: text("legal_name"),
    industry: text("industry").notNull(),
    status: text("status").notNull().default("PROVISIONING"),
    defaultTimezone: text("default_timezone").notNull().default("Asia/Kolkata"),
    defaultCurrency: text("default_currency").notNull().default("INR"),
    defaultLanguage: text("default_language").notNull().default("en"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    suspendedAt: timestamp("suspended_at", { withTimezone: true }),
    suspensionReason: text("suspension_reason"),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("uq_platform_tenants_code").on(t.tenantCode),
    uniqueIndex("uq_platform_tenants_slug").on(t.slug),
    check(
      "chk_platform_tenants_status",
      sql`${t.status} IN ('PROVISIONING', 'TRIAL', 'ACTIVE', 'SUSPENDED', 'ARCHIVED')`,
    ),
  ],
);

export const tenantDomains = platformSchema.table(
  "tenant_domains",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "restrict" }),
    hostname: text("hostname").notNull(),
    domainType: text("domain_type").notNull(),
    verificationStatus: text("verification_status").notNull().default("PENDING"),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    isPrimary: boolean("is_primary").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("uq_platform_tenant_domains_hostname").on(t.hostname),
    uniqueIndex("uq_platform_tenant_domains_one_primary")
      .on(t.tenantId)
      .where(sql`${t.isPrimary} = true`),
    index("idx_platform_tenant_domains_tenant_id").on(t.tenantId),
    check(
      "chk_platform_tenant_domains_type",
      sql`${t.domainType} IN ('SUBDOMAIN', 'CUSTOM_DOMAIN')`,
    ),
    check(
      "chk_platform_tenant_domains_verification_status",
      sql`${t.verificationStatus} IN ('PENDING', 'VERIFIED', 'FAILED', 'REVOKED')`,
    ),
  ],
);

export const tenantBranding = platformSchema.table(
  "tenant_branding",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "restrict" }),
    displayName: text("display_name").notNull(),
    logoObjectKey: text("logo_object_key"),
    faviconObjectKey: text("favicon_object_key"),
    primaryColor: text("primary_color").notNull().default("#123B36"),
    secondaryColor: text("secondary_color").notNull().default("#0C302C"),
    accentColor: text("accent_color").notNull().default("#14B88A"),
    loginImageObjectKey: text("login_image_object_key"),
    supportEmail: text("support_email"),
    supportPhone: text("support_phone"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("uq_platform_tenant_branding_tenant_id").on(t.tenantId),
    check(
      "chk_platform_tenant_branding_primary_color",
      sql`${t.primaryColor} ~ '^#[0-9A-Fa-f]{6}$'`,
    ),
    check(
      "chk_platform_tenant_branding_secondary_color",
      sql`${t.secondaryColor} ~ '^#[0-9A-Fa-f]{6}$'`,
    ),
    check("chk_platform_tenant_branding_accent_color", sql`${t.accentColor} ~ '^#[0-9A-Fa-f]{6}$'`),
  ],
);

export const modules = platformSchema.table(
  "modules",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    moduleCode: text("module_code").notNull(),
    name: text("name").notNull(),
    description: text("description"),
    category: text("category").notNull(),
    isCore: boolean("is_core").notNull().default(false),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("uq_platform_modules_code").on(t.moduleCode)],
);

export const plans = platformSchema.table(
  "plans",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    planCode: text("plan_code").notNull(),
    name: text("name").notNull(),
    description: text("description"),
    status: text("status").notNull().default("ACTIVE"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("uq_platform_plans_code").on(t.planCode),
    check("chk_platform_plans_status", sql`${t.status} IN ('ACTIVE', 'DEPRECATED', 'ARCHIVED')`),
  ],
);

export const planVersions = platformSchema.table(
  "plan_versions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    planId: uuid("plan_id")
      .notNull()
      .references(() => plans.id, { onDelete: "restrict" }),
    version: integer("version").notNull(),
    effectiveFrom: timestamp("effective_from", { withTimezone: true }).notNull().defaultNow(),
    effectiveUntil: timestamp("effective_until", { withTimezone: true }),
    status: text("status").notNull().default("ACTIVE"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("uq_platform_plan_versions_plan_version").on(t.planId, t.version),
    check("chk_platform_plan_versions_version", sql`${t.version} >= 1`),
    check("chk_platform_plan_versions_status", sql`${t.status} IN ('DRAFT', 'ACTIVE', 'RETIRED')`),
    check(
      "chk_platform_plan_versions_dates",
      sql`${t.effectiveUntil} IS NULL OR ${t.effectiveUntil} > ${t.effectiveFrom}`,
    ),
  ],
);

export const planModules = platformSchema.table(
  "plan_modules",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    planVersionId: uuid("plan_version_id")
      .notNull()
      .references(() => planVersions.id, { onDelete: "cascade" }),
    moduleId: uuid("module_id")
      .notNull()
      .references(() => modules.id, { onDelete: "restrict" }),
    enabled: boolean("enabled").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("uq_platform_plan_modules_version_module").on(t.planVersionId, t.moduleId)],
);

export const subscriptions = platformSchema.table(
  "subscriptions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "restrict" }),
    planVersionId: uuid("plan_version_id")
      .notNull()
      .references(() => planVersions.id, { onDelete: "restrict" }),
    subscriptionStatus: text("subscription_status").notNull(),
    billingCycle: text("billing_cycle").notNull().default("ANNUAL"),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull().defaultNow(),
    trialEndsAt: timestamp("trial_ends_at", { withTimezone: true }),
    currentPeriodStart: timestamp("current_period_start", { withTimezone: true })
      .notNull()
      .defaultNow(),
    currentPeriodEnd: timestamp("current_period_end", { withTimezone: true }).notNull(),
    gracePeriodEndsAt: timestamp("grace_period_ends_at", { withTimezone: true }),
    cancelAtPeriodEnd: boolean("cancel_at_period_end").notNull().default(false),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("idx_platform_subscriptions_tenant_id").on(t.tenantId),
    uniqueIndex("uq_platform_subscriptions_active_base")
      .on(t.tenantId)
      .where(sql`${t.subscriptionStatus} IN ('TRIALING', 'ACTIVE', 'PAST_DUE', 'GRACE_PERIOD')`),
    check(
      "chk_platform_subscriptions_status",
      sql`${t.subscriptionStatus} IN ('TRIALING', 'ACTIVE', 'PAST_DUE', 'GRACE_PERIOD', 'SUSPENDED', 'CANCELLED', 'EXPIRED')`,
    ),
    check(
      "chk_platform_subscriptions_billing_cycle",
      sql`${t.billingCycle} IN ('MONTHLY', 'ANNUAL', 'CUSTOM')`,
    ),
    check(
      "chk_platform_subscriptions_period",
      sql`${t.currentPeriodEnd} > ${t.currentPeriodStart}`,
    ),
    check(
      "chk_platform_subscriptions_grace",
      sql`${t.gracePeriodEndsAt} IS NULL OR ${t.gracePeriodEndsAt} >= ${t.currentPeriodEnd}`,
    ),
  ],
);

export const tenantEntitlements = platformSchema.table(
  "tenant_entitlements",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "restrict" }),
    moduleId: uuid("module_id")
      .notNull()
      .references(() => modules.id, { onDelete: "restrict" }),
    entitlementType: text("entitlement_type").notNull(),
    effectiveFrom: timestamp("effective_from", { withTimezone: true }).notNull().defaultNow(),
    effectiveUntil: timestamp("effective_until", { withTimezone: true }),
    reason: text("reason").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("uq_platform_tenant_entitlements_tenant_module").on(t.tenantId, t.moduleId),
    check(
      "chk_platform_tenant_entitlements_type",
      sql`${t.entitlementType} IN ('ENABLE', 'DISABLE')`,
    ),
    check(
      "chk_platform_tenant_entitlements_dates",
      sql`${t.effectiveUntil} IS NULL OR ${t.effectiveUntil} > ${t.effectiveFrom}`,
    ),
  ],
);

export const usageLimits = platformSchema.table(
  "usage_limits",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    planVersionId: uuid("plan_version_id").references(() => planVersions.id, {
      onDelete: "cascade",
    }),
    tenantId: uuid("tenant_id").references(() => tenants.id, { onDelete: "restrict" }),
    resourceType: text("resource_type").notNull(),
    unit: text("unit").notNull(),
    limitValue: bigint("limit_value", { mode: "number" }),
    isUnlimited: boolean("is_unlimited").notNull().default(false),
    reason: text("reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("uq_platform_usage_limits_plan_resource")
      .on(t.planVersionId, t.resourceType)
      .where(sql`${t.planVersionId} IS NOT NULL`),
    uniqueIndex("uq_platform_usage_limits_tenant_resource")
      .on(t.tenantId, t.resourceType)
      .where(sql`${t.tenantId} IS NOT NULL`),
    check(
      "chk_platform_usage_limits_owner",
      sql`(${t.planVersionId} IS NOT NULL AND ${t.tenantId} IS NULL) OR (${t.planVersionId} IS NULL AND ${t.tenantId} IS NOT NULL)`,
    ),
    check(
      "chk_platform_usage_limits_resource_type",
      sql`${t.resourceType} IN ('MAX_USERS', 'MAX_COMPANIES', 'MAX_PLANTS', 'MAX_WAREHOUSES', 'STORAGE_BYTES', 'MONTHLY_API_CALLS', 'MONTHLY_EXPORTS')`,
    ),
    check(
      "chk_platform_usage_limits_unit",
      sql`${t.unit} IN ('COUNT', 'BYTES', 'REQUESTS', 'EXPORTS')`,
    ),
    check(
      "chk_platform_usage_limits_value",
      sql`(${t.isUnlimited} = true AND ${t.limitValue} IS NULL) OR (${t.isUnlimited} = false AND ${t.limitValue} IS NOT NULL AND ${t.limitValue} >= 0)`,
    ),
  ],
);

export const usageRecords = platformSchema.table(
  "usage_records",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "restrict" }),
    resourceType: text("resource_type").notNull(),
    measurementPeriod: text("measurement_period").notNull(),
    quantity: bigint("quantity", { mode: "number" }).notNull().default(0),
    idempotencyReference: text("idempotency_reference"),
    lastCalculatedAt: timestamp("last_calculated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("uq_platform_usage_records_tenant_resource_period").on(
      t.tenantId,
      t.resourceType,
      t.measurementPeriod,
    ),
    uniqueIndex("uq_platform_usage_records_idempotency")
      .on(t.tenantId, t.idempotencyReference)
      .where(sql`${t.idempotencyReference} IS NOT NULL`),
    check("chk_platform_usage_records_quantity", sql`${t.quantity} >= 0`),
    check(
      "chk_platform_usage_records_resource_type",
      sql`${t.resourceType} IN ('MAX_USERS', 'MAX_COMPANIES', 'MAX_PLANTS', 'MAX_WAREHOUSES', 'STORAGE_BYTES', 'MONTHLY_API_CALLS', 'MONTHLY_EXPORTS')`,
    ),
  ],
);

export const featureFlags = platformSchema.table(
  "feature_flags",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    flagKey: text("flag_key").notNull(),
    tenantId: uuid("tenant_id").references(() => tenants.id, { onDelete: "restrict" }),
    enabled: boolean("enabled").notNull().default(false),
    description: text("description"),
    effectiveFrom: timestamp("effective_from", { withTimezone: true }).notNull().defaultNow(),
    effectiveUntil: timestamp("effective_until", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("uq_platform_feature_flags_key_tenant").on(t.flagKey, t.tenantId).nullsNotDistinct(),
    check(
      "chk_platform_feature_flags_dates",
      sql`${t.effectiveUntil} IS NULL OR ${t.effectiveUntil} > ${t.effectiveFrom}`,
    ),
  ],
);

export const platformMemberships = platformSchema.table(
  "platform_memberships",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    platformRole: text("platform_role").notNull(),
    status: text("status").notNull().default("active"),
    validFrom: timestamp("valid_from", { withTimezone: true }).notNull().defaultNow(),
    validUntil: timestamp("valid_until", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("uq_platform_memberships_id_user").on(t.id, t.userId),
    uniqueIndex("uq_platform_memberships_user_role").on(t.userId, t.platformRole),
    check(
      "chk_platform_memberships_role",
      sql`${t.platformRole} IN ('PLATFORM_OWNER', 'PLATFORM_ADMIN', 'PLATFORM_SUPPORT', 'PLATFORM_BILLING', 'PLATFORM_AUDITOR')`,
    ),
    check(
      "chk_platform_memberships_status",
      sql`${t.status} IN ('invited', 'active', 'inactive', 'suspended', 'disabled')`,
    ),
    check(
      "chk_platform_memberships_dates",
      sql`${t.validUntil} IS NULL OR ${t.validUntil} > ${t.validFrom}`,
    ),
  ],
);
