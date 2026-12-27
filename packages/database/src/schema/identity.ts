import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { branches, companies, departments, plants, warehouses } from "./core.js";
import { platformMemberships, tenants } from "./platform.js";
import { identitySchema } from "./schemas.js";

export const users = identitySchema.table(
  "users",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    normalizedEmail: text("normalized_email").notNull(),
    displayName: text("display_name").notNull(),
    status: text("status").notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("uq_identity_users_normalized_email").on(t.normalizedEmail),
    check(
      "chk_identity_users_status",
      sql`${t.status} IN ('invited', 'active', 'inactive', 'suspended', 'disabled')`,
    ),
  ],
);

export const tenantMemberships = identitySchema.table(
  "tenant_memberships",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "restrict" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    membershipType: text("membership_type").notNull().default("MEMBER"),
    status: text("status").notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("uq_identity_tenant_memberships_tenant_id").on(t.tenantId, t.id),
    unique("uq_identity_tenant_memberships_tenant_id_user").on(t.tenantId, t.id, t.userId),
    uniqueIndex("uq_identity_tenant_memberships_tenant_user").on(t.tenantId, t.userId),
    index("idx_identity_tenant_memberships_user_id").on(t.userId),
    check(
      "chk_identity_tenant_memberships_type",
      sql`${t.membershipType} IN ('MEMBER', 'ADMIN', 'OWNER')`,
    ),
    check(
      "chk_identity_tenant_memberships_status",
      sql`${t.status} IN ('invited', 'active', 'inactive', 'suspended', 'disabled')`,
    ),
  ],
);

export const companyMemberships = identitySchema.table(
  "company_memberships",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "restrict" }),
    companyId: uuid("company_id").notNull(),
    tenantMembershipId: uuid("tenant_membership_id").notNull(),
    userId: uuid("user_id").notNull(),
    status: text("status").notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("uq_identity_company_memberships_tenant_company_id").on(t.tenantId, t.companyId, t.id),
    uniqueIndex("uq_identity_company_memberships_company_user").on(t.companyId, t.userId),
    index("idx_identity_company_memberships_tenant_user").on(t.tenantId, t.userId),
    foreignKey({
      columns: [t.tenantId, t.companyId],
      foreignColumns: [companies.tenantId, companies.id],
      name: "fk_identity_cm_tenant_company",
    }).onDelete("restrict"),
    foreignKey({
      columns: [t.tenantId, t.tenantMembershipId, t.userId],
      foreignColumns: [tenantMemberships.tenantId, tenantMemberships.id, tenantMemberships.userId],
      name: "fk_identity_cm_tenant_membership_user",
    }).onDelete("restrict"),
    check(
      "chk_identity_company_memberships_status",
      sql`${t.status} IN ('invited', 'active', 'inactive', 'suspended', 'disabled')`,
    ),
  ],
);

export const roles = identitySchema.table(
  "roles",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "restrict" }),
    companyId: uuid("company_id"),
    roleCode: text("role_code").notNull(),
    name: text("name").notNull(),
    description: text("description"),
    status: text("status").notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("uq_identity_roles_tenant_id").on(t.tenantId, t.id),
    unique("uq_identity_roles_tenant_company_code")
      .on(t.tenantId, t.companyId, t.roleCode)
      .nullsNotDistinct(),
    foreignKey({
      columns: [t.tenantId, t.companyId],
      foreignColumns: [companies.tenantId, companies.id],
      name: "fk_identity_roles_tenant_company",
    }).onDelete("restrict"),
    check("chk_identity_roles_status", sql`${t.status} IN ('active', 'inactive')`),
  ],
);

export const permissions = identitySchema.table(
  "permissions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    permissionCode: text("permission_code").notNull(),
    module: text("module").notNull(),
    action: text("action").notNull(),
    description: text("description"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("uq_identity_permissions_code").on(t.permissionCode),
    index("idx_identity_permissions_module").on(t.module),
  ],
);

export const rolePermissions = identitySchema.table(
  "role_permissions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "restrict" }),
    roleId: uuid("role_id").notNull(),
    permissionId: uuid("permission_id")
      .notNull()
      .references(() => permissions.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("uq_identity_role_permissions_role_perm").on(t.roleId, t.permissionId),
    foreignKey({
      columns: [t.tenantId, t.roleId],
      foreignColumns: [roles.tenantId, roles.id],
      name: "fk_identity_rp_tenant_role",
    }).onDelete("cascade"),
  ],
);

