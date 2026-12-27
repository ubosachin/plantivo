import { sql } from "drizzle-orm";
import { check, index, jsonb, text, timestamp, uuid } from "drizzle-orm/pg-core";

import { companies } from "./core.js";
import { users } from "./identity.js";
import { tenants } from "./platform.js";
import { auditSchema } from "./schemas.js";

export const platformAuditLogs = auditSchema.table(
  "platform_audit_logs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    targetTenantId: uuid("target_tenant_id").references(() => tenants.id, {
      onDelete: "restrict",
    }),
    actorUserId: uuid("actor_user_id").references(() => users.id, { onDelete: "restrict" }),
    actorType: text("actor_type").notNull(),
    eventType: text("event_type").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id").notNull(),
    requestId: text("request_id").notNull(),
    outcome: text("outcome").notNull(),
    safeMetadata: jsonb("safe_metadata").notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("idx_audit_platform_logs_tenant_time").on(t.targetTenantId, t.createdAt),
    index("idx_audit_platform_logs_request_id").on(t.requestId),
    check(
      "chk_audit_platform_logs_actor_type",
      sql`${t.actorType} IN ('PLATFORM_ADMIN', 'SYSTEM', 'WORKER')`,
    ),
    check("chk_audit_platform_logs_outcome", sql`${t.outcome} IN ('success', 'denied', 'failure')`),
  ],
);

export const tenantAuditLogs = auditSchema.table(
  "tenant_audit_logs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "restrict" }),
    companyId: uuid("company_id").references(() => companies.id, { onDelete: "restrict" }),
    actorUserId: uuid("actor_user_id").references(() => users.id, { onDelete: "restrict" }),
    actorType: text("actor_type").notNull(),
    eventType: text("event_type").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id").notNull(),
    requestId: text("request_id").notNull(),
    outcome: text("outcome").notNull(),
    safeMetadata: jsonb("safe_metadata").notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("idx_audit_tenant_logs_tenant_time").on(t.tenantId, t.createdAt),
    index("idx_audit_tenant_logs_company_time").on(t.companyId, t.createdAt),
    index("idx_audit_tenant_logs_request_id").on(t.requestId),
    check(
      "chk_audit_tenant_logs_actor_type",
      sql`${t.actorType} IN ('TENANT_USER', 'SYSTEM', 'WORKER')`,
    ),
    check("chk_audit_tenant_logs_outcome", sql`${t.outcome} IN ('success', 'denied', 'failure')`),
  ],
);
