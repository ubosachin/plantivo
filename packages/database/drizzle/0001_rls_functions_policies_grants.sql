-- ==============================================================================
-- Migration 0001: RLS Context Functions, Tenant/Company RLS Policies,
-- Controlled Hostname Resolution Functions, and Least-Privilege Role Grants
-- ==============================================================================

-- 1. Safe Transaction-Local Context Helper Functions (Fail-Closed on Invalid/Missing Values)
CREATE OR REPLACE FUNCTION core.current_tenant_id()
RETURNS uuid
LANGUAGE sql
STABLE
AS $$
  SELECT CASE
    WHEN current_setting('app.current_tenant_id', true) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      THEN current_setting('app.current_tenant_id', true)::uuid
    ELSE NULL::uuid
  END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION core.current_company_id()
RETURNS uuid
LANGUAGE sql
STABLE
AS $$
  SELECT CASE
    WHEN current_setting('app.current_company_id', true) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      THEN current_setting('app.current_company_id', true)::uuid
    ELSE NULL::uuid
  END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION core.current_user_id()
RETURNS uuid
LANGUAGE sql
STABLE
AS $$
  SELECT CASE
    WHEN current_setting('app.current_user_id', true) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      THEN current_setting('app.current_user_id', true)::uuid
    ELSE NULL::uuid
  END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION core.current_plant_id()
RETURNS uuid
LANGUAGE sql
STABLE
AS $$
  SELECT CASE
    WHEN current_setting('app.current_plant_id', true) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      THEN current_setting('app.current_plant_id', true)::uuid
    ELSE NULL::uuid
  END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION core.is_tenant_wide_scope()
RETURNS boolean
LANGUAGE sql
STABLE
AS $$
  SELECT COALESCE(current_setting('app.current_scope_level', true) = 'TENANT', false);
$$;
--> statement-breakpoint

