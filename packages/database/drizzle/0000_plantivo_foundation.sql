CREATE SCHEMA "audit";
--> statement-breakpoint
CREATE SCHEMA "core";
--> statement-breakpoint
CREATE SCHEMA "identity";
--> statement-breakpoint
CREATE SCHEMA "jobs";
--> statement-breakpoint
CREATE SCHEMA "platform";
--> statement-breakpoint
CREATE TABLE "platform"."feature_flags" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"flag_key" text NOT NULL,
	"tenant_id" uuid,
	"enabled" boolean DEFAULT false NOT NULL,
	"description" text,
	"effective_from" timestamp with time zone DEFAULT now() NOT NULL,
	"effective_until" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uq_platform_feature_flags_key_tenant" UNIQUE NULLS NOT DISTINCT("flag_key","tenant_id"),
	CONSTRAINT "chk_platform_feature_flags_dates" CHECK ("platform"."feature_flags"."effective_until" IS NULL OR "platform"."feature_flags"."effective_until" > "platform"."feature_flags"."effective_from")
);
--> statement-breakpoint
CREATE TABLE "platform"."modules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"module_code" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"category" text NOT NULL,
	"is_core" boolean DEFAULT false NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "platform"."plan_modules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"plan_version_id" uuid NOT NULL,
	"module_id" uuid NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "platform"."plan_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"plan_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"effective_from" timestamp with time zone DEFAULT now() NOT NULL,
	"effective_until" timestamp with time zone,
	"status" text DEFAULT 'ACTIVE' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_platform_plan_versions_version" CHECK ("platform"."plan_versions"."version" >= 1),
	CONSTRAINT "chk_platform_plan_versions_status" CHECK ("platform"."plan_versions"."status" IN ('DRAFT', 'ACTIVE', 'RETIRED')),
	CONSTRAINT "chk_platform_plan_versions_dates" CHECK ("platform"."plan_versions"."effective_until" IS NULL OR "platform"."plan_versions"."effective_until" > "platform"."plan_versions"."effective_from")
);
--> statement-breakpoint
CREATE TABLE "platform"."plans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"plan_code" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"status" text DEFAULT 'ACTIVE' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_platform_plans_status" CHECK ("platform"."plans"."status" IN ('ACTIVE', 'DEPRECATED', 'ARCHIVED'))
);
--> statement-breakpoint
CREATE TABLE "platform"."platform_memberships" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"platform_role" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"valid_from" timestamp with time zone DEFAULT now() NOT NULL,
	"valid_until" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_platform_memberships_role" CHECK ("platform"."platform_memberships"."platform_role" IN ('PLATFORM_OWNER', 'PLATFORM_ADMIN', 'PLATFORM_SUPPORT', 'PLATFORM_BILLING', 'PLATFORM_AUDITOR')),
	CONSTRAINT "chk_platform_memberships_status" CHECK ("platform"."platform_memberships"."status" IN ('active', 'inactive', 'suspended')),
	CONSTRAINT "chk_platform_memberships_dates" CHECK ("platform"."platform_memberships"."valid_until" IS NULL OR "platform"."platform_memberships"."valid_until" > "platform"."platform_memberships"."valid_from")
);
--> statement-breakpoint
CREATE TABLE "platform"."subscriptions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"plan_version_id" uuid NOT NULL,
	"subscription_status" text NOT NULL,
	"billing_cycle" text DEFAULT 'ANNUAL' NOT NULL,
	"starts_at" timestamp with time zone DEFAULT now() NOT NULL,
	"trial_ends_at" timestamp with time zone,
	"current_period_start" timestamp with time zone DEFAULT now() NOT NULL,
	"current_period_end" timestamp with time zone NOT NULL,
	"grace_period_ends_at" timestamp with time zone,
	"cancel_at_period_end" boolean DEFAULT false NOT NULL,
	"cancelled_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_platform_subscriptions_status" CHECK ("platform"."subscriptions"."subscription_status" IN ('TRIALING', 'ACTIVE', 'PAST_DUE', 'GRACE_PERIOD', 'SUSPENDED', 'CANCELLED', 'EXPIRED')),
	CONSTRAINT "chk_platform_subscriptions_billing_cycle" CHECK ("platform"."subscriptions"."billing_cycle" IN ('MONTHLY', 'ANNUAL', 'CUSTOM')),
	CONSTRAINT "chk_platform_subscriptions_period" CHECK ("platform"."subscriptions"."current_period_end" > "platform"."subscriptions"."current_period_start"),
	CONSTRAINT "chk_platform_subscriptions_grace" CHECK ("platform"."subscriptions"."grace_period_ends_at" IS NULL OR "platform"."subscriptions"."grace_period_ends_at" >= "platform"."subscriptions"."current_period_end")
);
--> statement-breakpoint
CREATE TABLE "platform"."tenant_branding" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"display_name" text NOT NULL,
	"logo_object_key" text,
	"favicon_object_key" text,
	"primary_color" text DEFAULT '#123B36' NOT NULL,
	"secondary_color" text DEFAULT '#0C302C' NOT NULL,
	"accent_color" text DEFAULT '#14B88A' NOT NULL,
	"login_image_object_key" text,
	"support_email" text,
	"support_phone" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_platform_tenant_branding_primary_color" CHECK ("platform"."tenant_branding"."primary_color" ~ '^#[0-9A-Fa-f]{6}$'),
	CONSTRAINT "chk_platform_tenant_branding_secondary_color" CHECK ("platform"."tenant_branding"."secondary_color" ~ '^#[0-9A-Fa-f]{6}$'),
	CONSTRAINT "chk_platform_tenant_branding_accent_color" CHECK ("platform"."tenant_branding"."accent_color" ~ '^#[0-9A-Fa-f]{6}$')
);
--> statement-breakpoint
CREATE TABLE "platform"."tenant_domains" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"hostname" text NOT NULL,
	"domain_type" text NOT NULL,
	"verification_status" text DEFAULT 'PENDING' NOT NULL,
	"verified_at" timestamp with time zone,
	"is_primary" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_platform_tenant_domains_type" CHECK ("platform"."tenant_domains"."domain_type" IN ('SUBDOMAIN', 'CUSTOM_DOMAIN')),
	CONSTRAINT "chk_platform_tenant_domains_verification_status" CHECK ("platform"."tenant_domains"."verification_status" IN ('PENDING', 'VERIFIED', 'FAILED', 'REVOKED'))
);
--> statement-breakpoint
CREATE TABLE "platform"."tenant_entitlements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"module_id" uuid NOT NULL,
	"entitlement_type" text NOT NULL,
	"effective_from" timestamp with time zone DEFAULT now() NOT NULL,
	"effective_until" timestamp with time zone,
	"reason" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_platform_tenant_entitlements_type" CHECK ("platform"."tenant_entitlements"."entitlement_type" IN ('ENABLE', 'DISABLE')),
	CONSTRAINT "chk_platform_tenant_entitlements_dates" CHECK ("platform"."tenant_entitlements"."effective_until" IS NULL OR "platform"."tenant_entitlements"."effective_until" > "platform"."tenant_entitlements"."effective_from")
);
--> statement-breakpoint
CREATE TABLE "platform"."tenants" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_code" text NOT NULL,
	"slug" text NOT NULL,
	"display_name" text NOT NULL,
	"legal_name" text,
	"industry" text NOT NULL,
	"status" text DEFAULT 'PROVISIONING' NOT NULL,
	"default_timezone" text DEFAULT 'Asia/Kolkata' NOT NULL,
	"default_currency" text DEFAULT 'INR' NOT NULL,
	"default_language" text DEFAULT 'en' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"suspended_at" timestamp with time zone,
	"suspension_reason" text,
	"archived_at" timestamp with time zone,
	CONSTRAINT "chk_platform_tenants_status" CHECK ("platform"."tenants"."status" IN ('PROVISIONING', 'TRIAL', 'ACTIVE', 'SUSPENDED', 'ARCHIVED'))
);
--> statement-breakpoint
CREATE TABLE "platform"."usage_limits" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"plan_version_id" uuid,
	"tenant_id" uuid,
	"resource_type" text NOT NULL,
	"unit" text NOT NULL,
	"limit_value" bigint,
	"is_unlimited" boolean DEFAULT false NOT NULL,
	"reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_platform_usage_limits_owner" CHECK (("platform"."usage_limits"."plan_version_id" IS NOT NULL AND "platform"."usage_limits"."tenant_id" IS NULL) OR ("platform"."usage_limits"."plan_version_id" IS NULL AND "platform"."usage_limits"."tenant_id" IS NOT NULL)),
	CONSTRAINT "chk_platform_usage_limits_resource_type" CHECK ("platform"."usage_limits"."resource_type" IN ('MAX_USERS', 'MAX_COMPANIES', 'MAX_PLANTS', 'MAX_WAREHOUSES', 'STORAGE_BYTES', 'MONTHLY_API_CALLS', 'MONTHLY_EXPORTS')),
	CONSTRAINT "chk_platform_usage_limits_unit" CHECK ("platform"."usage_limits"."unit" IN ('COUNT', 'BYTES', 'REQUESTS', 'EXPORTS')),
	CONSTRAINT "chk_platform_usage_limits_value" CHECK (("platform"."usage_limits"."is_unlimited" = true AND "platform"."usage_limits"."limit_value" IS NULL) OR ("platform"."usage_limits"."is_unlimited" = false AND "platform"."usage_limits"."limit_value" IS NOT NULL AND "platform"."usage_limits"."limit_value" >= 0))
);
--> statement-breakpoint
CREATE TABLE "platform"."usage_records" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"resource_type" text NOT NULL,
	"measurement_period" text NOT NULL,
	"quantity" bigint DEFAULT 0 NOT NULL,
	"idempotency_reference" text,
	"last_calculated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_platform_usage_records_quantity" CHECK ("platform"."usage_records"."quantity" >= 0),
	CONSTRAINT "chk_platform_usage_records_resource_type" CHECK ("platform"."usage_records"."resource_type" IN ('MAX_USERS', 'MAX_COMPANIES', 'MAX_PLANTS', 'MAX_WAREHOUSES', 'STORAGE_BYTES', 'MONTHLY_API_CALLS', 'MONTHLY_EXPORTS'))
);
--> statement-breakpoint
CREATE TABLE "core"."branches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"branch_code" text NOT NULL,
	"name" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uq_core_branches_tenant_company_id" UNIQUE("tenant_id","company_id","id"),
	CONSTRAINT "chk_core_branches_status" CHECK ("core"."branches"."status" IN ('active', 'inactive'))
);
--> statement-breakpoint
CREATE TABLE "core"."companies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"company_code" text NOT NULL,
	"legal_name" text NOT NULL,
	"display_name" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uq_core_companies_tenant_id_id" UNIQUE("tenant_id","id"),
	CONSTRAINT "chk_core_companies_status" CHECK ("core"."companies"."status" IN ('active', 'inactive'))
);
--> statement-breakpoint
CREATE TABLE "core"."departments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"department_code" text NOT NULL,
	"name" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uq_core_departments_tenant_company_id" UNIQUE("tenant_id","company_id","id"),
	CONSTRAINT "chk_core_departments_status" CHECK ("core"."departments"."status" IN ('active', 'inactive'))
);
--> statement-breakpoint
CREATE TABLE "core"."plants" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"branch_id" uuid,
	"plant_code" text NOT NULL,
	"name" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uq_core_plants_tenant_company_id" UNIQUE("tenant_id","company_id","id"),
	CONSTRAINT "chk_core_plants_status" CHECK ("core"."plants"."status" IN ('active', 'inactive'))
);
--> statement-breakpoint
CREATE TABLE "core"."system_settings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"company_id" uuid,
	"setting_key" text NOT NULL,
	"setting_value" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uq_core_system_settings_tenant_company_key" UNIQUE NULLS NOT DISTINCT("tenant_id","company_id","setting_key")
);
--> statement-breakpoint
CREATE TABLE "core"."warehouses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"plant_id" uuid,
	"warehouse_code" text NOT NULL,
	"name" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uq_core_warehouses_tenant_company_id" UNIQUE("tenant_id","company_id","id"),
	CONSTRAINT "chk_core_warehouses_status" CHECK ("core"."warehouses"."status" IN ('active', 'inactive'))
);
--> statement-breakpoint
CREATE TABLE "identity"."company_memberships" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"tenant_membership_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uq_identity_company_memberships_tenant_company_id" UNIQUE("tenant_id","company_id","id"),
	CONSTRAINT "chk_identity_company_memberships_status" CHECK ("identity"."company_memberships"."status" IN ('active', 'inactive', 'suspended'))
);
--> statement-breakpoint
CREATE TABLE "identity"."permissions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"permission_code" text NOT NULL,
	"module" text NOT NULL,
	"action" text NOT NULL,
	"description" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "identity"."role_permissions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"role_id" uuid NOT NULL,
	"permission_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "identity"."roles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"company_id" uuid,
	"role_code" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uq_identity_roles_tenant_id" UNIQUE("tenant_id","id"),
	CONSTRAINT "uq_identity_roles_tenant_company_code" UNIQUE NULLS NOT DISTINCT("tenant_id","company_id","role_code"),
	CONSTRAINT "chk_identity_roles_status" CHECK ("identity"."roles"."status" IN ('active', 'inactive'))
);
--> statement-breakpoint
CREATE TABLE "identity"."tenant_memberships" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"membership_type" text DEFAULT 'MEMBER' NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uq_identity_tenant_memberships_tenant_id" UNIQUE("tenant_id","id"),
	CONSTRAINT "uq_identity_tenant_memberships_tenant_id_user" UNIQUE("tenant_id","id","user_id"),
	CONSTRAINT "chk_identity_tenant_memberships_type" CHECK ("identity"."tenant_memberships"."membership_type" IN ('MEMBER', 'ADMIN', 'OWNER')),
	CONSTRAINT "chk_identity_tenant_memberships_status" CHECK ("identity"."tenant_memberships"."status" IN ('active', 'inactive', 'suspended'))
);
--> statement-breakpoint
CREATE TABLE "identity"."user_role_assignments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"tenant_membership_id" uuid NOT NULL,
	"role_id" uuid NOT NULL,
	"scope_type" text NOT NULL,
	"company_id" uuid,
	"branch_id" uuid,
	"plant_id" uuid,
	"warehouse_id" uuid,
	"department_id" uuid,
	"project_id" uuid,
	"valid_from" timestamp with time zone DEFAULT now() NOT NULL,
	"valid_until" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_identity_ura_scope_type" CHECK ("identity"."user_role_assignments"."scope_type" IN ('TENANT', 'COMPANY', 'BRANCH', 'PLANT', 'WAREHOUSE', 'DEPARTMENT', 'PROJECT')),
	CONSTRAINT "chk_identity_ura_scope_consistency" CHECK (
        ("identity"."user_role_assignments"."scope_type" = 'TENANT' AND "identity"."user_role_assignments"."company_id" IS NULL AND "identity"."user_role_assignments"."plant_id" IS NULL) OR
        ("identity"."user_role_assignments"."scope_type" = 'COMPANY' AND "identity"."user_role_assignments"."company_id" IS NOT NULL) OR
        ("identity"."user_role_assignments"."scope_type" = 'BRANCH' AND "identity"."user_role_assignments"."company_id" IS NOT NULL AND "identity"."user_role_assignments"."branch_id" IS NOT NULL) OR
        ("identity"."user_role_assignments"."scope_type" = 'PLANT' AND "identity"."user_role_assignments"."company_id" IS NOT NULL AND "identity"."user_role_assignments"."plant_id" IS NOT NULL) OR
        ("identity"."user_role_assignments"."scope_type" = 'WAREHOUSE' AND "identity"."user_role_assignments"."company_id" IS NOT NULL AND "identity"."user_role_assignments"."warehouse_id" IS NOT NULL) OR
        ("identity"."user_role_assignments"."scope_type" = 'DEPARTMENT' AND "identity"."user_role_assignments"."company_id" IS NOT NULL AND "identity"."user_role_assignments"."department_id" IS NOT NULL) OR
        ("identity"."user_role_assignments"."scope_type" = 'PROJECT' AND "identity"."user_role_assignments"."company_id" IS NOT NULL AND "identity"."user_role_assignments"."project_id" IS NOT NULL)
      ),
	CONSTRAINT "chk_identity_ura_validity_period" CHECK ("identity"."user_role_assignments"."valid_until" IS NULL OR "identity"."user_role_assignments"."valid_until" > "identity"."user_role_assignments"."valid_from")
);
--> statement-breakpoint
CREATE TABLE "identity"."users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"normalized_email" text NOT NULL,
	"display_name" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_identity_users_status" CHECK ("identity"."users"."status" IN ('invited', 'active', 'inactive', 'suspended', 'disabled'))
);
--> statement-breakpoint
CREATE TABLE "audit"."platform_audit_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"target_tenant_id" uuid,
	"actor_user_id" uuid,
	"actor_type" text NOT NULL,
	"event_type" text NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" text NOT NULL,
	"request_id" text NOT NULL,
	"outcome" text NOT NULL,
	"safe_metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_audit_platform_logs_actor_type" CHECK ("audit"."platform_audit_logs"."actor_type" IN ('PLATFORM_ADMIN', 'SYSTEM', 'WORKER')),
	CONSTRAINT "chk_audit_platform_logs_outcome" CHECK ("audit"."platform_audit_logs"."outcome" IN ('success', 'denied', 'failure'))
);
--> statement-breakpoint
CREATE TABLE "audit"."tenant_audit_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"company_id" uuid,
	"actor_user_id" uuid,
	"actor_type" text NOT NULL,
	"event_type" text NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" text NOT NULL,
	"request_id" text NOT NULL,
	"outcome" text NOT NULL,
	"safe_metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_audit_tenant_logs_actor_type" CHECK ("audit"."tenant_audit_logs"."actor_type" IN ('TENANT_USER', 'SYSTEM', 'WORKER')),
	CONSTRAINT "chk_audit_tenant_logs_outcome" CHECK ("audit"."tenant_audit_logs"."outcome" IN ('success', 'denied', 'failure'))
);
--> statement-breakpoint
CREATE TABLE "jobs"."verification_executions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid,
	"idempotency_key" text NOT NULL,
	"job_id" text NOT NULL,
	"note" text,
	"status" text DEFAULT 'completed' NOT NULL,
	"executed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_jobs_verification_status" CHECK ("jobs"."verification_executions"."status" IN ('completed', 'failed'))
);
--> statement-breakpoint
CREATE TABLE "jobs"."worker_heartbeats" (
	"worker_id" text PRIMARY KEY NOT NULL,
	"worker_type" text NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"status" text DEFAULT 'running' NOT NULL,
	CONSTRAINT "chk_jobs_worker_heartbeats_status" CHECK ("jobs"."worker_heartbeats"."status" IN ('running', 'stopping', 'stopped', 'error'))
);
--> statement-breakpoint
ALTER TABLE "platform"."feature_flags" ADD CONSTRAINT "feature_flags_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "platform"."tenants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "platform"."plan_modules" ADD CONSTRAINT "plan_modules_plan_version_id_plan_versions_id_fk" FOREIGN KEY ("plan_version_id") REFERENCES "platform"."plan_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "platform"."plan_modules" ADD CONSTRAINT "plan_modules_module_id_modules_id_fk" FOREIGN KEY ("module_id") REFERENCES "platform"."modules"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "platform"."plan_versions" ADD CONSTRAINT "plan_versions_plan_id_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "platform"."plans"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "platform"."platform_memberships" ADD CONSTRAINT "platform_memberships_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "identity"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "platform"."subscriptions" ADD CONSTRAINT "subscriptions_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "platform"."tenants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "platform"."subscriptions" ADD CONSTRAINT "subscriptions_plan_version_id_plan_versions_id_fk" FOREIGN KEY ("plan_version_id") REFERENCES "platform"."plan_versions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "platform"."tenant_branding" ADD CONSTRAINT "tenant_branding_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "platform"."tenants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "platform"."tenant_domains" ADD CONSTRAINT "tenant_domains_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "platform"."tenants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "platform"."tenant_entitlements" ADD CONSTRAINT "tenant_entitlements_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "platform"."tenants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "platform"."tenant_entitlements" ADD CONSTRAINT "tenant_entitlements_module_id_modules_id_fk" FOREIGN KEY ("module_id") REFERENCES "platform"."modules"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "platform"."usage_limits" ADD CONSTRAINT "usage_limits_plan_version_id_plan_versions_id_fk" FOREIGN KEY ("plan_version_id") REFERENCES "platform"."plan_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "platform"."usage_limits" ADD CONSTRAINT "usage_limits_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "platform"."tenants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "platform"."usage_records" ADD CONSTRAINT "usage_records_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "platform"."tenants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core"."branches" ADD CONSTRAINT "branches_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "platform"."tenants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core"."branches" ADD CONSTRAINT "fk_core_branches_tenant_company" FOREIGN KEY ("tenant_id","company_id") REFERENCES "core"."companies"("tenant_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core"."companies" ADD CONSTRAINT "companies_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "platform"."tenants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core"."departments" ADD CONSTRAINT "departments_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "platform"."tenants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core"."departments" ADD CONSTRAINT "fk_core_departments_tenant_company" FOREIGN KEY ("tenant_id","company_id") REFERENCES "core"."companies"("tenant_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core"."plants" ADD CONSTRAINT "plants_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "platform"."tenants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core"."plants" ADD CONSTRAINT "fk_core_plants_tenant_company" FOREIGN KEY ("tenant_id","company_id") REFERENCES "core"."companies"("tenant_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core"."plants" ADD CONSTRAINT "fk_core_plants_tenant_company_branch" FOREIGN KEY ("tenant_id","company_id","branch_id") REFERENCES "core"."branches"("tenant_id","company_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core"."system_settings" ADD CONSTRAINT "system_settings_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "platform"."tenants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core"."system_settings" ADD CONSTRAINT "fk_core_system_settings_tenant_company" FOREIGN KEY ("tenant_id","company_id") REFERENCES "core"."companies"("tenant_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core"."warehouses" ADD CONSTRAINT "warehouses_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "platform"."tenants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core"."warehouses" ADD CONSTRAINT "fk_core_warehouses_tenant_company" FOREIGN KEY ("tenant_id","company_id") REFERENCES "core"."companies"("tenant_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core"."warehouses" ADD CONSTRAINT "fk_core_warehouses_tenant_company_plant" FOREIGN KEY ("tenant_id","company_id","plant_id") REFERENCES "core"."plants"("tenant_id","company_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity"."company_memberships" ADD CONSTRAINT "company_memberships_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "platform"."tenants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity"."company_memberships" ADD CONSTRAINT "fk_identity_cm_tenant_company" FOREIGN KEY ("tenant_id","company_id") REFERENCES "core"."companies"("tenant_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity"."company_memberships" ADD CONSTRAINT "fk_identity_cm_tenant_membership_user" FOREIGN KEY ("tenant_id","tenant_membership_id","user_id") REFERENCES "identity"."tenant_memberships"("tenant_id","id","user_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity"."role_permissions" ADD CONSTRAINT "role_permissions_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "platform"."tenants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity"."role_permissions" ADD CONSTRAINT "role_permissions_permission_id_permissions_id_fk" FOREIGN KEY ("permission_id") REFERENCES "identity"."permissions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity"."role_permissions" ADD CONSTRAINT "fk_identity_rp_tenant_role" FOREIGN KEY ("tenant_id","role_id") REFERENCES "identity"."roles"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity"."roles" ADD CONSTRAINT "roles_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "platform"."tenants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity"."roles" ADD CONSTRAINT "fk_identity_roles_tenant_company" FOREIGN KEY ("tenant_id","company_id") REFERENCES "core"."companies"("tenant_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity"."tenant_memberships" ADD CONSTRAINT "tenant_memberships_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "platform"."tenants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity"."tenant_memberships" ADD CONSTRAINT "tenant_memberships_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "identity"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity"."user_role_assignments" ADD CONSTRAINT "user_role_assignments_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "platform"."tenants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity"."user_role_assignments" ADD CONSTRAINT "fk_identity_ura_tenant_membership" FOREIGN KEY ("tenant_id","tenant_membership_id") REFERENCES "identity"."tenant_memberships"("tenant_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity"."user_role_assignments" ADD CONSTRAINT "fk_identity_ura_tenant_role" FOREIGN KEY ("tenant_id","role_id") REFERENCES "identity"."roles"("tenant_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity"."user_role_assignments" ADD CONSTRAINT "fk_identity_ura_tenant_company" FOREIGN KEY ("tenant_id","company_id") REFERENCES "core"."companies"("tenant_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity"."user_role_assignments" ADD CONSTRAINT "fk_identity_ura_tenant_company_branch" FOREIGN KEY ("tenant_id","company_id","branch_id") REFERENCES "core"."branches"("tenant_id","company_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity"."user_role_assignments" ADD CONSTRAINT "fk_identity_ura_tenant_company_plant" FOREIGN KEY ("tenant_id","company_id","plant_id") REFERENCES "core"."plants"("tenant_id","company_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity"."user_role_assignments" ADD CONSTRAINT "fk_identity_ura_tenant_company_warehouse" FOREIGN KEY ("tenant_id","company_id","warehouse_id") REFERENCES "core"."warehouses"("tenant_id","company_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity"."user_role_assignments" ADD CONSTRAINT "fk_identity_ura_tenant_company_department" FOREIGN KEY ("tenant_id","company_id","department_id") REFERENCES "core"."departments"("tenant_id","company_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit"."platform_audit_logs" ADD CONSTRAINT "platform_audit_logs_target_tenant_id_tenants_id_fk" FOREIGN KEY ("target_tenant_id") REFERENCES "platform"."tenants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit"."platform_audit_logs" ADD CONSTRAINT "platform_audit_logs_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "identity"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit"."tenant_audit_logs" ADD CONSTRAINT "tenant_audit_logs_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "platform"."tenants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit"."tenant_audit_logs" ADD CONSTRAINT "tenant_audit_logs_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "core"."companies"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit"."tenant_audit_logs" ADD CONSTRAINT "tenant_audit_logs_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "identity"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jobs"."verification_executions" ADD CONSTRAINT "verification_executions_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "platform"."tenants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uq_platform_modules_code" ON "platform"."modules" USING btree ("module_code");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_platform_plan_modules_version_module" ON "platform"."plan_modules" USING btree ("plan_version_id","module_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_platform_plan_versions_plan_version" ON "platform"."plan_versions" USING btree ("plan_id","version");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_platform_plans_code" ON "platform"."plans" USING btree ("plan_code");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_platform_memberships_user_role" ON "platform"."platform_memberships" USING btree ("user_id","platform_role");--> statement-breakpoint
CREATE INDEX "idx_platform_subscriptions_tenant_id" ON "platform"."subscriptions" USING btree ("tenant_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_platform_subscriptions_active_base" ON "platform"."subscriptions" USING btree ("tenant_id") WHERE "platform"."subscriptions"."subscription_status" IN ('TRIALING', 'ACTIVE', 'PAST_DUE', 'GRACE_PERIOD');--> statement-breakpoint
CREATE UNIQUE INDEX "uq_platform_tenant_branding_tenant_id" ON "platform"."tenant_branding" USING btree ("tenant_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_platform_tenant_domains_hostname" ON "platform"."tenant_domains" USING btree ("hostname");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_platform_tenant_domains_one_primary" ON "platform"."tenant_domains" USING btree ("tenant_id") WHERE "platform"."tenant_domains"."is_primary" = true;--> statement-breakpoint
CREATE INDEX "idx_platform_tenant_domains_tenant_id" ON "platform"."tenant_domains" USING btree ("tenant_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_platform_tenant_entitlements_tenant_module" ON "platform"."tenant_entitlements" USING btree ("tenant_id","module_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_platform_tenants_code" ON "platform"."tenants" USING btree ("tenant_code");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_platform_tenants_slug" ON "platform"."tenants" USING btree ("slug");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_platform_usage_limits_plan_resource" ON "platform"."usage_limits" USING btree ("plan_version_id","resource_type") WHERE "platform"."usage_limits"."plan_version_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "uq_platform_usage_limits_tenant_resource" ON "platform"."usage_limits" USING btree ("tenant_id","resource_type") WHERE "platform"."usage_limits"."tenant_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "uq_platform_usage_records_tenant_resource_period" ON "platform"."usage_records" USING btree ("tenant_id","resource_type","measurement_period");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_platform_usage_records_idempotency" ON "platform"."usage_records" USING btree ("tenant_id","idempotency_reference") WHERE "platform"."usage_records"."idempotency_reference" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "uq_core_branches_company_code" ON "core"."branches" USING btree ("company_id","branch_code");--> statement-breakpoint
CREATE INDEX "idx_core_branches_tenant_company" ON "core"."branches" USING btree ("tenant_id","company_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_core_companies_tenant_code" ON "core"."companies" USING btree ("tenant_id","company_code");--> statement-breakpoint
CREATE INDEX "idx_core_companies_tenant_id" ON "core"."companies" USING btree ("tenant_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_core_departments_company_code" ON "core"."departments" USING btree ("company_id","department_code");--> statement-breakpoint
CREATE INDEX "idx_core_departments_tenant_company" ON "core"."departments" USING btree ("tenant_id","company_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_core_plants_company_code" ON "core"."plants" USING btree ("company_id","plant_code");--> statement-breakpoint
CREATE INDEX "idx_core_plants_tenant_company" ON "core"."plants" USING btree ("tenant_id","company_id");--> statement-breakpoint
CREATE INDEX "idx_core_system_settings_tenant_company" ON "core"."system_settings" USING btree ("tenant_id","company_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_core_warehouses_company_code" ON "core"."warehouses" USING btree ("company_id","warehouse_code");--> statement-breakpoint
CREATE INDEX "idx_core_warehouses_tenant_company" ON "core"."warehouses" USING btree ("tenant_id","company_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_identity_company_memberships_company_user" ON "identity"."company_memberships" USING btree ("company_id","user_id");--> statement-breakpoint
CREATE INDEX "idx_identity_company_memberships_tenant_user" ON "identity"."company_memberships" USING btree ("tenant_id","user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_identity_permissions_code" ON "identity"."permissions" USING btree ("permission_code");--> statement-breakpoint
CREATE INDEX "idx_identity_permissions_module" ON "identity"."permissions" USING btree ("module");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_identity_role_permissions_role_perm" ON "identity"."role_permissions" USING btree ("role_id","permission_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_identity_tenant_memberships_tenant_user" ON "identity"."tenant_memberships" USING btree ("tenant_id","user_id");--> statement-breakpoint
CREATE INDEX "idx_identity_tenant_memberships_user_id" ON "identity"."tenant_memberships" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "idx_identity_ura_tenant_membership" ON "identity"."user_role_assignments" USING btree ("tenant_id","tenant_membership_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_identity_users_normalized_email" ON "identity"."users" USING btree ("normalized_email");--> statement-breakpoint
CREATE INDEX "idx_audit_platform_logs_tenant_time" ON "audit"."platform_audit_logs" USING btree ("target_tenant_id","created_at");--> statement-breakpoint
CREATE INDEX "idx_audit_platform_logs_request_id" ON "audit"."platform_audit_logs" USING btree ("request_id");--> statement-breakpoint
CREATE INDEX "idx_audit_tenant_logs_tenant_time" ON "audit"."tenant_audit_logs" USING btree ("tenant_id","created_at");--> statement-breakpoint
CREATE INDEX "idx_audit_tenant_logs_company_time" ON "audit"."tenant_audit_logs" USING btree ("company_id","created_at");--> statement-breakpoint
CREATE INDEX "idx_audit_tenant_logs_request_id" ON "audit"."tenant_audit_logs" USING btree ("request_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_jobs_verification_idempotency_key" ON "jobs"."verification_executions" USING btree ("idempotency_key");--> statement-breakpoint
CREATE INDEX "idx_jobs_verification_tenant_id" ON "jobs"."verification_executions" USING btree ("tenant_id");