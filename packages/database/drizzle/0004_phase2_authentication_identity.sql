CREATE TABLE "identity"."account_invitations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"authentication_realm" text NOT NULL,
	"tenant_id" uuid,
	"company_id" uuid,
	"platform_membership_id" uuid,
	"tenant_membership_id" uuid,
	"company_membership_id" uuid,
	"intended_role_summary" text DEFAULT 'Member' NOT NULL,
	"invitation_token_hash" text NOT NULL,
	"invited_by" uuid,
	"expires_at" timestamp with time zone NOT NULL,
	"accepted_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_identity_invitations_realm" CHECK ("identity"."account_invitations"."authentication_realm" IN ('PLATFORM', 'TENANT')),
	CONSTRAINT "chk_identity_invitations_realm_binding" CHECK (
        ("identity"."account_invitations"."authentication_realm" = 'PLATFORM' AND "identity"."account_invitations"."platform_membership_id" IS NOT NULL AND "identity"."account_invitations"."tenant_id" IS NULL AND "identity"."account_invitations"."company_id" IS NULL AND "identity"."account_invitations"."tenant_membership_id" IS NULL AND "identity"."account_invitations"."company_membership_id" IS NULL)
        OR
        ("identity"."account_invitations"."authentication_realm" = 'TENANT' AND "identity"."account_invitations"."tenant_id" IS NOT NULL AND "identity"."account_invitations"."tenant_membership_id" IS NOT NULL AND "identity"."account_invitations"."platform_membership_id" IS NULL)
      )
);
--> statement-breakpoint
CREATE TABLE "identity"."authentication_challenges" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"authentication_realm" text NOT NULL,
	"tenant_id" uuid,
	"company_id" uuid,
	"challenge_type" text NOT NULL,
	"challenge_token_hash" text NOT NULL,
	"challenge_metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"consumed_at" timestamp with time zone,
	"attempt_count" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_identity_auth_challenges_realm" CHECK ("identity"."authentication_challenges"."authentication_realm" IN ('PLATFORM', 'TENANT')),
	CONSTRAINT "chk_identity_auth_challenges_type" CHECK ("identity"."authentication_challenges"."challenge_type" IN ('MFA_LOGIN', 'MFA_ENROLLMENT', 'TENANT_SELECTION', 'COMPANY_SELECTION', 'REAUTHENTICATION', 'ACCOUNT_ACTIVATION', 'PASSWORD_CHANGE_REQUIRED', 'TENANT_HANDOFF')),
	CONSTRAINT "chk_identity_auth_challenges_attempts" CHECK ("identity"."authentication_challenges"."attempt_count" >= 0)
);
--> statement-breakpoint
CREATE TABLE "identity"."authentication_policies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"policy_scope" text NOT NULL,
	"tenant_id" uuid,
	"mfa_required" boolean DEFAULT false NOT NULL,
	"mfa_required_for_admin_roles" boolean DEFAULT true NOT NULL,
	"session_idle_minutes" integer DEFAULT 30 NOT NULL,
	"session_absolute_hours" integer DEFAULT 12 NOT NULL,
	"reauth_minutes" integer DEFAULT 10 NOT NULL,
	"failed_login_threshold" integer DEFAULT 5 NOT NULL,
	"restriction_minutes" integer DEFAULT 15 NOT NULL,
	"min_password_length" integer DEFAULT 15 NOT NULL,
	"allow_email_login" boolean DEFAULT true NOT NULL,
	"allow_employee_id_login" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_identity_auth_policies_scope_type" CHECK ("identity"."authentication_policies"."policy_scope" IN ('PLATFORM', 'TENANT')),
	CONSTRAINT "chk_identity_auth_policies_scope_consistency" CHECK (("identity"."authentication_policies"."policy_scope" = 'PLATFORM' AND "identity"."authentication_policies"."tenant_id" IS NULL) OR ("identity"."authentication_policies"."policy_scope" = 'TENANT' AND "identity"."authentication_policies"."tenant_id" IS NOT NULL)),
	CONSTRAINT "chk_identity_auth_policies_min_pw" CHECK ("identity"."authentication_policies"."min_password_length" >= 15),
	CONSTRAINT "chk_identity_auth_policies_threshold" CHECK ("identity"."authentication_policies"."failed_login_threshold" >= 3),
	CONSTRAINT "chk_identity_auth_policies_idle" CHECK ("identity"."authentication_policies"."session_idle_minutes" BETWEEN 1 AND 1440)
);
--> statement-breakpoint
CREATE TABLE "identity"."employee_identifiers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"company_membership_id" uuid NOT NULL,
	"employee_code" text NOT NULL,
	"normalized_employee_code" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_identity_employee_identifiers_status" CHECK ("identity"."employee_identifiers"."status" IN ('active', 'inactive', 'suspended'))
);
--> statement-breakpoint
CREATE TABLE "identity"."login_attempts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid,
	"tenant_id" uuid,
	"authentication_realm" text NOT NULL,
	"identifier_reference" text NOT NULL,
	"network_reference" text NOT NULL,
	"browser_family" text DEFAULT 'Unknown' NOT NULL,
	"operating_system" text DEFAULT 'Unknown' NOT NULL,
	"device_label" text DEFAULT 'Web Browser' NOT NULL,
	"outcome" text NOT NULL,
	"failure_category" text,
	"request_id" text NOT NULL,
	"attempted_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_identity_login_attempts_realm" CHECK ("identity"."login_attempts"."authentication_realm" IN ('PLATFORM', 'TENANT')),
	CONSTRAINT "chk_identity_login_attempts_outcome" CHECK ("identity"."login_attempts"."outcome" IN ('success', 'failure', 'restricted'))
);
--> statement-breakpoint
CREATE TABLE "identity"."login_restrictions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"authentication_realm" text NOT NULL,
	"scope_type" text NOT NULL,
	"scope_key_hash" text NOT NULL,
	"user_id" uuid,
	"tenant_id" uuid,
	"failure_count" integer DEFAULT 0 NOT NULL,
	"window_started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	"restricted_until" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_identity_login_restrictions_realm" CHECK ("identity"."login_restrictions"."authentication_realm" IN ('PLATFORM', 'TENANT')),
	CONSTRAINT "chk_identity_login_restrictions_scope" CHECK ("identity"."login_restrictions"."scope_type" IN ('ACCOUNT', 'MFA', 'PASSWORD_RESET', 'INVITATION', 'REAUTHENTICATION', 'NETWORK')),
	CONSTRAINT "chk_identity_login_restrictions_count" CHECK ("identity"."login_restrictions"."failure_count" >= 0)
);
--> statement-breakpoint
CREATE TABLE "identity"."mfa_factors" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"authentication_realm" text NOT NULL,
	"factor_type" text DEFAULT 'TOTP' NOT NULL,
	"encrypted_secret" text NOT NULL,
	"encryption_key_version" text NOT NULL,
	"status" text DEFAULT 'PENDING' NOT NULL,
	"verified_at" timestamp with time zone,
	"last_used_at" timestamp with time zone,
	"last_accepted_time_step" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_identity_mfa_factors_realm" CHECK ("identity"."mfa_factors"."authentication_realm" IN ('PLATFORM', 'TENANT')),
	CONSTRAINT "chk_identity_mfa_factors_type" CHECK ("identity"."mfa_factors"."factor_type" IN ('TOTP')),
	CONSTRAINT "chk_identity_mfa_factors_status" CHECK ("identity"."mfa_factors"."status" IN ('PENDING', 'ACTIVE', 'REVOKED'))
);
--> statement-breakpoint
CREATE TABLE "identity"."mfa_recovery_codes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"authentication_realm" text NOT NULL,
	"code_hash" text NOT NULL,
	"consumed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_identity_mfa_recovery_realm" CHECK ("identity"."mfa_recovery_codes"."authentication_realm" IN ('PLATFORM', 'TENANT'))
);
--> statement-breakpoint
CREATE TABLE "identity"."password_reset_tokens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"authentication_realm" text NOT NULL,
	"token_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"consumed_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_identity_password_reset_realm" CHECK ("identity"."password_reset_tokens"."authentication_realm" IN ('PLATFORM', 'TENANT'))
);
--> statement-breakpoint
CREATE TABLE "identity"."security_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid,
	"authentication_realm" text NOT NULL,
	"tenant_id" uuid,
	"company_id" uuid,
	"event_type" text NOT NULL,
	"severity" text DEFAULT 'info' NOT NULL,
	"request_id" text NOT NULL,
	"safe_metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_identity_security_events_realm" CHECK ("identity"."security_events"."authentication_realm" IN ('PLATFORM', 'TENANT')),
	CONSTRAINT "chk_identity_security_events_severity" CHECK ("identity"."security_events"."severity" IN ('info', 'warning', 'high', 'critical'))
);
--> statement-breakpoint
CREATE TABLE "identity"."sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"authentication_realm" text NOT NULL,
	"tenant_id" uuid,
	"active_company_id" uuid,
	"platform_membership_id" uuid,
	"session_token_hash" text NOT NULL,
	"csrf_token_hash" text NOT NULL,
	"authentication_level" text DEFAULT 'PASSWORD_ONLY' NOT NULL,
	"credential_version" integer NOT NULL,
	"device_label" text DEFAULT 'Web Browser' NOT NULL,
	"browser_family" text DEFAULT 'Unknown' NOT NULL,
	"operating_system" text DEFAULT 'Unknown' NOT NULL,
	"network_reference" text DEFAULT 'unknown' NOT NULL,
	"authenticated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_reauthenticated_at" timestamp with time zone,
	"last_activity_at" timestamp with time zone DEFAULT now() NOT NULL,
	"idle_expires_at" timestamp with time zone NOT NULL,
	"absolute_expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	"revocation_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_identity_sessions_realm" CHECK ("identity"."sessions"."authentication_realm" IN ('PLATFORM', 'TENANT')),
	CONSTRAINT "chk_identity_sessions_level" CHECK ("identity"."sessions"."authentication_level" IN ('PASSWORD_ONLY', 'MFA_VERIFIED', 'REAUTHENTICATED')),
	CONSTRAINT "chk_identity_sessions_realm_scope" CHECK (
        ("identity"."sessions"."authentication_realm" = 'PLATFORM' AND "identity"."sessions"."tenant_id" IS NULL AND "identity"."sessions"."active_company_id" IS NULL AND "identity"."sessions"."platform_membership_id" IS NOT NULL)
        OR
        ("identity"."sessions"."authentication_realm" = 'TENANT' AND "identity"."sessions"."tenant_id" IS NOT NULL AND "identity"."sessions"."platform_membership_id" IS NULL)
      ),
	CONSTRAINT "chk_identity_sessions_expiry_order" CHECK ("identity"."sessions"."absolute_expires_at" >= "identity"."sessions"."authenticated_at")
);
--> statement-breakpoint
CREATE TABLE "identity"."user_credentials" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"authentication_realm" text NOT NULL,
	"password_hash" text NOT NULL,
	"password_changed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"must_change_password" boolean DEFAULT false NOT NULL,
	"credential_version" integer DEFAULT 1 NOT NULL,
	"last_login_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_identity_user_credentials_realm" CHECK ("identity"."user_credentials"."authentication_realm" IN ('PLATFORM', 'TENANT')),
	CONSTRAINT "chk_identity_user_credentials_version" CHECK ("identity"."user_credentials"."credential_version" >= 1)
);
--> statement-breakpoint
CREATE TABLE "jobs"."email_deliveries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid,
	"authentication_realm" text NOT NULL,
	"template_key" text NOT NULL,
	"recipient_hint" text NOT NULL,
	"encrypted_payload" text,
	"encryption_key_version" text NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"provider_message_id" text,
	"error_message" text,
	"request_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sent_at" timestamp with time zone,
	CONSTRAINT "chk_jobs_email_deliveries_realm" CHECK ("jobs"."email_deliveries"."authentication_realm" IN ('PLATFORM', 'TENANT')),
	CONSTRAINT "chk_jobs_email_deliveries_status" CHECK ("jobs"."email_deliveries"."status" IN ('queued', 'processing', 'sent', 'failed'))
);
--> statement-breakpoint
ALTER TABLE "platform"."platform_memberships" DROP CONSTRAINT "chk_platform_memberships_status";--> statement-breakpoint
ALTER TABLE "platform"."platform_memberships" ADD CONSTRAINT "uq_platform_memberships_id_user" UNIQUE("id","user_id");--> statement-breakpoint
ALTER TABLE "identity"."company_memberships" DROP CONSTRAINT "chk_identity_company_memberships_status";--> statement-breakpoint
ALTER TABLE "identity"."tenant_memberships" DROP CONSTRAINT "chk_identity_tenant_memberships_status";--> statement-breakpoint
ALTER TABLE "identity"."account_invitations" ADD CONSTRAINT "account_invitations_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "identity"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity"."account_invitations" ADD CONSTRAINT "account_invitations_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "platform"."tenants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity"."account_invitations" ADD CONSTRAINT "account_invitations_invited_by_users_id_fk" FOREIGN KEY ("invited_by") REFERENCES "identity"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity"."account_invitations" ADD CONSTRAINT "fk_identity_invitations_platform_membership" FOREIGN KEY ("platform_membership_id","user_id") REFERENCES "platform"."platform_memberships"("id","user_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity"."account_invitations" ADD CONSTRAINT "fk_identity_invitations_tenant_membership" FOREIGN KEY ("tenant_id","tenant_membership_id","user_id") REFERENCES "identity"."tenant_memberships"("tenant_id","id","user_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity"."account_invitations" ADD CONSTRAINT "fk_identity_invitations_company_membership" FOREIGN KEY ("tenant_id","company_id","company_membership_id") REFERENCES "identity"."company_memberships"("tenant_id","company_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity"."authentication_challenges" ADD CONSTRAINT "authentication_challenges_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "identity"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity"."authentication_challenges" ADD CONSTRAINT "authentication_challenges_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "platform"."tenants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity"."authentication_policies" ADD CONSTRAINT "authentication_policies_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "platform"."tenants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity"."employee_identifiers" ADD CONSTRAINT "employee_identifiers_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "platform"."tenants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity"."employee_identifiers" ADD CONSTRAINT "fk_identity_emp_id_tenant_company" FOREIGN KEY ("tenant_id","company_id") REFERENCES "core"."companies"("tenant_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity"."employee_identifiers" ADD CONSTRAINT "fk_identity_emp_id_cm" FOREIGN KEY ("tenant_id","company_id","company_membership_id") REFERENCES "identity"."company_memberships"("tenant_id","company_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity"."login_attempts" ADD CONSTRAINT "login_attempts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "identity"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity"."login_attempts" ADD CONSTRAINT "login_attempts_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "platform"."tenants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity"."login_restrictions" ADD CONSTRAINT "login_restrictions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "identity"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity"."login_restrictions" ADD CONSTRAINT "login_restrictions_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "platform"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity"."mfa_factors" ADD CONSTRAINT "mfa_factors_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "identity"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity"."mfa_recovery_codes" ADD CONSTRAINT "mfa_recovery_codes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "identity"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity"."password_reset_tokens" ADD CONSTRAINT "password_reset_tokens_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "identity"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity"."security_events" ADD CONSTRAINT "security_events_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "identity"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity"."security_events" ADD CONSTRAINT "security_events_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "platform"."tenants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity"."security_events" ADD CONSTRAINT "security_events_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "core"."companies"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity"."sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "identity"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity"."sessions" ADD CONSTRAINT "sessions_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "platform"."tenants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity"."sessions" ADD CONSTRAINT "fk_identity_sessions_tenant_company" FOREIGN KEY ("tenant_id","active_company_id") REFERENCES "core"."companies"("tenant_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity"."sessions" ADD CONSTRAINT "fk_identity_sessions_platform_membership" FOREIGN KEY ("platform_membership_id","user_id") REFERENCES "platform"."platform_memberships"("id","user_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity"."user_credentials" ADD CONSTRAINT "user_credentials_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "identity"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jobs"."email_deliveries" ADD CONSTRAINT "email_deliveries_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "platform"."tenants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uq_identity_account_invitations_token_hash" ON "identity"."account_invitations" USING btree ("invitation_token_hash");--> statement-breakpoint
CREATE INDEX "idx_identity_account_invitations_user_realm" ON "identity"."account_invitations" USING btree ("user_id","authentication_realm");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_identity_auth_challenges_token_hash" ON "identity"."authentication_challenges" USING btree ("challenge_token_hash");--> statement-breakpoint
CREATE INDEX "idx_identity_auth_challenges_user_realm_type" ON "identity"."authentication_challenges" USING btree ("user_id","authentication_realm","challenge_type");--> statement-breakpoint
CREATE INDEX "idx_identity_auth_challenges_expires_at" ON "identity"."authentication_challenges" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_identity_auth_policies_platform" ON "identity"."authentication_policies" USING btree ("policy_scope") WHERE "identity"."authentication_policies"."policy_scope" = 'PLATFORM';--> statement-breakpoint
CREATE UNIQUE INDEX "uq_identity_auth_policies_tenant" ON "identity"."authentication_policies" USING btree ("tenant_id") WHERE "identity"."authentication_policies"."tenant_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "uq_identity_employee_identifiers_company_code" ON "identity"."employee_identifiers" USING btree ("company_id","normalized_employee_code");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_identity_employee_identifiers_cm" ON "identity"."employee_identifiers" USING btree ("company_membership_id");--> statement-breakpoint
CREATE INDEX "idx_identity_employee_identifiers_tenant_code" ON "identity"."employee_identifiers" USING btree ("tenant_id","normalized_employee_code");--> statement-breakpoint
CREATE INDEX "idx_identity_login_attempts_user_realm_time" ON "identity"."login_attempts" USING btree ("user_id","authentication_realm","attempted_at");--> statement-breakpoint
CREATE INDEX "idx_identity_login_attempts_tenant_time" ON "identity"."login_attempts" USING btree ("tenant_id","attempted_at");--> statement-breakpoint
CREATE INDEX "idx_identity_login_attempts_time" ON "identity"."login_attempts" USING btree ("attempted_at");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_identity_login_restrictions_realm_scope_key" ON "identity"."login_restrictions" USING btree ("authentication_realm","scope_type","scope_key_hash");--> statement-breakpoint
CREATE INDEX "idx_identity_login_restrictions_until" ON "identity"."login_restrictions" USING btree ("restricted_until");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_identity_mfa_active_user_realm" ON "identity"."mfa_factors" USING btree ("user_id","authentication_realm") WHERE "identity"."mfa_factors"."status" = 'ACTIVE';--> statement-breakpoint
CREATE INDEX "idx_identity_mfa_factors_user_realm" ON "identity"."mfa_factors" USING btree ("user_id","authentication_realm","status");--> statement-breakpoint
CREATE INDEX "idx_identity_mfa_recovery_user_realm" ON "identity"."mfa_recovery_codes" USING btree ("user_id","authentication_realm","consumed_at");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_identity_password_reset_token_hash" ON "identity"."password_reset_tokens" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "idx_identity_password_reset_user_realm" ON "identity"."password_reset_tokens" USING btree ("user_id","authentication_realm","expires_at");--> statement-breakpoint
CREATE INDEX "idx_identity_security_events_user_realm_time" ON "identity"."security_events" USING btree ("user_id","authentication_realm","created_at");--> statement-breakpoint
CREATE INDEX "idx_identity_security_events_tenant_time" ON "identity"."security_events" USING btree ("tenant_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_identity_sessions_token_hash" ON "identity"."sessions" USING btree ("session_token_hash");--> statement-breakpoint
CREATE INDEX "idx_identity_sessions_user_realm_active" ON "identity"."sessions" USING btree ("user_id","authentication_realm","revoked_at");--> statement-breakpoint
CREATE INDEX "idx_identity_sessions_tenant_user" ON "identity"."sessions" USING btree ("tenant_id","user_id");--> statement-breakpoint
CREATE INDEX "idx_identity_sessions_expiry_cleanup" ON "identity"."sessions" USING btree ("idle_expires_at","absolute_expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_identity_user_credentials_user_realm" ON "identity"."user_credentials" USING btree ("user_id","authentication_realm");--> statement-breakpoint
CREATE INDEX "idx_jobs_email_deliveries_status_created" ON "jobs"."email_deliveries" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "idx_jobs_email_deliveries_tenant_id" ON "jobs"."email_deliveries" USING btree ("tenant_id");--> statement-breakpoint
ALTER TABLE "platform"."platform_memberships" ADD CONSTRAINT "chk_platform_memberships_status" CHECK ("platform"."platform_memberships"."status" IN ('invited', 'active', 'inactive', 'suspended', 'disabled'));--> statement-breakpoint
ALTER TABLE "identity"."company_memberships" ADD CONSTRAINT "chk_identity_company_memberships_status" CHECK ("identity"."company_memberships"."status" IN ('invited', 'active', 'inactive', 'suspended', 'disabled'));--> statement-breakpoint
ALTER TABLE "identity"."tenant_memberships" ADD CONSTRAINT "chk_identity_tenant_memberships_status" CHECK ("identity"."tenant_memberships"."status" IN ('invited', 'active', 'inactive', 'suspended', 'disabled'));