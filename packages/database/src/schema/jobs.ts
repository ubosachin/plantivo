import { sql } from "drizzle-orm";
import { check, index, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

import { tenants } from "./platform.js";
import { jobsSchema } from "./schemas.js";

export const workerHeartbeats = jobsSchema.table(
  "worker_heartbeats",
  {
    workerId: text("worker_id").primaryKey(),
    workerType: text("worker_type").notNull(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
    status: text("status").notNull().default("running"),
  },
  (t) => [
    check(
      "chk_jobs_worker_heartbeats_status",
      sql`${t.status} IN ('running', 'stopping', 'stopped', 'error')`,
    ),
  ],
);

export const verificationExecutions = jobsSchema.table(
  "verification_executions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id").references(() => tenants.id, { onDelete: "restrict" }),
    idempotencyKey: text("idempotency_key").notNull(),
    jobId: text("job_id").notNull(),
    note: text("note"),
    status: text("status").notNull().default("completed"),
    executedAt: timestamp("executed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("uq_jobs_verification_idempotency_key").on(t.idempotencyKey),
    index("idx_jobs_verification_tenant_id").on(t.tenantId),
    check("chk_jobs_verification_status", sql`${t.status} IN ('completed', 'failed')`),
  ],
);

export const emailDeliveries = jobsSchema.table(
  "email_deliveries",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id").references(() => tenants.id, { onDelete: "restrict" }),
    authenticationRealm: text("authentication_realm").notNull(),
    templateKey: text("template_key").notNull(),
    recipientHint: text("recipient_hint").notNull(),
    encryptedPayload: text("encrypted_payload"),
    encryptionKeyVersion: text("encryption_key_version").notNull(),
    status: text("status").notNull().default("queued"),
    providerMessageId: text("provider_message_id"),
    errorMessage: text("error_message"),
    requestId: text("request_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    sentAt: timestamp("sent_at", { withTimezone: true }),
  },
  (t) => [
    index("idx_jobs_email_deliveries_status_created").on(t.status, t.createdAt),
    index("idx_jobs_email_deliveries_tenant_id").on(t.tenantId),
    check(
      "chk_jobs_email_deliveries_realm",
      sql`${t.authenticationRealm} IN ('PLATFORM', 'TENANT')`,
    ),
    check(
      "chk_jobs_email_deliveries_status",
      sql`${t.status} IN ('queued', 'processing', 'sent', 'failed')`,
    ),
  ],
);