-- 2. Controlled Narrow SECURITY DEFINER Functions for Hostname Resolution
CREATE OR REPLACE FUNCTION platform.resolve_tenant_by_hostname(p_hostname text)
RETURNS TABLE (
  tenant_id uuid,
  tenant_code text,
  slug text,
  display_name text,
  status text,
  default_timezone text,
  default_currency text,
  default_language text,
  domain_id uuid,
  domain_type text,
  verification_status text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = platform, core, pg_catalog
AS $$
  SELECT
    t.id AS tenant_id,
    t.tenant_code,
    t.slug,
    t.display_name,
    t.status,
    t.default_timezone,
    t.default_currency,
    t.default_language,
    td.id AS domain_id,
    td.domain_type,
    td.verification_status
  FROM platform.tenant_domains td
  INNER JOIN platform.tenants t ON t.id = td.tenant_id
  WHERE td.hostname = lower(trim(both '.' from split_part(coalesce(p_hostname, ''), ':', 1)))
    AND td.verification_status = 'VERIFIED'
    AND t.status <> 'ARCHIVED'
  LIMIT 1;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION platform.get_domain_registration_state(p_hostname text)
RETURNS TABLE (
  domain_type text,
  verification_status text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = platform, pg_catalog
AS $$
  SELECT td.domain_type, td.verification_status
  FROM platform.tenant_domains td
  WHERE td.hostname = lower(trim(both '.' from split_part(coalesce(p_hostname, ''), ':', 1)))
  LIMIT 1;
$$;
--> statement-breakpoint

-- 3. Enable & Force Row-Level Security on All Tenant/Company/Audit Tables
ALTER TABLE platform.tenants ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform.tenants FORCE ROW LEVEL SECURITY;
ALTER TABLE platform.tenant_domains ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform.tenant_domains FORCE ROW LEVEL SECURITY;
ALTER TABLE platform.tenant_branding ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform.tenant_branding FORCE ROW LEVEL SECURITY;
ALTER TABLE platform.subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform.subscriptions FORCE ROW LEVEL SECURITY;
ALTER TABLE platform.tenant_entitlements ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform.tenant_entitlements FORCE ROW LEVEL SECURITY;
ALTER TABLE platform.usage_limits ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform.usage_limits FORCE ROW LEVEL SECURITY;
ALTER TABLE platform.usage_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform.usage_records FORCE ROW LEVEL SECURITY;
ALTER TABLE platform.feature_flags ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform.feature_flags FORCE ROW LEVEL SECURITY;

ALTER TABLE core.companies ENABLE ROW LEVEL SECURITY;
ALTER TABLE core.companies FORCE ROW LEVEL SECURITY;
ALTER TABLE core.branches ENABLE ROW LEVEL SECURITY;
ALTER TABLE core.branches FORCE ROW LEVEL SECURITY;
ALTER TABLE core.plants ENABLE ROW LEVEL SECURITY;
ALTER TABLE core.plants FORCE ROW LEVEL SECURITY;
ALTER TABLE core.warehouses ENABLE ROW LEVEL SECURITY;
ALTER TABLE core.warehouses FORCE ROW LEVEL SECURITY;
ALTER TABLE core.departments ENABLE ROW LEVEL SECURITY;
ALTER TABLE core.departments FORCE ROW LEVEL SECURITY;
ALTER TABLE core.system_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE core.system_settings FORCE ROW LEVEL SECURITY;

ALTER TABLE identity.tenant_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity.tenant_memberships FORCE ROW LEVEL SECURITY;
ALTER TABLE identity.company_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity.company_memberships FORCE ROW LEVEL SECURITY;
ALTER TABLE identity.roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity.roles FORCE ROW LEVEL SECURITY;
ALTER TABLE identity.role_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity.role_permissions FORCE ROW LEVEL SECURITY;
ALTER TABLE identity.user_role_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity.user_role_assignments FORCE ROW LEVEL SECURITY;

ALTER TABLE audit.tenant_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit.tenant_audit_logs FORCE ROW LEVEL SECURITY;

ALTER TABLE jobs.verification_executions ENABLE ROW LEVEL SECURITY;
ALTER TABLE jobs.verification_executions FORCE ROW LEVEL SECURITY;
--> statement-breakpoint

-- 4. Create RLS Policies & Grant Privileges Safely
DO $$
BEGIN
  -- Ensure roles exist before attaching role-targeted policies/grants
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'plantivo_api')
     AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'plantivo_worker')
     AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'plantivo_platform_api') THEN

    -- Platform tables: tenant isolation for API/Worker, platform management for platform_api
    DROP POLICY IF EXISTS p_tenants_runtime_select ON platform.tenants;
    CREATE POLICY p_tenants_runtime_select ON platform.tenants
      FOR SELECT TO plantivo_api, plantivo_worker
      USING (id = core.current_tenant_id());

    DROP POLICY IF EXISTS p_tenants_platform_all ON platform.tenants;
    CREATE POLICY p_tenants_platform_all ON platform.tenants
      FOR ALL TO plantivo_platform_api
      USING (true) WITH CHECK (true);

    DROP POLICY IF EXISTS p_tenant_domains_runtime ON platform.tenant_domains;
    CREATE POLICY p_tenant_domains_runtime ON platform.tenant_domains
      FOR ALL TO plantivo_api, plantivo_worker
      USING (tenant_id = core.current_tenant_id())
      WITH CHECK (tenant_id = core.current_tenant_id());

    DROP POLICY IF EXISTS p_tenant_domains_platform ON platform.tenant_domains;
    CREATE POLICY p_tenant_domains_platform ON platform.tenant_domains
      FOR ALL TO plantivo_platform_api
      USING (true) WITH CHECK (true);

    DROP POLICY IF EXISTS p_tenant_branding_runtime ON platform.tenant_branding;
    CREATE POLICY p_tenant_branding_runtime ON platform.tenant_branding
      FOR ALL TO plantivo_api, plantivo_worker
      USING (tenant_id = core.current_tenant_id())
      WITH CHECK (tenant_id = core.current_tenant_id());

    DROP POLICY IF EXISTS p_tenant_branding_platform ON platform.tenant_branding;
    CREATE POLICY p_tenant_branding_platform ON platform.tenant_branding
      FOR ALL TO plantivo_platform_api
      USING (true) WITH CHECK (true);

    DROP POLICY IF EXISTS p_subscriptions_runtime ON platform.subscriptions;
    CREATE POLICY p_subscriptions_runtime ON platform.subscriptions
      FOR ALL TO plantivo_api, plantivo_worker
      USING (tenant_id = core.current_tenant_id())
      WITH CHECK (tenant_id = core.current_tenant_id());

    DROP POLICY IF EXISTS p_subscriptions_platform ON platform.subscriptions;
    CREATE POLICY p_subscriptions_platform ON platform.subscriptions
      FOR ALL TO plantivo_platform_api
      USING (true) WITH CHECK (true);

    DROP POLICY IF EXISTS p_tenant_entitlements_runtime ON platform.tenant_entitlements;
    CREATE POLICY p_tenant_entitlements_runtime ON platform.tenant_entitlements
      FOR ALL TO plantivo_api, plantivo_worker
      USING (tenant_id = core.current_tenant_id())
      WITH CHECK (tenant_id = core.current_tenant_id());

    DROP POLICY IF EXISTS p_tenant_entitlements_platform ON platform.tenant_entitlements;
    CREATE POLICY p_tenant_entitlements_platform ON platform.tenant_entitlements
      FOR ALL TO plantivo_platform_api
      USING (true) WITH CHECK (true);

    DROP POLICY IF EXISTS p_usage_limits_runtime ON platform.usage_limits;
    CREATE POLICY p_usage_limits_runtime ON platform.usage_limits
      FOR SELECT TO plantivo_api, plantivo_worker
      USING (tenant_id IS NULL OR tenant_id = core.current_tenant_id());

    DROP POLICY IF EXISTS p_usage_limits_platform ON platform.usage_limits;
    CREATE POLICY p_usage_limits_platform ON platform.usage_limits
      FOR ALL TO plantivo_platform_api
      USING (true) WITH CHECK (true);

    DROP POLICY IF EXISTS p_usage_records_runtime ON platform.usage_records;
    CREATE POLICY p_usage_records_runtime ON platform.usage_records
      FOR ALL TO plantivo_api, plantivo_worker
      USING (tenant_id = core.current_tenant_id())
      WITH CHECK (tenant_id = core.current_tenant_id());

    DROP POLICY IF EXISTS p_usage_records_platform_select ON platform.usage_records;
    CREATE POLICY p_usage_records_platform_select ON platform.usage_records
      FOR SELECT TO plantivo_platform_api
      USING (true);

    DROP POLICY IF EXISTS p_feature_flags_runtime ON platform.feature_flags;
    CREATE POLICY p_feature_flags_runtime ON platform.feature_flags
      FOR SELECT TO plantivo_api, plantivo_worker
      USING (tenant_id IS NULL OR tenant_id = core.current_tenant_id());

    DROP POLICY IF EXISTS p_feature_flags_platform ON platform.feature_flags;
    CREATE POLICY p_feature_flags_platform ON platform.feature_flags
      FOR ALL TO plantivo_platform_api
      USING (true) WITH CHECK (true);

    -- Core tables: tenant + company + plant scope enforcement
    DROP POLICY IF EXISTS p_companies_isolation ON core.companies;
    CREATE POLICY p_companies_isolation ON core.companies
      FOR ALL TO plantivo_api, plantivo_worker
      USING (
        tenant_id = core.current_tenant_id()
        AND (core.is_tenant_wide_scope() OR id = core.current_company_id())
      )
      WITH CHECK (
        tenant_id = core.current_tenant_id()
        AND (core.is_tenant_wide_scope() OR id = core.current_company_id())
      );

    DROP POLICY IF EXISTS p_branches_isolation ON core.branches;
    CREATE POLICY p_branches_isolation ON core.branches
      FOR ALL TO plantivo_api, plantivo_worker
      USING (
        tenant_id = core.current_tenant_id()
        AND (core.is_tenant_wide_scope() OR company_id = core.current_company_id())
      )
      WITH CHECK (
        tenant_id = core.current_tenant_id()
        AND (core.is_tenant_wide_scope() OR company_id = core.current_company_id())
      );

    DROP POLICY IF EXISTS p_departments_isolation ON core.departments;
    CREATE POLICY p_departments_isolation ON core.departments
      FOR ALL TO plantivo_api, plantivo_worker
      USING (
        tenant_id = core.current_tenant_id()
        AND (core.is_tenant_wide_scope() OR company_id = core.current_company_id())
      )
      WITH CHECK (
        tenant_id = core.current_tenant_id()
        AND (core.is_tenant_wide_scope() OR company_id = core.current_company_id())
      );

    DROP POLICY IF EXISTS p_plants_isolation ON core.plants;
    CREATE POLICY p_plants_isolation ON core.plants
      FOR ALL TO plantivo_api, plantivo_worker
      USING (
        tenant_id = core.current_tenant_id()
        AND (
          core.is_tenant_wide_scope()
          OR (
            company_id = core.current_company_id()
            AND (core.current_plant_id() IS NULL OR id = core.current_plant_id())
          )
        )
      )
      WITH CHECK (
        tenant_id = core.current_tenant_id()
        AND (
          core.is_tenant_wide_scope()
          OR (
            company_id = core.current_company_id()
            AND (core.current_plant_id() IS NULL OR id = core.current_plant_id())
          )
        )
      );

    DROP POLICY IF EXISTS p_warehouses_isolation ON core.warehouses;
    CREATE POLICY p_warehouses_isolation ON core.warehouses
      FOR ALL TO plantivo_api, plantivo_worker
      USING (
        tenant_id = core.current_tenant_id()
        AND (
          core.is_tenant_wide_scope()
          OR (
            company_id = core.current_company_id()
            AND (core.current_plant_id() IS NULL OR plant_id = core.current_plant_id())
          )
        )
      )
      WITH CHECK (
        tenant_id = core.current_tenant_id()
        AND (
          core.is_tenant_wide_scope()
          OR (
            company_id = core.current_company_id()
            AND (core.current_plant_id() IS NULL OR plant_id = core.current_plant_id())
          )
        )
      );

    DROP POLICY IF EXISTS p_system_settings_isolation ON core.system_settings;
    CREATE POLICY p_system_settings_isolation ON core.system_settings
      FOR ALL TO plantivo_api, plantivo_worker
      USING (
        tenant_id = core.current_tenant_id()
        AND (company_id IS NULL OR core.is_tenant_wide_scope() OR company_id = core.current_company_id())
      )
      WITH CHECK (
        tenant_id = core.current_tenant_id()
        AND (company_id IS NULL OR core.is_tenant_wide_scope() OR company_id = core.current_company_id())
      );

    -- Identity tables
    DROP POLICY IF EXISTS p_tenant_memberships_isolation ON identity.tenant_memberships;
    CREATE POLICY p_tenant_memberships_isolation ON identity.tenant_memberships
      FOR ALL TO plantivo_api, plantivo_worker
      USING (tenant_id = core.current_tenant_id())
      WITH CHECK (tenant_id = core.current_tenant_id());

    DROP POLICY IF EXISTS p_company_memberships_isolation ON identity.company_memberships;
    CREATE POLICY p_company_memberships_isolation ON identity.company_memberships
      FOR ALL TO plantivo_api, plantivo_worker
      USING (
        tenant_id = core.current_tenant_id()
        AND (core.is_tenant_wide_scope() OR company_id = core.current_company_id())
      )
      WITH CHECK (
        tenant_id = core.current_tenant_id()
        AND (core.is_tenant_wide_scope() OR company_id = core.current_company_id())
      );

    DROP POLICY IF EXISTS p_roles_isolation ON identity.roles;
    CREATE POLICY p_roles_isolation ON identity.roles
      FOR ALL TO plantivo_api, plantivo_worker
      USING (
        tenant_id = core.current_tenant_id()
        AND (company_id IS NULL OR core.is_tenant_wide_scope() OR company_id = core.current_company_id())
      )
      WITH CHECK (
        tenant_id = core.current_tenant_id()
        AND (company_id IS NULL OR core.is_tenant_wide_scope() OR company_id = core.current_company_id())
      );

    DROP POLICY IF EXISTS p_role_permissions_isolation ON identity.role_permissions;
    CREATE POLICY p_role_permissions_isolation ON identity.role_permissions
      FOR ALL TO plantivo_api, plantivo_worker
      USING (tenant_id = core.current_tenant_id())
      WITH CHECK (tenant_id = core.current_tenant_id());

    DROP POLICY IF EXISTS p_ura_isolation ON identity.user_role_assignments;
    CREATE POLICY p_ura_isolation ON identity.user_role_assignments
      FOR ALL TO plantivo_api, plantivo_worker
      USING (
        tenant_id = core.current_tenant_id()
        AND (company_id IS NULL OR core.is_tenant_wide_scope() OR company_id = core.current_company_id())
      )
      WITH CHECK (
        tenant_id = core.current_tenant_id()
        AND (company_id IS NULL OR core.is_tenant_wide_scope() OR company_id = core.current_company_id())
      );

    -- Audit logs (append-only for runtime roles)
    DROP POLICY IF EXISTS p_tenant_audit_select ON audit.tenant_audit_logs;
    CREATE POLICY p_tenant_audit_select ON audit.tenant_audit_logs
      FOR SELECT TO plantivo_api, plantivo_worker
      USING (tenant_id = core.current_tenant_id());

    DROP POLICY IF EXISTS p_tenant_audit_insert ON audit.tenant_audit_logs;
    CREATE POLICY p_tenant_audit_insert ON audit.tenant_audit_logs
      FOR INSERT TO plantivo_api, plantivo_worker
      WITH CHECK (tenant_id = core.current_tenant_id());

    -- Jobs verification executions (tenant-isolated when tenant_id is set)
    DROP POLICY IF EXISTS p_jobs_verification_isolation ON jobs.verification_executions;
    CREATE POLICY p_jobs_verification_isolation ON jobs.verification_executions
      FOR ALL TO plantivo_api, plantivo_worker
      USING (
        (tenant_id IS NULL AND core.current_tenant_id() IS NULL)
        OR (tenant_id IS NOT NULL AND tenant_id = core.current_tenant_id())
      )
      WITH CHECK (
        (tenant_id IS NULL AND core.current_tenant_id() IS NULL)
        OR (tenant_id IS NOT NULL AND tenant_id = core.current_tenant_id())
      );

    -- Schema usage grants
    GRANT USAGE ON SCHEMA platform, core, identity, audit, jobs, drizzle, pgboss TO plantivo_api;
    GRANT USAGE ON SCHEMA platform, core, identity, audit, jobs TO plantivo_worker;
    GRANT USAGE, CREATE ON SCHEMA pgboss TO plantivo_worker;
    GRANT USAGE ON SCHEMA platform, identity, audit, drizzle TO plantivo_platform_api;

    -- Function execution grants
    REVOKE ALL ON FUNCTION core.current_tenant_id() FROM PUBLIC;
    REVOKE ALL ON FUNCTION core.current_company_id() FROM PUBLIC;
    REVOKE ALL ON FUNCTION core.current_user_id() FROM PUBLIC;
    REVOKE ALL ON FUNCTION core.current_plant_id() FROM PUBLIC;
    REVOKE ALL ON FUNCTION core.is_tenant_wide_scope() FROM PUBLIC;
    REVOKE ALL ON FUNCTION platform.resolve_tenant_by_hostname(text) FROM PUBLIC;
    REVOKE ALL ON FUNCTION platform.get_domain_registration_state(text) FROM PUBLIC;

    GRANT EXECUTE ON FUNCTION core.current_tenant_id() TO plantivo_api, plantivo_worker, plantivo_platform_api, plantivo_owner;
    GRANT EXECUTE ON FUNCTION core.current_company_id() TO plantivo_api, plantivo_worker, plantivo_platform_api, plantivo_owner;
    GRANT EXECUTE ON FUNCTION core.current_user_id() TO plantivo_api, plantivo_worker, plantivo_platform_api, plantivo_owner;
    GRANT EXECUTE ON FUNCTION core.current_plant_id() TO plantivo_api, plantivo_worker, plantivo_platform_api, plantivo_owner;
    GRANT EXECUTE ON FUNCTION core.is_tenant_wide_scope() TO plantivo_api, plantivo_worker, plantivo_platform_api, plantivo_owner;
    GRANT EXECUTE ON FUNCTION platform.resolve_tenant_by_hostname(text) TO plantivo_api, plantivo_platform_api, plantivo_owner;
    GRANT EXECUTE ON FUNCTION platform.get_domain_registration_state(text) TO plantivo_api, plantivo_platform_api, plantivo_owner;

    -- Table grants for plantivo_api
    GRANT SELECT ON
      platform.tenants,
      platform.tenant_domains,
      platform.tenant_branding,
      platform.modules,
      platform.plans,
      platform.plan_versions,
      platform.plan_modules,
      platform.subscriptions,
      platform.tenant_entitlements,
      platform.usage_limits,
      platform.feature_flags
    TO plantivo_api;
    GRANT SELECT, INSERT, UPDATE ON platform.usage_records TO plantivo_api;

    GRANT SELECT, INSERT, UPDATE, DELETE ON
      core.companies,
      core.branches,
      core.plants,
      core.warehouses,
      core.departments,
      core.system_settings
    TO plantivo_api;

    GRANT SELECT ON identity.users, identity.permissions TO plantivo_api;
    GRANT SELECT, INSERT, UPDATE, DELETE ON
      identity.tenant_memberships,
      identity.company_memberships,
      identity.roles,
      identity.role_permissions,
      identity.user_role_assignments
    TO plantivo_api;

    -- Append-only audit access for runtime API role (no UPDATE or DELETE)
    GRANT SELECT, INSERT ON audit.tenant_audit_logs TO plantivo_api;
    GRANT INSERT ON audit.platform_audit_logs TO plantivo_api;

    GRANT SELECT ON drizzle.__drizzle_migrations TO plantivo_api;
    GRANT SELECT ON jobs.worker_heartbeats TO plantivo_api;
    GRANT SELECT, INSERT, UPDATE ON jobs.verification_executions TO plantivo_api;

    -- Table grants for plantivo_worker
    GRANT SELECT ON
      platform.tenants,
      platform.subscriptions,
      platform.usage_limits,
      platform.plan_versions,
      platform.plans,
      core.companies
    TO plantivo_worker;
    GRANT SELECT, INSERT, UPDATE ON platform.usage_records TO plantivo_worker;
    GRANT SELECT, INSERT, UPDATE ON jobs.worker_heartbeats, jobs.verification_executions TO plantivo_worker;
    GRANT INSERT ON audit.tenant_audit_logs, audit.platform_audit_logs TO plantivo_worker;

    -- Table grants for plantivo_platform_api (NO access to core.* business records or tenant_audit_logs!)
    GRANT SELECT, INSERT, UPDATE ON
      platform.tenants,
      platform.tenant_domains,
      platform.tenant_branding,
      platform.modules,
      platform.plans,
      platform.plan_versions,
      platform.plan_modules,
      platform.subscriptions,
      platform.tenant_entitlements,
      platform.usage_limits,
      platform.feature_flags,
      platform.platform_memberships
    TO plantivo_platform_api;
    GRANT SELECT ON platform.usage_records, identity.users, drizzle.__drizzle_migrations TO plantivo_platform_api;
    GRANT SELECT, INSERT ON audit.platform_audit_logs TO plantivo_platform_api;
  END IF;
END
$$;