export const userRoleAssignments = identitySchema.table(
  "user_role_assignments",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "restrict" }),
    tenantMembershipId: uuid("tenant_membership_id").notNull(),
    roleId: uuid("role_id").notNull(),
    scopeType: text("scope_type").notNull(),
    companyId: uuid("company_id"),
    branchId: uuid("branch_id"),
    plantId: uuid("plant_id"),
    warehouseId: uuid("warehouse_id"),
    departmentId: uuid("department_id"),
    projectId: uuid("project_id"),
    validFrom: timestamp("valid_from", { withTimezone: true }).notNull().defaultNow(),
    validUntil: timestamp("valid_until", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("idx_identity_ura_tenant_membership").on(t.tenantId, t.tenantMembershipId),
    foreignKey({
      columns: [t.tenantId, t.tenantMembershipId],
      foreignColumns: [tenantMemberships.tenantId, tenantMemberships.id],
      name: "fk_identity_ura_tenant_membership",
    }).onDelete("restrict"),
    foreignKey({
      columns: [t.tenantId, t.roleId],
      foreignColumns: [roles.tenantId, roles.id],
      name: "fk_identity_ura_tenant_role",
    }).onDelete("restrict"),
    foreignKey({
      columns: [t.tenantId, t.companyId],
      foreignColumns: [companies.tenantId, companies.id],
      name: "fk_identity_ura_tenant_company",
    }).onDelete("restrict"),
    foreignKey({
      columns: [t.tenantId, t.companyId, t.branchId],
      foreignColumns: [branches.tenantId, branches.companyId, branches.id],
      name: "fk_identity_ura_tenant_company_branch",
    }).onDelete("restrict"),
    foreignKey({
      columns: [t.tenantId, t.companyId, t.plantId],
      foreignColumns: [plants.tenantId, plants.companyId, plants.id],
      name: "fk_identity_ura_tenant_company_plant",
    }).onDelete("restrict"),
    foreignKey({
      columns: [t.tenantId, t.companyId, t.warehouseId],
      foreignColumns: [warehouses.tenantId, warehouses.companyId, warehouses.id],
      name: "fk_identity_ura_tenant_company_warehouse",
    }).onDelete("restrict"),
    foreignKey({
      columns: [t.tenantId, t.companyId, t.departmentId],
      foreignColumns: [departments.tenantId, departments.companyId, departments.id],
      name: "fk_identity_ura_tenant_company_department",
    }).onDelete("restrict"),
    check(
      "chk_identity_ura_scope_type",
      sql`${t.scopeType} IN ('TENANT', 'COMPANY', 'BRANCH', 'PLANT', 'WAREHOUSE', 'DEPARTMENT', 'PROJECT')`,
    ),
    check(
      "chk_identity_ura_scope_consistency",
      sql`
        (${t.scopeType} = 'TENANT' AND ${t.companyId} IS NULL AND ${t.plantId} IS NULL) OR
        (${t.scopeType} = 'COMPANY' AND ${t.companyId} IS NOT NULL) OR
        (${t.scopeType} = 'BRANCH' AND ${t.companyId} IS NOT NULL AND ${t.branchId} IS NOT NULL) OR
        (${t.scopeType} = 'PLANT' AND ${t.companyId} IS NOT NULL AND ${t.plantId} IS NOT NULL) OR
        (${t.scopeType} = 'WAREHOUSE' AND ${t.companyId} IS NOT NULL AND ${t.warehouseId} IS NOT NULL) OR
        (${t.scopeType} = 'DEPARTMENT' AND ${t.companyId} IS NOT NULL AND ${t.departmentId} IS NOT NULL) OR
        (${t.scopeType} = 'PROJECT' AND ${t.companyId} IS NOT NULL AND ${t.projectId} IS NOT NULL)
      `,
    ),
    check(
      "chk_identity_ura_validity_period",
      sql`${t.validUntil} IS NULL OR ${t.validUntil} > ${t.validFrom}`,
    ),
  ],
);

// ==============================================================================
// Phase 2 Identity, Authentication, MFA, Recovery & Session Entities
// ==============================================================================

