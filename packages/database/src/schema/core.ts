import { sql } from "drizzle-orm";
import {
  check,
  foreignKey,
  index,
  jsonb,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { tenants } from "./platform.js";
import { coreSchema } from "./schemas.js";

export const companies = coreSchema.table(
  "companies",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "restrict" }),
    companyCode: text("company_code").notNull(),
    legalName: text("legal_name").notNull(),
    displayName: text("display_name").notNull(),
    status: text("status").notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("uq_core_companies_tenant_id_id").on(t.tenantId, t.id),
    uniqueIndex("uq_core_companies_tenant_code").on(t.tenantId, t.companyCode),
    index("idx_core_companies_tenant_id").on(t.tenantId),
    check("chk_core_companies_status", sql`${t.status} IN ('active', 'inactive')`),
  ],
);

export const branches = coreSchema.table(
  "branches",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "restrict" }),
    companyId: uuid("company_id").notNull(),
    branchCode: text("branch_code").notNull(),
    name: text("name").notNull(),
    status: text("status").notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("uq_core_branches_tenant_company_id").on(t.tenantId, t.companyId, t.id),
    uniqueIndex("uq_core_branches_company_code").on(t.companyId, t.branchCode),
    index("idx_core_branches_tenant_company").on(t.tenantId, t.companyId),
    foreignKey({
      columns: [t.tenantId, t.companyId],
      foreignColumns: [companies.tenantId, companies.id],
      name: "fk_core_branches_tenant_company",
    }).onDelete("restrict"),
    check("chk_core_branches_status", sql`${t.status} IN ('active', 'inactive')`),
  ],
);

export const plants = coreSchema.table(
  "plants",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "restrict" }),
    companyId: uuid("company_id").notNull(),
    branchId: uuid("branch_id"),
    plantCode: text("plant_code").notNull(),
    name: text("name").notNull(),
    status: text("status").notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("uq_core_plants_tenant_company_id").on(t.tenantId, t.companyId, t.id),
    uniqueIndex("uq_core_plants_company_code").on(t.companyId, t.plantCode),
    index("idx_core_plants_tenant_company").on(t.tenantId, t.companyId),
    foreignKey({
      columns: [t.tenantId, t.companyId],
      foreignColumns: [companies.tenantId, companies.id],
      name: "fk_core_plants_tenant_company",
    }).onDelete("restrict"),
    foreignKey({
      columns: [t.tenantId, t.companyId, t.branchId],
      foreignColumns: [branches.tenantId, branches.companyId, branches.id],
      name: "fk_core_plants_tenant_company_branch",
    }).onDelete("restrict"),
    check("chk_core_plants_status", sql`${t.status} IN ('active', 'inactive')`),
  ],
);

export const warehouses = coreSchema.table(
  "warehouses",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "restrict" }),
    companyId: uuid("company_id").notNull(),
    plantId: uuid("plant_id"),
    warehouseCode: text("warehouse_code").notNull(),
    name: text("name").notNull(),
    status: text("status").notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("uq_core_warehouses_tenant_company_id").on(t.tenantId, t.companyId, t.id),
    uniqueIndex("uq_core_warehouses_company_code").on(t.companyId, t.warehouseCode),
    index("idx_core_warehouses_tenant_company").on(t.tenantId, t.companyId),
    foreignKey({
      columns: [t.tenantId, t.companyId],
      foreignColumns: [companies.tenantId, companies.id],
      name: "fk_core_warehouses_tenant_company",
    }).onDelete("restrict"),
    foreignKey({
      columns: [t.tenantId, t.companyId, t.plantId],
      foreignColumns: [plants.tenantId, plants.companyId, plants.id],
      name: "fk_core_warehouses_tenant_company_plant",
    }).onDelete("restrict"),
    check("chk_core_warehouses_status", sql`${t.status} IN ('active', 'inactive')`),
  ],
);

export const departments = coreSchema.table(
  "departments",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "restrict" }),
    companyId: uuid("company_id").notNull(),
    departmentCode: text("department_code").notNull(),
    name: text("name").notNull(),
    status: text("status").notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("uq_core_departments_tenant_company_id").on(t.tenantId, t.companyId, t.id),
    uniqueIndex("uq_core_departments_company_code").on(t.companyId, t.departmentCode),
    index("idx_core_departments_tenant_company").on(t.tenantId, t.companyId),
    foreignKey({
      columns: [t.tenantId, t.companyId],
      foreignColumns: [companies.tenantId, companies.id],
      name: "fk_core_departments_tenant_company",
    }).onDelete("restrict"),
    check("chk_core_departments_status", sql`${t.status} IN ('active', 'inactive')`),
  ],
);

export const systemSettings = coreSchema.table(
  "system_settings",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "restrict" }),
    companyId: uuid("company_id"),
    settingKey: text("setting_key").notNull(),
    settingValue: jsonb("setting_value").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("uq_core_system_settings_tenant_company_key")
      .on(t.tenantId, t.companyId, t.settingKey)
      .nullsNotDistinct(),
    index("idx_core_system_settings_tenant_company").on(t.tenantId, t.companyId),
    foreignKey({
      columns: [t.tenantId, t.companyId],
      foreignColumns: [companies.tenantId, companies.id],
      name: "fk_core_system_settings_tenant_company",
    }).onDelete("restrict"),
  ],
);
