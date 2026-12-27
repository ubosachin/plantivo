-- ==============================================================================
-- Migration 0009: Phase 3 Platform Super Admin Console Schema Extensions
-- Additive only. Does not modify existing migrations 0000-0008.
-- ==============================================================================

ALTER TABLE "platform"."tenants"
  ADD COLUMN IF NOT EXISTS "country" text,
  ADD COLUMN IF NOT EXISTS "primary_contact_email" text,
  ADD COLUMN IF NOT EXISTS "primary_contact_phone" text,
  ADD COLUMN IF NOT EXISTS "suspended_by" uuid REFERENCES "identity"."users"("id") ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS "suspension_reference" text,
  ADD COLUMN IF NOT EXISTS "archived_by" uuid REFERENCES "identity"."users"("id") ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS "archive_reason" text,
  ADD COLUMN IF NOT EXISTS "version" integer NOT NULL DEFAULT 1;
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "platform"."tenant_status_history" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "platform"."tenants"("id") ON DELETE RESTRICT,
  "previous_status" text NOT NULL,
  "new_status" text NOT NULL,
  "reason" text NOT NULL,
  "reference_code" text,
  "actor_id" uuid REFERENCES "identity"."users"("id") ON DELETE RESTRICT,
  "request_id" text NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT "chk_platform_tsh_prev_status" CHECK ("previous_status" IN ('PROVISIONING', 'TRIAL', 'ACTIVE', 'SUSPENDED', 'ARCHIVED')),
  CONSTRAINT "chk_platform_tsh_new_status" CHECK ("new_status" IN ('PROVISIONING', 'TRIAL', 'ACTIVE', 'SUSPENDED', 'ARCHIVED'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_platform_tenant_status_history_tenant_time"
  ON "platform"."tenant_status_history" ("tenant_id", "created_at" DESC);
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "platform"."platform_notifications" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "category" text NOT NULL,
  "severity" text DEFAULT 'info' NOT NULL,
  "title" text NOT NULL,
  "message" text NOT NULL,
  "related_tenant_id" uuid REFERENCES "platform"."tenants"("id") ON DELETE SET NULL,
  "related_resource" text,
  "target_roles" text[] DEFAULT ARRAY['PLATFORM_OWNER', 'PLATFORM_ADMIN']::text[] NOT NULL,
  "deduplication_key" text,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT "chk_platform_notifications_severity" CHECK ("severity" IN ('info', 'warning', 'high', 'critical'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "uq_platform_notifications_dedup"
  ON "platform"."platform_notifications" ("deduplication_key")
  WHERE "deduplication_key" IS NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_platform_notifications_created"
  ON "platform"."platform_notifications" ("created_at" DESC);
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "platform"."platform_notification_recipients" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "notification_id" uuid NOT NULL REFERENCES "platform"."platform_notifications"("id") ON DELETE CASCADE,
  "platform_membership_id" uuid NOT NULL REFERENCES "platform"."platform_memberships"("id") ON DELETE CASCADE,
  "read_at" timestamptz,
  "created_at" timestamptz DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "uq_platform_notif_recipients_notif_member"
  ON "platform"."platform_notification_recipients" ("notification_id", "platform_membership_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_platform_notif_recipients_member"
  ON "platform"."platform_notification_recipients" ("platform_membership_id", "read_at");
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "platform"."platform_settings" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "setting_key" text NOT NULL,
  "setting_value" jsonb NOT NULL,
  "version" integer DEFAULT 1 NOT NULL,
  "updated_by" uuid REFERENCES "identity"."users"("id") ON DELETE RESTRICT,
  "updated_at" timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT "chk_platform_settings_version" CHECK ("version" >= 1)
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "uq_platform_settings_key"
  ON "platform"."platform_settings" ("setting_key");
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "platform"."platform_setting_history" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "setting_key" text NOT NULL,
  "previous_safe_value" jsonb,
  "new_safe_value" jsonb NOT NULL,
  "actor_id" uuid REFERENCES "identity"."users"("id") ON DELETE RESTRICT,
  "reason" text,
  "request_id" text NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_platform_setting_history_key_time"
  ON "platform"."platform_setting_history" ("setting_key", "created_at" DESC);
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "platform"."provisioning_operations" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "idempotency_reference" text NOT NULL,
  "request_fingerprint" text NOT NULL,
  "tenant_id" uuid REFERENCES "platform"."tenants"("id") ON DELETE RESTRICT,
  "status" text DEFAULT 'PENDING' NOT NULL,
  "initiated_by" uuid REFERENCES "identity"."users"("id") ON DELETE RESTRICT,
  "safe_failure_category" text,
  "response_summary" jsonb,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "completed_at" timestamptz,
  CONSTRAINT "chk_platform_provisioning_status" CHECK ("status" IN ('PENDING', 'COMPLETED', 'FAILED'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "uq_platform_provisioning_idempotency"
  ON "platform"."provisioning_operations" ("idempotency_reference");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_platform_provisioning_tenant"
  ON "platform"."provisioning_operations" ("tenant_id");
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "platform"."module_dependencies" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "module_id" uuid NOT NULL REFERENCES "platform"."modules"("id") ON DELETE CASCADE,
  "depends_on_module_id" uuid NOT NULL REFERENCES "platform"."modules"("id") ON DELETE CASCADE,
  "is_mandatory" boolean DEFAULT true NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT "chk_platform_module_dependencies_distinct" CHECK ("module_id" <> "depends_on_module_id")
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "uq_platform_module_dependencies_pair"
  ON "platform"."module_dependencies" ("module_id", "depends_on_module_id");
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "platform"."usage_snapshots" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "platform"."tenants"("id") ON DELETE RESTRICT,
  "resource_type" text NOT NULL,
  "quantity" bigint DEFAULT 0 NOT NULL,
  "snapshot_date" date NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT "chk_platform_usage_snapshots_qty" CHECK ("quantity" >= 0),
  CONSTRAINT "chk_platform_usage_snapshots_resource" CHECK ("resource_type" IN ('MAX_USERS', 'MAX_COMPANIES', 'MAX_PLANTS', 'MAX_WAREHOUSES', 'STORAGE_BYTES', 'MONTHLY_API_CALLS', 'MONTHLY_EXPORTS'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "uq_platform_usage_snapshots_tenant_resource_date"
  ON "platform"."usage_snapshots" ("tenant_id", "resource_type", "snapshot_date");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_platform_usage_snapshots_date"
  ON "platform"."usage_snapshots" ("snapshot_date" DESC);
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "platform"."platform_exports" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "report_code" text NOT NULL,
  "format" text NOT NULL,
  "filters" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "row_count" integer DEFAULT 0 NOT NULL,
  "storage_object_key" text NOT NULL,
  "requested_by_membership_id" uuid NOT NULL REFERENCES "platform"."platform_memberships"("id") ON DELETE RESTRICT,
  "requested_by_user_id" uuid NOT NULL REFERENCES "identity"."users"("id") ON DELETE RESTRICT,
  "request_id" text NOT NULL,
  "expires_at" timestamptz NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT "chk_platform_exports_format" CHECK ("format" IN ('csv', 'xlsx')),
  CONSTRAINT "chk_platform_exports_rows" CHECK ("row_count" >= 0)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_platform_exports_requested_by"
  ON "platform"."platform_exports" ("requested_by_membership_id", "created_at" DESC);
--> statement-breakpoint

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pgboss.queue WHERE name = 'platform-notifications') THEN
    PERFORM pgboss.create_queue('platform-notifications', '{"policy":"standard","partition":true,"retryLimit":3,"retryDelay":5}'::jsonb);
  END IF;
END
$$;