export const userCredentials = identitySchema.table(
  "user_credentials",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    authenticationRealm: text("authentication_realm").notNull(),
    passwordHash: text("password_hash").notNull(),
    passwordChangedAt: timestamp("password_changed_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    mustChangePassword: boolean("must_change_password").notNull().default(false),
    credentialVersion: integer("credential_version").notNull().default(1),
    lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("uq_identity_user_credentials_user_realm").on(t.userId, t.authenticationRealm),
    check(
      "chk_identity_user_credentials_realm",
      sql`${t.authenticationRealm} IN ('PLATFORM', 'TENANT')`,
    ),
    check("chk_identity_user_credentials_version", sql`${t.credentialVersion} >= 1`),
  ],
);

export const employeeIdentifiers = identitySchema.table(
  "employee_identifiers",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "restrict" }),
    companyId: uuid("company_id").notNull(),
    companyMembershipId: uuid("company_membership_id").notNull(),
    employeeCode: text("employee_code").notNull(),
    normalizedEmployeeCode: text("normalized_employee_code").notNull(),
    status: text("status").notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("uq_identity_employee_identifiers_company_code").on(
      t.companyId,
      t.normalizedEmployeeCode,
    ),
    uniqueIndex("uq_identity_employee_identifiers_cm").on(t.companyMembershipId),
    index("idx_identity_employee_identifiers_tenant_code").on(t.tenantId, t.normalizedEmployeeCode),
    foreignKey({
      columns: [t.tenantId, t.companyId],
      foreignColumns: [companies.tenantId, companies.id],
      name: "fk_identity_emp_id_tenant_company",
    }).onDelete("restrict"),
    foreignKey({
      columns: [t.tenantId, t.companyId, t.companyMembershipId],
      foreignColumns: [
        companyMemberships.tenantId,
        companyMemberships.companyId,
        companyMemberships.id,
      ],
      name: "fk_identity_emp_id_cm",
    }).onDelete("restrict"),
    check(
      "chk_identity_employee_identifiers_status",
      sql`${t.status} IN ('active', 'inactive', 'suspended')`,
    ),
  ],
);

export const sessions = identitySchema.table(
  "sessions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    authenticationRealm: text("authentication_realm").notNull(),
    tenantId: uuid("tenant_id").references(() => tenants.id, { onDelete: "restrict" }),
    activeCompanyId: uuid("active_company_id"),
    activePlantId: uuid("active_plant_id"),
    platformMembershipId: uuid("platform_membership_id"),
    sessionTokenHash: text("session_token_hash").notNull(),
    csrfTokenHash: text("csrf_token_hash").notNull(),
    authenticationLevel: text("authentication_level").notNull().default("PASSWORD_ONLY"),
    credentialVersion: integer("credential_version").notNull(),
    deviceLabel: text("device_label").notNull().default("Web Browser"),
    browserFamily: text("browser_family").notNull().default("Unknown"),
    operatingSystem: text("operating_system").notNull().default("Unknown"),
    networkReference: text("network_reference").notNull().default("unknown"),
    authenticatedAt: timestamp("authenticated_at", { withTimezone: true }).notNull().defaultNow(),
    lastReauthenticatedAt: timestamp("last_reauthenticated_at", { withTimezone: true }),
    lastActivityAt: timestamp("last_activity_at", { withTimezone: true }).notNull().defaultNow(),
    idleExpiresAt: timestamp("idle_expires_at", { withTimezone: true }).notNull(),
    absoluteExpiresAt: timestamp("absolute_expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    revocationReason: text("revocation_reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("uq_identity_sessions_token_hash").on(t.sessionTokenHash),
    index("idx_identity_sessions_user_realm_active").on(
      t.userId,
      t.authenticationRealm,
      t.revokedAt,
    ),
    index("idx_identity_sessions_tenant_user").on(t.tenantId, t.userId),
    index("idx_identity_sessions_expiry_cleanup").on(t.idleExpiresAt, t.absoluteExpiresAt),
    foreignKey({
      columns: [t.tenantId, t.activeCompanyId],
      foreignColumns: [companies.tenantId, companies.id],
      name: "fk_identity_sessions_tenant_company",
    }).onDelete("restrict"),
    foreignKey({
      columns: [t.tenantId, t.activeCompanyId, t.activePlantId],
      foreignColumns: [plants.tenantId, plants.companyId, plants.id],
      name: "fk_identity_sessions_tenant_company_plant",
    }).onDelete("restrict"),
    foreignKey({
      columns: [t.platformMembershipId, t.userId],
      foreignColumns: [platformMemberships.id, platformMemberships.userId],
      name: "fk_identity_sessions_platform_membership",
    }).onDelete("restrict"),
    check("chk_identity_sessions_realm", sql`${t.authenticationRealm} IN ('PLATFORM', 'TENANT')`),
    check(
      "chk_identity_sessions_level",
      sql`${t.authenticationLevel} IN ('PASSWORD_ONLY', 'MFA_VERIFIED', 'REAUTHENTICATED')`,
    ),
    check(
      "chk_identity_sessions_realm_scope",
      sql`
        (${t.authenticationRealm} = 'PLATFORM' AND ${t.tenantId} IS NULL AND ${t.activeCompanyId} IS NULL AND ${t.platformMembershipId} IS NOT NULL)
        OR
        (${t.authenticationRealm} = 'TENANT' AND ${t.tenantId} IS NOT NULL AND ${t.platformMembershipId} IS NULL)
      `,
    ),
    check(
      "chk_identity_sessions_plant_scope",
      sql`${t.activePlantId} IS NULL OR (${t.authenticationRealm} = 'TENANT' AND ${t.tenantId} IS NOT NULL AND ${t.activeCompanyId} IS NOT NULL)`,
    ),
    check(
      "chk_identity_sessions_expiry_order",
      sql`${t.absoluteExpiresAt} >= ${t.authenticatedAt}`,
    ),
  ],
);

