import { sql } from "drizzle-orm";
import {
  check,
  foreignKey,
  index,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { branches, companies, departments, plants, warehouses } from "./core.js";
import { tenants } from "./platform.js";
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
      sql`${t.status} IN ('active', 'inactive', 'suspended')`,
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
      sql`${t.status} IN ('active', 'inactive', 'suspended')`,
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
