import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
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
    suspensionReference: text("suspension_reference"),
    suspendedBy: uuid("suspended_by").references(() => users.id, { onDelete: "restrict" }),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    archivedBy: uuid("archived_by").references(() => users.id, { onDelete: "restrict" }),
    archiveReason: text("archive_reason"),
    country: text("country"),
    primaryContactEmail: text("primary_contact_email"),
    primaryContactPhone: text("primary_contact_phone"),
    version: integer("version").notNull().default(1),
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

// ==============================================================================
// Phase 3 Platform Console Operations, Lifecycle, Settings & Notifications
// ==============================================================================

export const tenantStatusHistory = platformSchema.table(
  "tenant_status_history",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "restrict" }),
    previousStatus: text("previous_status").notNull(),
    newStatus: text("new_status").notNull(),
    reason: text("reason").notNull(),
    referenceCode: text("reference_code"),
    actorId: uuid("actor_id").references(() => users.id, { onDelete: "restrict" }),
    requestId: text("request_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("idx_platform_tenant_status_history_tenant_time").on(t.tenantId, t.createdAt),
    check(
      "chk_platform_tsh_prev_status",
      sql`${t.previousStatus} IN ('PROVISIONING', 'TRIAL', 'ACTIVE', 'SUSPENDED', 'ARCHIVED')`,
    ),
    check(
      "chk_platform_tsh_new_status",
      sql`${t.newStatus} IN ('PROVISIONING', 'TRIAL', 'ACTIVE', 'SUSPENDED', 'ARCHIVED')`,
    ),
  ],
);

export const platformNotifications = platformSchema.table(
  "platform_notifications",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    category: text("category").notNull(),
    severity: text("severity").notNull().default("info"),
    title: text("title").notNull(),
    message: text("message").notNull(),
    relatedTenantId: uuid("related_tenant_id").references(() => tenants.id, {
      onDelete: "set null",
    }),
    relatedResource: text("related_resource"),
    targetRoles: text("target_roles")
      .array()
      .notNull()
      .default(sql`ARRAY['PLATFORM_OWNER', 'PLATFORM_ADMIN']::text[]`),
    deduplicationKey: text("deduplication_key"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("uq_platform_notifications_dedup")
      .on(t.deduplicationKey)
      .where(sql`${t.deduplicationKey} IS NOT NULL`),
    index("idx_platform_notifications_created").on(t.createdAt),
    check(
      "chk_platform_notifications_severity",
      sql`${t.severity} IN ('info', 'warning', 'high', 'critical')`,
    ),
  ],
);

export const platformNotificationRecipients = platformSchema.table(
  "platform_notification_recipients",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    notificationId: uuid("notification_id")
      .notNull()
      .references(() => platformNotifications.id, { onDelete: "cascade" }),
    platformMembershipId: uuid("platform_membership_id")
      .notNull()
      .references(() => platformMemberships.id, { onDelete: "cascade" }),
    readAt: timestamp("read_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("uq_platform_notif_recipients_notif_member").on(
      t.notificationId,
      t.platformMembershipId,
    ),
    index("idx_platform_notif_recipients_member").on(t.platformMembershipId, t.readAt),
  ],
);

export const platformSettings = platformSchema.table(
  "platform_settings",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    settingKey: text("setting_key").notNull(),
    settingValue: jsonb("setting_value").notNull(),
    version: integer("version").notNull().default(1),
    updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "restrict" }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("uq_platform_settings_key").on(t.settingKey),
    check("chk_platform_settings_version", sql`${t.version} >= 1`),
  ],
);

export const platformSettingHistory = platformSchema.table(
  "platform_setting_history",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    settingKey: text("setting_key").notNull(),
    previousSafeValue: jsonb("previous_safe_value"),
    newSafeValue: jsonb("new_safe_value").notNull(),
    actorId: uuid("actor_id").references(() => users.id, { onDelete: "restrict" }),
    reason: text("reason"),
    requestId: text("request_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("idx_platform_setting_history_key_time").on(t.settingKey, t.createdAt)],
);

export const provisioningOperations = platformSchema.table(
  "provisioning_operations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    idempotencyReference: text("idempotency_reference").notNull(),
    requestFingerprint: text("request_fingerprint").notNull(),
    tenantId: uuid("tenant_id").references(() => tenants.id, { onDelete: "restrict" }),
    status: text("status").notNull().default("PENDING"),
    initiatedBy: uuid("initiated_by").references(() => users.id, { onDelete: "restrict" }),
    safeFailureCategory: text("safe_failure_category"),
    responseSummary: jsonb("response_summary"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("uq_platform_provisioning_idempotency").on(t.idempotencyReference),
    index("idx_platform_provisioning_tenant").on(t.tenantId),
    check(
      "chk_platform_provisioning_status",
      sql`${t.status} IN ('PENDING', 'COMPLETED', 'FAILED')`,
    ),
  ],
);

export const moduleDependencies = platformSchema.table(
  "module_dependencies",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    moduleId: uuid("module_id")
      .notNull()
      .references(() => modules.id, { onDelete: "cascade" }),
    dependsOnModuleId: uuid("depends_on_module_id")
      .notNull()
      .references(() => modules.id, { onDelete: "cascade" }),
    isMandatory: boolean("is_mandatory").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("uq_platform_module_dependencies_pair").on(t.moduleId, t.dependsOnModuleId),
    check(
      "chk_platform_module_dependencies_distinct",
      sql`${t.moduleId} <> ${t.dependsOnModuleId}`,
    ),
  ],
);

export const usageSnapshots = platformSchema.table(
  "usage_snapshots",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "restrict" }),
    resourceType: text("resource_type").notNull(),
    quantity: bigint("quantity", { mode: "number" }).notNull().default(0),
    snapshotDate: date("snapshot_date").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("uq_platform_usage_snapshots_tenant_resource_date").on(
      t.tenantId,
      t.resourceType,
      t.snapshotDate,
    ),
    index("idx_platform_usage_snapshots_date").on(t.snapshotDate),
    check("chk_platform_usage_snapshots_qty", sql`${t.quantity} >= 0`),
    check(
      "chk_platform_usage_snapshots_resource",
      sql`${t.resourceType} IN ('MAX_USERS', 'MAX_COMPANIES', 'MAX_PLANTS', 'MAX_WAREHOUSES', 'STORAGE_BYTES', 'MONTHLY_API_CALLS', 'MONTHLY_EXPORTS')`,
    ),
  ],
);

export const platformExports = platformSchema.table(
  "platform_exports",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    reportCode: text("report_code").notNull(),
    format: text("format").notNull(),
    filters: jsonb("filters").notNull().default({}),
    rowCount: integer("row_count").notNull().default(0),
    storageObjectKey: text("storage_object_key").notNull(),
    requestedByMembershipId: uuid("requested_by_membership_id")
      .notNull()
      .references(() => platformMemberships.id, { onDelete: "restrict" }),
    requestedByUserId: uuid("requested_by_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    requestId: text("request_id").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("idx_platform_exports_requested_by").on(t.requestedByMembershipId, t.createdAt),
    check("chk_platform_exports_format", sql`${t.format} IN ('csv', 'xlsx')`),
    check("chk_platform_exports_rows", sql`${t.rowCount} >= 0`),
  ],
);