export const authenticationChallenges = identitySchema.table(
  "authentication_challenges",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    authenticationRealm: text("authentication_realm").notNull(),
    tenantId: uuid("tenant_id").references(() => tenants.id, { onDelete: "restrict" }),
    companyId: uuid("company_id"),
    challengeType: text("challenge_type").notNull(),
    challengeTokenHash: text("challenge_token_hash").notNull(),
    challengeMetadata: jsonb("challenge_metadata").notNull().default({}),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    attemptCount: integer("attempt_count").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("uq_identity_auth_challenges_token_hash").on(t.challengeTokenHash),
    index("idx_identity_auth_challenges_user_realm_type").on(
      t.userId,
      t.authenticationRealm,
      t.challengeType,
    ),
    index("idx_identity_auth_challenges_expires_at").on(t.expiresAt),
    check(
      "chk_identity_auth_challenges_realm",
      sql`${t.authenticationRealm} IN ('PLATFORM', 'TENANT')`,
    ),
    check(
      "chk_identity_auth_challenges_type",
      sql`${t.challengeType} IN ('MFA_LOGIN', 'MFA_ENROLLMENT', 'TENANT_SELECTION', 'COMPANY_SELECTION', 'REAUTHENTICATION', 'ACCOUNT_ACTIVATION', 'PASSWORD_CHANGE_REQUIRED', 'TENANT_HANDOFF')`,
    ),
    check("chk_identity_auth_challenges_attempts", sql`${t.attemptCount} >= 0`),
  ],
);

export const loginAttempts = identitySchema.table(
  "login_attempts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "restrict" }),
    tenantId: uuid("tenant_id").references(() => tenants.id, { onDelete: "restrict" }),
    authenticationRealm: text("authentication_realm").notNull(),
    identifierReference: text("identifier_reference").notNull(),
    networkReference: text("network_reference").notNull(),
    browserFamily: text("browser_family").notNull().default("Unknown"),
    operatingSystem: text("operating_system").notNull().default("Unknown"),
    deviceLabel: text("device_label").notNull().default("Web Browser"),
    outcome: text("outcome").notNull(),
    failureCategory: text("failure_category"),
    requestId: text("request_id").notNull(),
    attemptedAt: timestamp("attempted_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("idx_identity_login_attempts_user_realm_time").on(
      t.userId,
      t.authenticationRealm,
      t.attemptedAt,
    ),
    index("idx_identity_login_attempts_tenant_time").on(t.tenantId, t.attemptedAt),
    index("idx_identity_login_attempts_time").on(t.attemptedAt),
    check(
      "chk_identity_login_attempts_realm",
      sql`${t.authenticationRealm} IN ('PLATFORM', 'TENANT')`,
    ),
    check(
      "chk_identity_login_attempts_outcome",
      sql`${t.outcome} IN ('success', 'failure', 'restricted')`,
    ),
  ],
);

export const loginRestrictions = identitySchema.table(
  "login_restrictions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    authenticationRealm: text("authentication_realm").notNull(),
    scopeType: text("scope_type").notNull(),
    scopeKeyHash: text("scope_key_hash").notNull(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
    tenantId: uuid("tenant_id").references(() => tenants.id, { onDelete: "cascade" }),
    failureCount: integer("failure_count").notNull().default(0),
    windowStartedAt: timestamp("window_started_at", { withTimezone: true }).notNull().defaultNow(),
    lastAttemptAt: timestamp("last_attempt_at", { withTimezone: true }).notNull().defaultNow(),
    restrictedUntil: timestamp("restricted_until", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("uq_identity_login_restrictions_realm_scope_key").on(
      t.authenticationRealm,
      t.scopeType,
      t.scopeKeyHash,
    ),
    index("idx_identity_login_restrictions_until").on(t.restrictedUntil),
    check(
      "chk_identity_login_restrictions_realm",
      sql`${t.authenticationRealm} IN ('PLATFORM', 'TENANT')`,
    ),
    check(
      "chk_identity_login_restrictions_scope",
      sql`${t.scopeType} IN ('ACCOUNT', 'MFA', 'PASSWORD_RESET', 'INVITATION', 'REAUTHENTICATION', 'NETWORK')`,
    ),
    check("chk_identity_login_restrictions_count", sql`${t.failureCount} >= 0`),
  ],
);

export const passwordResetTokens = identitySchema.table(
  "password_reset_tokens",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    authenticationRealm: text("authentication_realm").notNull(),
    tokenHash: text("token_hash").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("uq_identity_password_reset_token_hash").on(t.tokenHash),
    index("idx_identity_password_reset_user_realm").on(
      t.userId,
      t.authenticationRealm,
      t.expiresAt,
    ),
    check(
      "chk_identity_password_reset_realm",
      sql`${t.authenticationRealm} IN ('PLATFORM', 'TENANT')`,
    ),
  ],
);

export const accountInvitations = identitySchema.table(
  "account_invitations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    authenticationRealm: text("authentication_realm").notNull(),
    tenantId: uuid("tenant_id").references(() => tenants.id, { onDelete: "restrict" }),
    companyId: uuid("company_id"),
    platformMembershipId: uuid("platform_membership_id"),
    tenantMembershipId: uuid("tenant_membership_id"),
    companyMembershipId: uuid("company_membership_id"),
    intendedRoleSummary: text("intended_role_summary").notNull().default("Member"),
    invitationTokenHash: text("invitation_token_hash").notNull(),
    invitedBy: uuid("invited_by").references(() => users.id, { onDelete: "set null" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("uq_identity_account_invitations_token_hash").on(t.invitationTokenHash),
    index("idx_identity_account_invitations_user_realm").on(t.userId, t.authenticationRealm),
    foreignKey({
      columns: [t.platformMembershipId, t.userId],
      foreignColumns: [platformMemberships.id, platformMemberships.userId],
      name: "fk_identity_invitations_platform_membership",
    }).onDelete("restrict"),
    foreignKey({
      columns: [t.tenantId, t.tenantMembershipId, t.userId],
      foreignColumns: [tenantMemberships.tenantId, tenantMemberships.id, tenantMemberships.userId],
      name: "fk_identity_invitations_tenant_membership",
    }).onDelete("restrict"),
    foreignKey({
      columns: [t.tenantId, t.companyId, t.companyMembershipId],
      foreignColumns: [
        companyMemberships.tenantId,
        companyMemberships.companyId,
        companyMemberships.id,
      ],
      name: "fk_identity_invitations_company_membership",
    }).onDelete("restrict"),
    check(
      "chk_identity_invitations_realm",
      sql`${t.authenticationRealm} IN ('PLATFORM', 'TENANT')`,
    ),
    check(
      "chk_identity_invitations_realm_binding",
      sql`
        (${t.authenticationRealm} = 'PLATFORM' AND ${t.platformMembershipId} IS NOT NULL AND ${t.tenantId} IS NULL AND ${t.companyId} IS NULL AND ${t.tenantMembershipId} IS NULL AND ${t.companyMembershipId} IS NULL)
        OR
        (${t.authenticationRealm} = 'TENANT' AND ${t.tenantId} IS NOT NULL AND ${t.tenantMembershipId} IS NOT NULL AND ${t.platformMembershipId} IS NULL)
      `,
    ),
  ],
);

export const mfaFactors = identitySchema.table(
  "mfa_factors",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    authenticationRealm: text("authentication_realm").notNull(),
    factorType: text("factor_type").notNull().default("TOTP"),
    encryptedSecret: text("encrypted_secret").notNull(),
    encryptionKeyVersion: text("encryption_key_version").notNull(),
    status: text("status").notNull().default("PENDING"),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    lastAcceptedTimeStep: bigint("last_accepted_time_step", { mode: "number" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("uq_identity_mfa_active_user_realm")
      .on(t.userId, t.authenticationRealm)
      .where(sql`${t.status} = 'ACTIVE'`),
    index("idx_identity_mfa_factors_user_realm").on(t.userId, t.authenticationRealm, t.status),
    check(
      "chk_identity_mfa_factors_realm",
      sql`${t.authenticationRealm} IN ('PLATFORM', 'TENANT')`,
    ),
    check("chk_identity_mfa_factors_type", sql`${t.factorType} IN ('TOTP')`),
    check("chk_identity_mfa_factors_status", sql`${t.status} IN ('PENDING', 'ACTIVE', 'REVOKED')`),
  ],
);

export const mfaRecoveryCodes = identitySchema.table(
  "mfa_recovery_codes",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    authenticationRealm: text("authentication_realm").notNull(),
    codeHash: text("code_hash").notNull(),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("idx_identity_mfa_recovery_user_realm").on(t.userId, t.authenticationRealm, t.consumedAt),
    check(
      "chk_identity_mfa_recovery_realm",
      sql`${t.authenticationRealm} IN ('PLATFORM', 'TENANT')`,
    ),
  ],
);

export const securityEvents = identitySchema.table(
  "security_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "restrict" }),
    authenticationRealm: text("authentication_realm").notNull(),
    tenantId: uuid("tenant_id").references(() => tenants.id, { onDelete: "restrict" }),
    companyId: uuid("company_id").references(() => companies.id, { onDelete: "restrict" }),
    eventType: text("event_type").notNull(),
    severity: text("severity").notNull().default("info"),
    requestId: text("request_id").notNull(),
    safeMetadata: jsonb("safe_metadata").notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("idx_identity_security_events_user_realm_time").on(
      t.userId,
      t.authenticationRealm,
      t.createdAt,
    ),
    index("idx_identity_security_events_tenant_time").on(t.tenantId, t.createdAt),
    check(
      "chk_identity_security_events_realm",
      sql`${t.authenticationRealm} IN ('PLATFORM', 'TENANT')`,
    ),
    check(
      "chk_identity_security_events_severity",
      sql`${t.severity} IN ('info', 'warning', 'high', 'critical')`,
    ),
  ],
);

export const authenticationPolicies = identitySchema.table(
  "authentication_policies",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    policyScope: text("policy_scope").notNull(),
    tenantId: uuid("tenant_id").references(() => tenants.id, { onDelete: "restrict" }),
    mfaRequired: boolean("mfa_required").notNull().default(false),
    mfaRequiredForAdminRoles: boolean("mfa_required_for_admin_roles").notNull().default(true),
    sessionIdleMinutes: integer("session_idle_minutes").notNull().default(30),
    sessionAbsoluteHours: integer("session_absolute_hours").notNull().default(12),
    reauthMinutes: integer("reauth_minutes").notNull().default(10),
    failedLoginThreshold: integer("failed_login_threshold").notNull().default(5),
    restrictionMinutes: integer("restriction_minutes").notNull().default(15),
    minPasswordLength: integer("min_password_length").notNull().default(15),
    allowEmailLogin: boolean("allow_email_login").notNull().default(true),
    allowEmployeeIdLogin: boolean("allow_employee_id_login").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("uq_identity_auth_policies_platform")
      .on(t.policyScope)
      .where(sql`${t.policyScope} = 'PLATFORM'`),
    uniqueIndex("uq_identity_auth_policies_tenant")
      .on(t.tenantId)
      .where(sql`${t.tenantId} IS NOT NULL`),
    check("chk_identity_auth_policies_scope_type", sql`${t.policyScope} IN ('PLATFORM', 'TENANT')`),
    check(
      "chk_identity_auth_policies_scope_consistency",
      sql`(${t.policyScope} = 'PLATFORM' AND ${t.tenantId} IS NULL) OR (${t.policyScope} = 'TENANT' AND ${t.tenantId} IS NOT NULL)`,
    ),
    check("chk_identity_auth_policies_min_pw", sql`${t.minPasswordLength} >= 15`),
    check("chk_identity_auth_policies_threshold", sql`${t.failedLoginThreshold} >= 3`),
    check("chk_identity_auth_policies_idle", sql`${t.sessionIdleMinutes} BETWEEN 1 AND 1440`),
  ],
);
