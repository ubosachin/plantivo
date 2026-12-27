-- ==============================================================================
-- Migration 0010: Phase 3 Boundary Procedures, Force-RLS Policies & Role Grants
-- Preserves plantivo_platform_api isolation from direct core.* & tenant business rows.
-- ==============================================================================

-- 1. Enable FORCE ROW LEVEL SECURITY on all new Phase 3 platform tables
ALTER TABLE platform.tenant_status_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform.tenant_status_history FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE platform.platform_notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform.platform_notifications FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE platform.platform_notification_recipients ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform.platform_notification_recipients FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE platform.platform_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform.platform_settings FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE platform.platform_setting_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform.platform_setting_history FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE platform.provisioning_operations ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform.provisioning_operations FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE platform.module_dependencies ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform.module_dependencies FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE platform.usage_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform.usage_snapshots FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE platform.platform_exports ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform.platform_exports FORCE ROW LEVEL SECURITY;
--> statement-breakpoint

-- 2. RLS Policies
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'plantivo_platform_api')
     AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'plantivo_owner')
     AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'plantivo_worker')
     AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'plantivo_api') THEN

    -- Platform API policies (control plane only)
    DROP POLICY IF EXISTS p_tsh_platform_all ON platform.tenant_status_history;
    CREATE POLICY p_tsh_platform_all ON platform.tenant_status_history
      FOR ALL TO plantivo_platform_api USING (true) WITH CHECK (true);

    DROP POLICY IF EXISTS p_notif_platform_all ON platform.platform_notifications;
    CREATE POLICY p_notif_platform_all ON platform.platform_notifications
      FOR ALL TO plantivo_platform_api USING (true) WITH CHECK (true);

    DROP POLICY IF EXISTS p_notif_worker_rw ON platform.platform_notifications;
    CREATE POLICY p_notif_worker_rw ON platform.platform_notifications
      FOR ALL TO plantivo_worker USING (true) WITH CHECK (true);

    DROP POLICY IF EXISTS p_notif_rec_platform_all ON platform.platform_notification_recipients;
    CREATE POLICY p_notif_rec_platform_all ON platform.platform_notification_recipients
      FOR ALL TO plantivo_platform_api USING (true) WITH CHECK (true);

    DROP POLICY IF EXISTS p_settings_platform_all ON platform.platform_settings;
    CREATE POLICY p_settings_platform_all ON platform.platform_settings
      FOR ALL TO plantivo_platform_api USING (true) WITH CHECK (true);

    DROP POLICY IF EXISTS p_settings_worker_read ON platform.platform_settings;
    CREATE POLICY p_settings_worker_read ON platform.platform_settings
      FOR SELECT TO plantivo_worker USING (true);

    DROP POLICY IF EXISTS p_setting_hist_platform_all ON platform.platform_setting_history;
    CREATE POLICY p_setting_hist_platform_all ON platform.platform_setting_history
      FOR ALL TO plantivo_platform_api USING (true) WITH CHECK (true);

    DROP POLICY IF EXISTS p_prov_ops_platform_all ON platform.provisioning_operations;
    CREATE POLICY p_prov_ops_platform_all ON platform.provisioning_operations
      FOR ALL TO plantivo_platform_api USING (true) WITH CHECK (true);

    DROP POLICY IF EXISTS p_mod_deps_platform_all ON platform.module_dependencies;
    CREATE POLICY p_mod_deps_platform_all ON platform.module_dependencies
      FOR ALL TO plantivo_platform_api USING (true) WITH CHECK (true);

    DROP POLICY IF EXISTS p_mod_deps_api_read ON platform.module_dependencies;
    CREATE POLICY p_mod_deps_api_read ON platform.module_dependencies
      FOR SELECT TO plantivo_api USING (true);

    DROP POLICY IF EXISTS p_usage_snap_platform_read ON platform.usage_snapshots;
    CREATE POLICY p_usage_snap_platform_read ON platform.usage_snapshots
      FOR ALL TO plantivo_platform_api USING (true) WITH CHECK (true);

    DROP POLICY IF EXISTS p_usage_snap_worker_rw ON platform.usage_snapshots;
    CREATE POLICY p_usage_snap_worker_rw ON platform.usage_snapshots
      FOR ALL TO plantivo_worker USING (true) WITH CHECK (true);

    DROP POLICY IF EXISTS p_exports_platform_all ON platform.platform_exports;
    CREATE POLICY p_exports_platform_all ON platform.platform_exports
      FOR ALL TO plantivo_platform_api USING (true) WITH CHECK (true);

    -- Ensure plantivo_owner retains full RLS visibility across new tables
    DROP POLICY IF EXISTS p_tsh_owner ON platform.tenant_status_history;
    CREATE POLICY p_tsh_owner ON platform.tenant_status_history FOR ALL TO plantivo_owner USING (true) WITH CHECK (true);
    DROP POLICY IF EXISTS p_notif_owner ON platform.platform_notifications;
    CREATE POLICY p_notif_owner ON platform.platform_notifications FOR ALL TO plantivo_owner USING (true) WITH CHECK (true);
    DROP POLICY IF EXISTS p_notif_rec_owner ON platform.platform_notification_recipients;
    CREATE POLICY p_notif_rec_owner ON platform.platform_notification_recipients FOR ALL TO plantivo_owner USING (true) WITH CHECK (true);
    DROP POLICY IF EXISTS p_settings_owner ON platform.platform_settings;
    CREATE POLICY p_settings_owner ON platform.platform_settings FOR ALL TO plantivo_owner USING (true) WITH CHECK (true);
    DROP POLICY IF EXISTS p_setting_hist_owner ON platform.platform_setting_history;
    CREATE POLICY p_setting_hist_owner ON platform.platform_setting_history FOR ALL TO plantivo_owner USING (true) WITH CHECK (true);
    DROP POLICY IF EXISTS p_prov_ops_owner ON platform.provisioning_operations;
    CREATE POLICY p_prov_ops_owner ON platform.provisioning_operations FOR ALL TO plantivo_owner USING (true) WITH CHECK (true);
    DROP POLICY IF EXISTS p_mod_deps_owner ON platform.module_dependencies;
    CREATE POLICY p_mod_deps_owner ON platform.module_dependencies FOR ALL TO plantivo_owner USING (true) WITH CHECK (true);
    DROP POLICY IF EXISTS p_usage_snap_owner ON platform.usage_snapshots;
    CREATE POLICY p_usage_snap_owner ON platform.usage_snapshots FOR ALL TO plantivo_owner USING (true) WITH CHECK (true);
    DROP POLICY IF EXISTS p_exports_owner ON platform.platform_exports;
    CREATE POLICY p_exports_owner ON platform.platform_exports FOR ALL TO plantivo_owner USING (true) WITH CHECK (true);

    -- Grants for platform API (NO broad SELECT/WRITE grants on core.* or customer operational tables!)
    GRANT SELECT, INSERT ON platform.tenant_status_history, platform.platform_setting_history TO plantivo_platform_api;
    GRANT SELECT, INSERT, UPDATE, DELETE ON
      platform.platform_notifications,
      platform.platform_notification_recipients,
      platform.platform_settings,
      platform.provisioning_operations,
      platform.module_dependencies,
      platform.usage_snapshots,
      platform.platform_exports
    TO plantivo_platform_api;
    GRANT SELECT, INSERT, UPDATE ON platform.usage_records TO plantivo_platform_api;
    GRANT DELETE ON platform.tenant_entitlements, platform.tenant_domains TO plantivo_platform_api;
    GRANT SELECT ON jobs.worker_heartbeats TO plantivo_platform_api;

    -- Worker grants for Phase 3 notifications & snapshots
    GRANT SELECT, INSERT ON platform.platform_notifications TO plantivo_worker;
    GRANT SELECT ON platform.platform_settings TO plantivo_worker;
    GRANT SELECT, INSERT, UPDATE ON platform.usage_snapshots TO plantivo_worker;
    GRANT SELECT ON platform.platform_memberships TO plantivo_worker;
    GRANT ALL ON ALL TABLES IN SCHEMA pgboss TO plantivo_worker;

    -- Tenant API read on module dependencies
    GRANT SELECT ON platform.module_dependencies TO plantivo_api;
  END IF;
END
$$;
--> statement-breakpoint

-- 3. Narrow SECURITY DEFINER Boundary Helper & Procedures
CREATE OR REPLACE FUNCTION platform._assert_console_caller()
RETURNS void
LANGUAGE plpgsql
STABLE
AS $$
BEGIN
  IF session_user NOT IN ('plantivo_platform_api', 'plantivo_owner', 'plantivo_migrator', 'postgres') THEN
    RAISE EXCEPTION 'Unauthorized role % for Platform Console boundary procedure', session_user;
  END IF;
END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION platform.get_global_console_counts()
RETURNS TABLE (
  total_companies bigint,
  total_plants bigint,
  total_warehouses bigint,
  active_user_memberships bigint,
  pending_tenant_invitations bigint,
  total_storage_bytes bigint
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = platform, core, identity, pg_catalog
AS $$
#variable_conflict use_column
BEGIN
  PERFORM platform._assert_console_caller();
  RETURN QUERY
  SELECT
    (SELECT count(*) FROM core.companies c INNER JOIN platform.tenants t ON t.id = c.tenant_id WHERE t.status <> 'ARCHIVED'),
    (SELECT count(*) FROM core.plants p INNER JOIN platform.tenants t ON t.id = p.tenant_id WHERE t.status <> 'ARCHIVED'),
    (SELECT count(*) FROM core.warehouses w INNER JOIN platform.tenants t ON t.id = w.tenant_id WHERE t.status <> 'ARCHIVED'),
    (SELECT count(DISTINCT tm.user_id)
     FROM identity.tenant_memberships tm
     INNER JOIN identity.users u ON u.id = tm.user_id
     INNER JOIN platform.tenants t ON t.id = tm.tenant_id
     WHERE tm.status = 'active' AND u.status = 'active' AND t.status <> 'ARCHIVED'),
    (SELECT count(*)
     FROM identity.account_invitations ai
     WHERE ai.authentication_realm = 'TENANT'
       AND ai.accepted_at IS NULL
       AND ai.revoked_at IS NULL
       AND ai.expires_at > now()),
    (SELECT COALESCE(sum(ur.quantity), 0)::bigint
     FROM platform.usage_records ur
     WHERE ur.resource_type = 'STORAGE_BYTES' AND ur.measurement_period = 'ALL_TIME');
END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION platform.get_per_tenant_aggregate_counts()
RETURNS TABLE (
  tenant_id uuid,
  company_count bigint,
  plant_count bigint,
  warehouse_count bigint,
  active_membership_count bigint,
  pending_admin_invitations bigint
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = platform, core, identity, pg_catalog
AS $$
#variable_conflict use_column
BEGIN
  PERFORM platform._assert_console_caller();
  RETURN QUERY
  SELECT
    t.id AS tenant_id,
    (SELECT count(*) FROM core.companies c WHERE c.tenant_id = t.id),
    (SELECT count(*) FROM core.plants p WHERE p.tenant_id = t.id),
    (SELECT count(*) FROM core.warehouses w WHERE w.tenant_id = t.id),
    (SELECT count(DISTINCT tm.user_id)
     FROM identity.tenant_memberships tm
     INNER JOIN identity.users u ON u.id = tm.user_id
     WHERE tm.tenant_id = t.id AND tm.status = 'active' AND u.status = 'active'),
    (SELECT count(*)
     FROM identity.account_invitations ai
     INNER JOIN identity.tenant_memberships tm ON tm.id = ai.tenant_membership_id
     WHERE ai.tenant_id = t.id
       AND ai.authentication_realm = 'TENANT'
       AND tm.membership_type IN ('OWNER', 'ADMIN')
       AND ai.accepted_at IS NULL
       AND ai.revoked_at IS NULL
       AND ai.expires_at > now())
  FROM platform.tenants t;
END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION platform.get_tenant_company_metadata(p_tenant_id uuid)
RETURNS TABLE (
  company_id uuid,
  company_code text,
  legal_name text,
  display_name text,
  status text,
  branch_count bigint,
  plant_count bigint,
  warehouse_count bigint,
  active_membership_count bigint
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = platform, core, identity, pg_catalog
AS $$
#variable_conflict use_column
BEGIN
  PERFORM platform._assert_console_caller();
  RETURN QUERY
  SELECT
    c.id AS company_id,
    c.company_code,
    c.legal_name,
    c.display_name,
    c.status,
    (SELECT count(*) FROM core.branches b WHERE b.company_id = c.id),
    (SELECT count(*) FROM core.plants p WHERE p.company_id = c.id),
    (SELECT count(*) FROM core.warehouses w WHERE w.company_id = c.id),
    (SELECT count(*) FROM identity.company_memberships cm WHERE cm.company_id = c.id AND cm.status = 'active')
  FROM core.companies c
  WHERE c.tenant_id = p_tenant_id
  ORDER BY c.created_at ASC;
END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION platform.list_tenant_admin_directory(p_tenant_id uuid DEFAULT NULL)
RETURNS TABLE (
  tenant_membership_id uuid,
  user_id uuid,
  tenant_id uuid,
  tenant_name text,
  tenant_code text,
  display_name text,
  normalized_email text,
  membership_type text,
  membership_status text,
  user_status text,
  mfa_enabled boolean,
  latest_invitation_id uuid,
  invitation_status text,
  invitation_expires_at timestamptz,
  invited_at timestamptz,
  accepted_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = platform, identity, pg_catalog
AS $$
#variable_conflict use_column
BEGIN
  PERFORM platform._assert_console_caller();
  RETURN QUERY
  SELECT
    tm.id AS tenant_membership_id,
    u.id AS user_id,
    t.id AS tenant_id,
    t.display_name AS tenant_name,
    t.tenant_code,
    u.display_name,
    u.normalized_email,
    tm.membership_type,
    tm.status AS membership_status,
    u.status AS user_status,
    EXISTS (
      SELECT 1 FROM identity.mfa_factors mf
      WHERE mf.user_id = u.id AND mf.authentication_realm = 'TENANT' AND mf.status = 'ACTIVE'
    ) AS mfa_enabled,
    inv.id AS latest_invitation_id,
    CASE
      WHEN inv.id IS NULL THEN 'none'
      WHEN inv.accepted_at IS NOT NULL THEN 'accepted'
      WHEN inv.revoked_at IS NOT NULL THEN 'revoked'
      WHEN inv.expires_at <= now() THEN 'expired'
      ELSE 'pending'
    END AS invitation_status,
    inv.expires_at AS invitation_expires_at,
    inv.created_at AS invited_at,
    inv.accepted_at
  FROM identity.tenant_memberships tm
  INNER JOIN identity.users u ON u.id = tm.user_id
  INNER JOIN platform.tenants t ON t.id = tm.tenant_id
  LEFT JOIN LATERAL (
    SELECT ai.id, ai.expires_at, ai.accepted_at, ai.revoked_at, ai.created_at
    FROM identity.account_invitations ai
    WHERE ai.tenant_membership_id = tm.id
      AND ai.authentication_realm = 'TENANT'
    ORDER BY ai.created_at DESC
    LIMIT 1
  ) inv ON true
  WHERE tm.membership_type IN ('OWNER', 'ADMIN')
    AND (p_tenant_id IS NULL OR tm.tenant_id = p_tenant_id)
  ORDER BY t.display_name ASC, u.display_name ASC;
END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION platform.get_tenant_security_summary(p_tenant_id uuid)
RETURNS TABLE (
  active_sessions_count bigint,
  mfa_enabled_admins_count bigint,
  total_admins_count bigint,
  failed_logins_24h bigint,
  pending_invitations_count bigint
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = platform, identity, pg_catalog
AS $$
#variable_conflict use_column
BEGIN
  PERFORM platform._assert_console_caller();
  RETURN QUERY
  SELECT
    (SELECT count(*)
     FROM identity.sessions s
     WHERE s.tenant_id = p_tenant_id
       AND s.authentication_realm = 'TENANT'
       AND s.revoked_at IS NULL
       AND s.idle_expires_at > now()
       AND s.absolute_expires_at > now()),
    (SELECT count(DISTINCT tm.user_id)
     FROM identity.tenant_memberships tm
     INNER JOIN identity.mfa_factors mf ON mf.user_id = tm.user_id
     WHERE tm.tenant_id = p_tenant_id
       AND tm.membership_type IN ('OWNER', 'ADMIN')
       AND tm.status = 'active'
       AND mf.authentication_realm = 'TENANT'
       AND mf.status = 'ACTIVE'),
    (SELECT count(*)
     FROM identity.tenant_memberships tm
     WHERE tm.tenant_id = p_tenant_id
       AND tm.membership_type IN ('OWNER', 'ADMIN')
       AND tm.status = 'active'),
    (SELECT count(*)
     FROM identity.login_attempts la
     WHERE la.tenant_id = p_tenant_id
       AND la.authentication_realm = 'TENANT'
       AND la.outcome IN ('failure', 'restricted')
       AND la.attempted_at >= now() - interval '24 hours'),
    (SELECT count(*)
     FROM identity.account_invitations ai
     WHERE ai.tenant_id = p_tenant_id
       AND ai.authentication_realm = 'TENANT'
       AND ai.accepted_at IS NULL
       AND ai.revoked_at IS NULL
       AND ai.expires_at > now());
END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION platform.list_tenant_recent_security_events(
  p_tenant_id uuid,
  p_limit integer DEFAULT 20
)
RETURNS TABLE (
  id uuid,
  event_type text,
  severity text,
  created_at timestamptz,
  request_id text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = identity, pg_catalog
AS $$
#variable_conflict use_column
BEGIN
  PERFORM platform._assert_console_caller();
  RETURN QUERY
  SELECT
    se.id,
    se.event_type,
    se.severity,
    se.created_at,
    se.request_id
  FROM identity.security_events se
  WHERE se.tenant_id = p_tenant_id
    AND se.authentication_realm = 'TENANT'
  ORDER BY se.created_at DESC
  LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 20), 50));
END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION platform.provision_tenant_workspace(
  p_actor_user_id uuid,
  p_request_id text,
  p_tenant_code text,
  p_slug text,
  p_display_name text,
  p_legal_name text,
  p_industry text,
  p_country text,
  p_timezone text,
  p_currency text,
  p_language text,
  p_contact_email text,
  p_contact_phone text,
  p_organization_status text,
  p_domain_hostname text,
  p_company_code text,
  p_company_name text,
  p_plan_version_id uuid,
  p_subscription_status text,
  p_billing_cycle text,
  p_starts_at timestamptz,
  p_trial_ends_at timestamptz,
  p_period_end timestamptz,
  p_admin_name text,
  p_admin_email text,
  p_admin_employee_code text,
  p_admin_role text,
  p_create_invitation boolean,
  p_invitation_token_hash text,
  p_invitation_expires_at timestamptz
)
RETURNS TABLE (
  tenant_id uuid,
  company_id uuid,
  subscription_id uuid,
  domain_id uuid,
  admin_user_id uuid,
  invitation_id uuid,
  tenant_membership_id uuid
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = platform, core, identity, pg_catalog
AS $$
#variable_conflict use_column
DECLARE
  v_tenant_id uuid;
  v_company_id uuid;
  v_sub_id uuid;
  v_domain_id uuid;
  v_admin_user_id uuid;
  v_tm_id uuid;
  v_cm_id uuid;
  v_role_id uuid;
  v_inv_id uuid;
  v_norm_email text := lower(trim(p_admin_email));
  v_norm_emp text := upper(trim(p_admin_employee_code));
BEGIN
  PERFORM platform._assert_console_caller();

  IF EXISTS (SELECT 1 FROM platform.tenants t WHERE upper(t.tenant_code) = upper(trim(p_tenant_code))) THEN
    RAISE EXCEPTION 'DUPLICATE_TENANT_CODE: Tenant code "%" already exists.', p_tenant_code;
  END IF;

  IF EXISTS (SELECT 1 FROM platform.tenants t WHERE lower(t.slug) = lower(trim(p_slug))) THEN
    RAISE EXCEPTION 'DUPLICATE_SLUG: Organization slug "%" already exists.', p_slug;
  END IF;

  IF EXISTS (SELECT 1 FROM platform.tenant_domains td WHERE lower(td.hostname) = lower(trim(p_domain_hostname))) THEN
    RAISE EXCEPTION 'DOMAIN_CONFLICT: Domain "%" is already registered.', p_domain_hostname;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM platform.plan_versions pv WHERE pv.id = p_plan_version_id AND pv.status = 'ACTIVE') THEN
    RAISE EXCEPTION 'INVALID_PLAN_VERSION: Selected plan version is missing or retired.';
  END IF;

  INSERT INTO platform.tenants (
    tenant_code, slug, display_name, legal_name, industry, country,
    default_timezone, default_currency, default_language,
    primary_contact_email, primary_contact_phone, status, version
  ) VALUES (
    upper(trim(p_tenant_code)), lower(trim(p_slug)), trim(p_display_name),
    NULLIF(trim(coalesce(p_legal_name, '')), ''), trim(p_industry),
    NULLIF(trim(coalesce(p_country, '')), ''), p_timezone, upper(p_currency), p_language,
    lower(trim(p_contact_email)), NULLIF(trim(coalesce(p_contact_phone, '')), ''),
    p_organization_status, 1
  )
  RETURNING id INTO v_tenant_id;

  INSERT INTO platform.tenant_status_history (
    tenant_id, previous_status, new_status, reason, actor_id, request_id
  ) VALUES (
    v_tenant_id, 'PROVISIONING', p_organization_status, 'Initial organization provisioning', p_actor_user_id, p_request_id
  );

  INSERT INTO platform.tenant_domains (
    tenant_id, hostname, domain_type, verification_status, verified_at, is_primary
  ) VALUES (
    v_tenant_id, lower(trim(p_domain_hostname)), 'SUBDOMAIN', 'VERIFIED', now(), true
  )
  RETURNING id INTO v_domain_id;

  INSERT INTO platform.tenant_branding (
    tenant_id, display_name, support_email, support_phone
  ) VALUES (
    v_tenant_id, trim(p_display_name), lower(trim(p_contact_email)), NULLIF(trim(coalesce(p_contact_phone, '')), '')
  );

  INSERT INTO platform.subscriptions (
    tenant_id, plan_version_id, subscription_status, billing_cycle,
    starts_at, trial_ends_at, current_period_start, current_period_end
  ) VALUES (
    v_tenant_id, p_plan_version_id, p_subscription_status, p_billing_cycle,
    p_starts_at, p_trial_ends_at, p_starts_at, p_period_end
  )
  RETURNING id INTO v_sub_id;

  INSERT INTO core.companies (
    tenant_id, company_code, legal_name, display_name, status
  ) VALUES (
    v_tenant_id, upper(trim(p_company_code)), trim(p_company_name), trim(p_company_name), 'active'
  )
  RETURNING id INTO v_company_id;

  INSERT INTO platform.usage_records (
    tenant_id, resource_type, measurement_period, quantity
  ) VALUES
    (v_tenant_id, 'MAX_COMPANIES', 'ALL_TIME', 1),
    (v_tenant_id, 'MAX_USERS', 'ALL_TIME', 0)
  ON CONFLICT (tenant_id, resource_type, measurement_period) DO UPDATE
    SET quantity = EXCLUDED.quantity, last_calculated_at = now();

  INSERT INTO identity.users (normalized_email, display_name, status)
  VALUES (v_norm_email, trim(p_admin_name), 'invited')
  ON CONFLICT (normalized_email) DO UPDATE
    SET updated_at = now()
  RETURNING id INTO v_admin_user_id;

  INSERT INTO identity.tenant_memberships (tenant_id, user_id, membership_type, status)
  VALUES (v_tenant_id, v_admin_user_id, p_admin_role, CASE WHEN p_create_invitation THEN 'invited' ELSE 'active' END)
  RETURNING id INTO v_tm_id;

  INSERT INTO identity.company_memberships (tenant_id, company_id, tenant_membership_id, user_id, status)
  VALUES (v_tenant_id, v_company_id, v_tm_id, v_admin_user_id, CASE WHEN p_create_invitation THEN 'invited' ELSE 'active' END)
  RETURNING id INTO v_cm_id;

  INSERT INTO identity.employee_identifiers (
    tenant_id, company_id, company_membership_id, employee_code, normalized_employee_code, status
  ) VALUES (
    v_tenant_id, v_company_id, v_cm_id, v_norm_emp, v_norm_emp, 'active'
  );

  INSERT INTO identity.roles (tenant_id, company_id, role_code, name, description, status)
  VALUES (v_tenant_id, NULL, 'TENANT_ADMIN', 'Tenant Administrator', 'Provisioned organization administrator role', 'active')
  ON CONFLICT DO NOTHING
  RETURNING id INTO v_role_id;

  IF v_role_id IS NULL THEN
    SELECT r.id INTO v_role_id FROM identity.roles r
    WHERE r.tenant_id = v_tenant_id AND r.company_id IS NULL AND r.role_code = 'TENANT_ADMIN'
    LIMIT 1;
  END IF;

  INSERT INTO identity.role_permissions (tenant_id, role_id, permission_id)
  SELECT v_tenant_id, v_role_id, p.id FROM identity.permissions p
  ON CONFLICT DO NOTHING;

  INSERT INTO identity.user_role_assignments (tenant_id, tenant_membership_id, role_id, scope_type)
  VALUES (v_tenant_id, v_tm_id, v_role_id, 'TENANT');

  IF p_create_invitation THEN
    INSERT INTO identity.account_invitations (
      user_id, authentication_realm, tenant_id, company_id,
      tenant_membership_id, company_membership_id,
      intended_role_summary, invitation_token_hash, invited_by, expires_at
    ) VALUES (
      v_admin_user_id, 'TENANT', v_tenant_id, v_company_id,
      v_tm_id, v_cm_id,
      CASE WHEN p_admin_role = 'OWNER' THEN 'Tenant Owner' ELSE 'Tenant Administrator' END,
      p_invitation_token_hash, p_actor_user_id, p_invitation_expires_at
    )
    RETURNING id INTO v_inv_id;
  END IF;

  RETURN QUERY SELECT v_tenant_id, v_company_id, v_sub_id, v_domain_id, v_admin_user_id, v_inv_id, v_tm_id;
END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION platform.transition_tenant_lifecycle(
  p_tenant_id uuid,
  p_new_status text,
  p_reason text,
  p_reference_code text,
  p_actor_user_id uuid,
  p_request_id text,
  p_expected_version integer
)
RETURNS TABLE (
  tenant_id uuid,
  previous_status text,
  new_status text,
  new_version integer,
  revoked_sessions_count integer
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = platform, identity, pg_catalog
AS $$
#variable_conflict use_column
DECLARE
  v_row RECORD;
  v_revoked integer := 0;
BEGIN
  PERFORM platform._assert_console_caller();

  SELECT t.id, t.status, t.version
  INTO v_row
  FROM platform.tenants t
  WHERE t.id = p_tenant_id
  FOR UPDATE;

  IF v_row IS NULL THEN
    RAISE EXCEPTION 'TENANT_NOT_FOUND: Tenant % was not found.', p_tenant_id;
  END IF;

  IF v_row.version <> p_expected_version THEN
    RAISE EXCEPTION 'CONFLICT: Tenant record was modified concurrently (expected version %, current %).', p_expected_version, v_row.version;
  END IF;

  IF v_row.status = 'ARCHIVED' THEN
    RAISE EXCEPTION 'INVALID_LIFECYCLE_TRANSITION: Archived organizations cannot transition back to active states.';
  END IF;

  IF p_new_status = 'SUSPENDED' AND v_row.status NOT IN ('PROVISIONING', 'TRIAL', 'ACTIVE') THEN
    RAISE EXCEPTION 'INVALID_LIFECYCLE_TRANSITION: Cannot suspend organization from status %.', v_row.status;
  END IF;

  IF p_new_status IN ('ACTIVE', 'TRIAL') AND v_row.status <> 'SUSPENDED' THEN
    RAISE EXCEPTION 'INVALID_LIFECYCLE_TRANSITION: Organization must be SUSPENDED before reactivation.';
  END IF;

  UPDATE platform.tenants
  SET status = p_new_status,
      version = version + 1,
      updated_at = now(),
      suspended_at = CASE WHEN p_new_status = 'SUSPENDED' THEN now() WHEN p_new_status IN ('ACTIVE', 'TRIAL') THEN NULL ELSE suspended_at END,
      suspension_reason = CASE WHEN p_new_status = 'SUSPENDED' THEN p_reason WHEN p_new_status IN ('ACTIVE', 'TRIAL') THEN NULL ELSE suspension_reason END,
      suspension_reference = CASE WHEN p_new_status = 'SUSPENDED' THEN NULLIF(trim(coalesce(p_reference_code, '')), '') WHEN p_new_status IN ('ACTIVE', 'TRIAL') THEN NULL ELSE suspension_reference END,
      suspended_by = CASE WHEN p_new_status = 'SUSPENDED' THEN p_actor_user_id WHEN p_new_status IN ('ACTIVE', 'TRIAL') THEN NULL ELSE suspended_by END,
      archived_at = CASE WHEN p_new_status = 'ARCHIVED' THEN now() ELSE archived_at END,
      archived_by = CASE WHEN p_new_status = 'ARCHIVED' THEN p_actor_user_id ELSE archived_by END,
      archive_reason = CASE WHEN p_new_status = 'ARCHIVED' THEN p_reason ELSE archive_reason END
  WHERE id = p_tenant_id;

  INSERT INTO platform.tenant_status_history (
    tenant_id, previous_status, new_status, reason, reference_code, actor_id, request_id
  ) VALUES (
    p_tenant_id, v_row.status, p_new_status, p_reason, NULLIF(trim(coalesce(p_reference_code, '')), ''), p_actor_user_id, p_request_id
  );

  -- Revoke only active TENANT realm sessions bound to THIS tenant (never unrelated tenant memberships)
  IF p_new_status IN ('SUSPENDED', 'ARCHIVED') THEN
    WITH revoked AS (
      UPDATE identity.sessions s
      SET revoked_at = now(),
          revocation_reason = CASE WHEN p_new_status = 'ARCHIVED' THEN 'TENANT_ARCHIVED' ELSE 'TENANT_SUSPENDED' END,
          updated_at = now()
      WHERE s.tenant_id = p_tenant_id
        AND s.authentication_realm = 'TENANT'
        AND s.revoked_at IS NULL
      RETURNING s.id
    )
    SELECT count(*)::integer INTO v_revoked FROM revoked;
  END IF;

  RETURN QUERY SELECT p_tenant_id, v_row.status, p_new_status, (v_row.version + 1)::integer, v_revoked;
END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION platform.invite_tenant_administrator(
  p_tenant_id uuid,
  p_company_id uuid,
  p_full_name text,
  p_email text,
  p_employee_code text,
  p_role text,
  p_actor_user_id uuid,
  p_invitation_token_hash text,
  p_invitation_expires_at timestamptz
)
RETURNS TABLE (
  invitation_id uuid,
  user_id uuid,
  tenant_membership_id uuid,
  company_code text,
  primary_domain text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = platform, core, identity, pg_catalog
AS $$
#variable_conflict use_column
DECLARE
  v_norm_email text := lower(trim(p_email));
  v_norm_emp text := upper(trim(p_employee_code));
  v_company_code text;
  v_user_id uuid;
  v_tm RECORD;
  v_tm_id uuid;
  v_cm_id uuid;
  v_role_id uuid;
  v_inv_id uuid;
  v_primary_domain text;
BEGIN
  PERFORM platform._assert_console_caller();

  IF p_role NOT IN ('OWNER', 'ADMIN') THEN
    RAISE EXCEPTION 'INVALID_ROLE: Tenant administrator invitation role must be OWNER or ADMIN.';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM platform.tenants t WHERE t.id = p_tenant_id AND t.status <> 'ARCHIVED') THEN
    RAISE EXCEPTION 'TENANT_NOT_FOUND: Organization not found or archived.';
  END IF;

  SELECT c.company_code INTO v_company_code
  FROM core.companies c
  WHERE c.id = p_company_id AND c.tenant_id = p_tenant_id AND c.status = 'active';
  IF v_company_code IS NULL THEN
    RAISE EXCEPTION 'COMPANY_NOT_FOUND: Active company not found inside this organization.';
  END IF;

  INSERT INTO identity.users (normalized_email, display_name, status)
  VALUES (v_norm_email, trim(p_full_name), 'invited')
  ON CONFLICT (normalized_email) DO UPDATE SET updated_at = now()
  RETURNING id INTO v_user_id;

  SELECT tm.id, tm.status, tm.membership_type INTO v_tm
  FROM identity.tenant_memberships tm
  WHERE tm.tenant_id = p_tenant_id AND tm.user_id = v_user_id;

  IF v_tm IS NOT NULL AND v_tm.status = 'active' AND v_tm.membership_type IN ('OWNER', 'ADMIN') THEN
    RAISE EXCEPTION 'CONFLICT: User already holds an active administrator membership in this organization.';
  END IF;

  IF v_tm IS NULL THEN
    INSERT INTO identity.tenant_memberships (tenant_id, user_id, membership_type, status)
    VALUES (p_tenant_id, v_user_id, p_role, 'invited')
    RETURNING id INTO v_tm_id;
  ELSE
    UPDATE identity.tenant_memberships
    SET membership_type = p_role,
        status = CASE WHEN status IN ('active') THEN status ELSE 'invited' END,
        updated_at = now()
    WHERE id = v_tm.id
    RETURNING id INTO v_tm_id;
  END IF;

  INSERT INTO identity.company_memberships (tenant_id, company_id, tenant_membership_id, user_id, status)
  VALUES (p_tenant_id, p_company_id, v_tm_id, v_user_id, 'invited')
  ON CONFLICT (company_id, user_id) DO UPDATE SET updated_at = now()
  RETURNING id INTO v_cm_id;

  INSERT INTO identity.employee_identifiers (
    tenant_id, company_id, company_membership_id, employee_code, normalized_employee_code, status
  ) VALUES (
    p_tenant_id, p_company_id, v_cm_id, v_norm_emp, v_norm_emp, 'active'
  )
  ON CONFLICT (company_membership_id) DO UPDATE
    SET employee_code = EXCLUDED.employee_code, normalized_employee_code = EXCLUDED.normalized_employee_code, updated_at = now();

  INSERT INTO identity.roles (tenant_id, company_id, role_code, name, description, status)
  VALUES (p_tenant_id, NULL, 'TENANT_ADMIN', 'Tenant Administrator', 'Provisioned organization administrator role', 'active')
  ON CONFLICT DO NOTHING
  RETURNING id INTO v_role_id;

  IF v_role_id IS NULL THEN
    SELECT r.id INTO v_role_id FROM identity.roles r
    WHERE r.tenant_id = p_tenant_id AND r.company_id IS NULL AND r.role_code = 'TENANT_ADMIN'
    LIMIT 1;
  END IF;

  INSERT INTO identity.role_permissions (tenant_id, role_id, permission_id)
  SELECT p_tenant_id, v_role_id, p.id FROM identity.permissions p
  ON CONFLICT DO NOTHING;

  IF NOT EXISTS (
    SELECT 1 FROM identity.user_role_assignments ura
    WHERE ura.tenant_id = p_tenant_id AND ura.tenant_membership_id = v_tm_id AND ura.role_id = v_role_id AND ura.scope_type = 'TENANT'
  ) THEN
    INSERT INTO identity.user_role_assignments (tenant_id, tenant_membership_id, role_id, scope_type)
    VALUES (p_tenant_id, v_tm_id, v_role_id, 'TENANT');
  END IF;

  UPDATE identity.account_invitations
  SET revoked_at = now()
  WHERE authentication_realm = 'TENANT'
    AND tenant_id = p_tenant_id
    AND user_id = v_user_id
    AND accepted_at IS NULL
    AND revoked_at IS NULL;

  INSERT INTO identity.account_invitations (
    user_id, authentication_realm, tenant_id, company_id,
    tenant_membership_id, company_membership_id,
    intended_role_summary, invitation_token_hash, invited_by, expires_at
  ) VALUES (
    v_user_id, 'TENANT', p_tenant_id, p_company_id,
    v_tm_id, v_cm_id,
    CASE WHEN p_role = 'OWNER' THEN 'Tenant Owner' ELSE 'Tenant Administrator' END,
    p_invitation_token_hash, p_actor_user_id, p_invitation_expires_at
  )
  RETURNING id INTO v_inv_id;

  SELECT td.hostname INTO v_primary_domain
  FROM platform.tenant_domains td
  WHERE td.tenant_id = p_tenant_id AND td.verification_status = 'VERIFIED'
  ORDER BY td.is_primary DESC, td.created_at ASC
  LIMIT 1;

  RETURN QUERY SELECT v_inv_id, v_user_id, v_tm_id, v_company_code, v_primary_domain;
END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION platform.resend_tenant_admin_invitation(
  p_invitation_id uuid,
  p_actor_user_id uuid,
  p_new_token_hash text,
  p_new_expires_at timestamptz
)
RETURNS TABLE (
  invitation_id uuid,
  user_id uuid,
  tenant_id uuid,
  display_name text,
  normalized_email text,
  tenant_name text,
  intended_role_summary text,
  primary_domain text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = platform, identity, pg_catalog
AS $$
#variable_conflict use_column
DECLARE
  v_prev RECORD;
  v_new_id uuid;
  v_primary_domain text;
BEGIN
  PERFORM platform._assert_console_caller();

  SELECT ai.*, u.display_name, u.normalized_email, t.display_name AS tenant_name
  INTO v_prev
  FROM identity.account_invitations ai
  INNER JOIN identity.users u ON u.id = ai.user_id
  INNER JOIN platform.tenants t ON t.id = ai.tenant_id
  WHERE ai.id = p_invitation_id
    AND ai.authentication_realm = 'TENANT'
  FOR UPDATE;

  IF v_prev IS NULL THEN
    RAISE EXCEPTION 'INVITATION_NOT_FOUND: Tenant invitation % not found.', p_invitation_id;
  END IF;

  IF v_prev.accepted_at IS NOT NULL THEN
    RAISE EXCEPTION 'CONFLICT: Invitation has already been accepted.';
  END IF;

  UPDATE identity.account_invitations
  SET revoked_at = now()
  WHERE id = v_prev.id AND revoked_at IS NULL;

  INSERT INTO identity.account_invitations (
    user_id, authentication_realm, tenant_id, company_id,
    tenant_membership_id, company_membership_id,
    intended_role_summary, invitation_token_hash, invited_by, expires_at
  ) VALUES (
    v_prev.user_id, 'TENANT', v_prev.tenant_id, v_prev.company_id,
    v_prev.tenant_membership_id, v_prev.company_membership_id,
    v_prev.intended_role_summary, p_new_token_hash, p_actor_user_id, p_new_expires_at
  )
  RETURNING id INTO v_new_id;

  SELECT td.hostname INTO v_primary_domain
  FROM platform.tenant_domains td
  WHERE td.tenant_id = v_prev.tenant_id AND td.verification_status = 'VERIFIED'
  ORDER BY td.is_primary DESC, td.created_at ASC
  LIMIT 1;

  RETURN QUERY SELECT
    v_new_id, v_prev.user_id, v_prev.tenant_id, v_prev.display_name,
    v_prev.normalized_email, v_prev.tenant_name, v_prev.intended_role_summary, v_primary_domain;
END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION platform.revoke_tenant_admin_invitation(p_invitation_id uuid)
RETURNS TABLE (
  invitation_id uuid,
  tenant_id uuid,
  user_id uuid
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = identity, pg_catalog
AS $$
#variable_conflict use_column
DECLARE
  v_row RECORD;
BEGIN
  PERFORM platform._assert_console_caller();

  SELECT ai.id, ai.tenant_id, ai.user_id, ai.accepted_at
  INTO v_row
  FROM identity.account_invitations ai
  WHERE ai.id = p_invitation_id AND ai.authentication_realm = 'TENANT'
  FOR UPDATE;

  IF v_row IS NULL THEN
    RAISE EXCEPTION 'INVITATION_NOT_FOUND: Invitation not found.';
  END IF;
  IF v_row.accepted_at IS NOT NULL THEN
    RAISE EXCEPTION 'CONFLICT: Cannot revoke an accepted invitation.';
  END IF;

  UPDATE identity.account_invitations
  SET revoked_at = COALESCE(revoked_at, now())
  WHERE id = v_row.id;

  RETURN QUERY SELECT v_row.id, v_row.tenant_id, v_row.user_id;
END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION platform.set_tenant_admin_membership_status(
  p_tenant_id uuid,
  p_user_id uuid,
  p_next_status text
)
RETURNS TABLE (
  tenant_membership_id uuid,
  previous_status text,
  new_status text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = platform, identity, pg_catalog
AS $$
#variable_conflict use_column
DECLARE
  v_tm RECORD;
  v_remaining integer;
BEGIN
  PERFORM platform._assert_console_caller();

  IF p_next_status NOT IN ('active', 'suspended') THEN
    RAISE EXCEPTION 'INVALID_STATUS: Status must be active or suspended.';
  END IF;

  SELECT tm.id, tm.status, tm.membership_type
  INTO v_tm
  FROM identity.tenant_memberships tm
  WHERE tm.tenant_id = p_tenant_id AND tm.user_id = p_user_id
    AND tm.membership_type IN ('OWNER', 'ADMIN')
  FOR UPDATE;

  IF v_tm IS NULL THEN
    RAISE EXCEPTION 'MEMBERSHIP_NOT_FOUND: Tenant administrator membership not found.';
  END IF;

  IF p_next_status = 'suspended' THEN
    SELECT count(*) INTO v_remaining
    FROM identity.tenant_memberships tm
    WHERE tm.tenant_id = p_tenant_id
      AND tm.membership_type IN ('OWNER', 'ADMIN')
      AND tm.status = 'active'
      AND tm.id <> v_tm.id;
    IF v_remaining < 1 THEN
      RAISE EXCEPTION 'LAST_ADMIN_PROTECTED: Cannot suspend the last active administrator for this organization.';
    END IF;
  END IF;

  UPDATE identity.tenant_memberships
  SET status = p_next_status, updated_at = now()
  WHERE id = v_tm.id;

  IF p_next_status = 'suspended' THEN
    UPDATE identity.sessions
    SET revoked_at = now(), revocation_reason = 'MEMBERSHIP_SUSPENDED', updated_at = now()
    WHERE tenant_id = p_tenant_id AND user_id = p_user_id
      AND authentication_realm = 'TENANT' AND revoked_at IS NULL;
  END IF;

  RETURN QUERY SELECT v_tm.id, v_tm.status, p_next_status;
END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION platform.list_platform_team_directory()
RETURNS TABLE (
  membership_id uuid,
  user_id uuid,
  display_name text,
  normalized_email text,
  platform_role text,
  membership_status text,
  user_status text,
  mfa_enabled boolean,
  last_login_at timestamptz,
  invitation_id uuid,
  invitation_status text,
  invitation_expires_at timestamptz,
  created_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = platform, identity, pg_catalog
AS $$
#variable_conflict use_column
BEGIN
  PERFORM platform._assert_console_caller();
  RETURN QUERY
  SELECT
    pm.id AS membership_id,
    u.id AS user_id,
    u.display_name,
    u.normalized_email,
    pm.platform_role,
    pm.status AS membership_status,
    u.status AS user_status,
    EXISTS (
      SELECT 1 FROM identity.mfa_factors mf
      WHERE mf.user_id = u.id AND mf.authentication_realm = 'PLATFORM' AND mf.status = 'ACTIVE'
    ) AS mfa_enabled,
    uc.last_login_at,
    inv.id AS invitation_id,
    CASE
      WHEN inv.id IS NULL THEN 'none'
      WHEN inv.accepted_at IS NOT NULL THEN 'accepted'
      WHEN inv.revoked_at IS NOT NULL THEN 'revoked'
      WHEN inv.expires_at <= now() THEN 'expired'
      ELSE 'pending'
    END AS invitation_status,
    inv.expires_at AS invitation_expires_at,
    pm.created_at
  FROM platform.platform_memberships pm
  INNER JOIN identity.users u ON u.id = pm.user_id
  LEFT JOIN identity.user_credentials uc ON uc.user_id = u.id AND uc.authentication_realm = 'PLATFORM'
  LEFT JOIN LATERAL (
    SELECT ai.id, ai.expires_at, ai.accepted_at, ai.revoked_at
    FROM identity.account_invitations ai
    WHERE ai.platform_membership_id = pm.id AND ai.authentication_realm = 'PLATFORM'
    ORDER BY ai.created_at DESC
    LIMIT 1
  ) inv ON true
  ORDER BY pm.created_at ASC;
END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION platform.invite_platform_staff(
  p_full_name text,
  p_email text,
  p_platform_role text,
  p_actor_user_id uuid,
  p_invitation_token_hash text,
  p_invitation_expires_at timestamptz
)
RETURNS TABLE (
  membership_id uuid,
  user_id uuid,
  invitation_id uuid
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = platform, identity, pg_catalog
AS $$
#variable_conflict use_column
DECLARE
  v_norm_email text := lower(trim(p_email));
  v_user_id uuid;
  v_pm RECORD;
  v_pm_id uuid;
  v_inv_id uuid;
BEGIN
  PERFORM platform._assert_console_caller();

  INSERT INTO identity.users (normalized_email, display_name, status)
  VALUES (v_norm_email, trim(p_full_name), 'invited')
  ON CONFLICT (normalized_email) DO UPDATE SET updated_at = now()
  RETURNING id INTO v_user_id;

  SELECT pm.id, pm.status INTO v_pm
  FROM platform.platform_memberships pm
  WHERE pm.user_id = v_user_id
  LIMIT 1;

  IF v_pm IS NOT NULL AND v_pm.status = 'active' THEN
    RAISE EXCEPTION 'CONFLICT: User already has an active Plantivo Console membership.';
  END IF;

  IF v_pm IS NULL THEN
    INSERT INTO platform.platform_memberships (user_id, platform_role, status)
    VALUES (v_user_id, p_platform_role, 'invited')
    RETURNING id INTO v_pm_id;
  ELSE
    UPDATE platform.platform_memberships
    SET platform_role = p_platform_role, status = 'invited', updated_at = now()
    WHERE id = v_pm.id
    RETURNING id INTO v_pm_id;
  END IF;

  UPDATE identity.account_invitations
  SET revoked_at = now()
  WHERE authentication_realm = 'PLATFORM' AND platform_membership_id = v_pm_id
    AND accepted_at IS NULL AND revoked_at IS NULL;

  INSERT INTO identity.account_invitations (
    user_id, authentication_realm, platform_membership_id,
    intended_role_summary, invitation_token_hash, invited_by, expires_at
  ) VALUES (
    v_user_id, 'PLATFORM', v_pm_id,
    p_platform_role, p_invitation_token_hash, p_actor_user_id, p_invitation_expires_at
  )
  RETURNING id INTO v_inv_id;

  RETURN QUERY SELECT v_pm_id, v_user_id, v_inv_id;
END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION platform.update_platform_member_role(
  p_membership_id uuid,
  p_new_role text,
  p_actor_user_id uuid
)
RETURNS TABLE (
  membership_id uuid,
  user_id uuid,
  previous_role text,
  new_role text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = platform, identity, pg_catalog
AS $$
#variable_conflict use_column
DECLARE
  v_pm RECORD;
  v_remaining integer;
BEGIN
  PERFORM platform._assert_console_caller();

  SELECT pm.* INTO v_pm
  FROM platform.platform_memberships pm
  WHERE pm.id = p_membership_id
  FOR UPDATE;

  IF v_pm IS NULL THEN
    RAISE EXCEPTION 'MEMBERSHIP_NOT_FOUND: Platform membership not found.';
  END IF;

  IF v_pm.user_id = p_actor_user_id THEN
    RAISE EXCEPTION 'SELF_MODIFICATION_FORBIDDEN: Administrators cannot modify their own platform role.';
  END IF;

  IF v_pm.platform_role = 'PLATFORM_OWNER' AND p_new_role <> 'PLATFORM_OWNER' AND v_pm.status = 'active' THEN
    SELECT count(*) INTO v_remaining
    FROM platform.platform_memberships pm
    WHERE pm.platform_role = 'PLATFORM_OWNER' AND pm.status = 'active' AND pm.id <> v_pm.id;
    IF v_remaining < 1 THEN
      RAISE EXCEPTION 'LAST_OWNER_PROTECTED: Cannot demote the last active PLATFORM_OWNER.';
    END IF;
  END IF;

  UPDATE platform.platform_memberships
  SET platform_role = p_new_role, updated_at = now()
  WHERE id = p_membership_id;

  UPDATE identity.sessions
  SET revoked_at = now(), revocation_reason = 'PLATFORM_ROLE_CHANGED', updated_at = now()
  WHERE platform_membership_id = p_membership_id AND authentication_realm = 'PLATFORM' AND revoked_at IS NULL;

  RETURN QUERY SELECT v_pm.id, v_pm.user_id, v_pm.platform_role, p_new_role;
END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION platform.set_platform_member_status(
  p_membership_id uuid,
  p_next_status text,
  p_actor_user_id uuid
)
RETURNS TABLE (
  membership_id uuid,
  user_id uuid,
  previous_status text,
  new_status text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = platform, identity, pg_catalog
AS $$
#variable_conflict use_column
DECLARE
  v_pm RECORD;
  v_remaining integer;
BEGIN
  PERFORM platform._assert_console_caller();

  IF p_next_status NOT IN ('active', 'suspended') THEN
    RAISE EXCEPTION 'INVALID_STATUS: Status must be active or suspended.';
  END IF;

  SELECT pm.* INTO v_pm
  FROM platform.platform_memberships pm
  WHERE pm.id = p_membership_id
  FOR UPDATE;

  IF v_pm IS NULL THEN
    RAISE EXCEPTION 'MEMBERSHIP_NOT_FOUND: Platform membership not found.';
  END IF;

  IF v_pm.user_id = p_actor_user_id THEN
    RAISE EXCEPTION 'SELF_MODIFICATION_FORBIDDEN: Administrators cannot suspend their own membership.';
  END IF;

  IF p_next_status = 'suspended' AND v_pm.platform_role = 'PLATFORM_OWNER' AND v_pm.status = 'active' THEN
    SELECT count(*) INTO v_remaining
    FROM platform.platform_memberships pm
    WHERE pm.platform_role = 'PLATFORM_OWNER' AND pm.status = 'active' AND pm.id <> v_pm.id;
    IF v_remaining < 1 THEN
      RAISE EXCEPTION 'LAST_OWNER_PROTECTED: Cannot suspend the last active PLATFORM_OWNER.';
    END IF;
  END IF;

  UPDATE platform.platform_memberships
  SET status = p_next_status, updated_at = now()
  WHERE id = p_membership_id;

  IF p_next_status = 'suspended' THEN
    UPDATE identity.sessions
    SET revoked_at = now(), revocation_reason = 'PLATFORM_MEMBERSHIP_SUSPENDED', updated_at = now()
    WHERE platform_membership_id = p_membership_id AND authentication_realm = 'PLATFORM' AND revoked_at IS NULL;
  END IF;

  RETURN QUERY SELECT v_pm.id, v_pm.user_id, v_pm.status, p_next_status;
END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION platform.resend_platform_staff_invitation(
  p_membership_id uuid,
  p_actor_user_id uuid,
  p_token_hash text,
  p_expires_at timestamptz
)
RETURNS TABLE (
  invitation_id uuid,
  user_id uuid,
  display_name text,
  normalized_email text,
  platform_role text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = platform, identity, pg_catalog
AS $$
#variable_conflict use_column
DECLARE
  v_pm RECORD;
  v_inv_id uuid;
BEGIN
  PERFORM platform._assert_console_caller();

  SELECT pm.id, pm.user_id, pm.platform_role, pm.status, u.display_name, u.normalized_email
  INTO v_pm
  FROM platform.platform_memberships pm
  INNER JOIN identity.users u ON u.id = pm.user_id
  WHERE pm.id = p_membership_id
  FOR UPDATE;

  IF v_pm IS NULL THEN
    RAISE EXCEPTION 'MEMBERSHIP_NOT_FOUND: Platform membership not found.';
  END IF;

  IF v_pm.status <> 'invited' THEN
    RAISE EXCEPTION 'CONFLICT: Only pending invited members can receive a resent invitation.';
  END IF;

  UPDATE identity.account_invitations
  SET revoked_at = now()
  WHERE authentication_realm = 'PLATFORM' AND platform_membership_id = p_membership_id
    AND accepted_at IS NULL AND revoked_at IS NULL;

  INSERT INTO identity.account_invitations (
    user_id, authentication_realm, platform_membership_id,
    intended_role_summary, invitation_token_hash, invited_by, expires_at
  ) VALUES (
    v_pm.user_id, 'PLATFORM', p_membership_id,
    v_pm.platform_role, p_token_hash, p_actor_user_id, p_expires_at
  )
  RETURNING id INTO v_inv_id;

  RETURN QUERY SELECT v_inv_id, v_pm.user_id, v_pm.display_name, v_pm.normalized_email, v_pm.platform_role;
END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION platform.revoke_platform_staff_invitation(p_membership_id uuid)
RETURNS TABLE (invitation_id uuid, user_id uuid)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = identity, pg_catalog
AS $$
#variable_conflict use_column
DECLARE
  v_inv RECORD;
BEGIN
  PERFORM platform._assert_console_caller();

  SELECT ai.id, ai.user_id INTO v_inv
  FROM identity.account_invitations ai
  WHERE ai.platform_membership_id = p_membership_id
    AND ai.authentication_realm = 'PLATFORM'
    AND ai.accepted_at IS NULL
    AND ai.revoked_at IS NULL
  ORDER BY ai.created_at DESC
  LIMIT 1
  FOR UPDATE;

  IF v_inv IS NULL THEN
    RAISE EXCEPTION 'INVITATION_NOT_FOUND: Pending platform invitation not found.';
  END IF;

  UPDATE identity.account_invitations SET revoked_at = now() WHERE id = v_inv.id;
  RETURN QUERY SELECT v_inv.id, v_inv.user_id;
END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION platform.list_platform_sessions_admin()
RETURNS TABLE (
  session_id uuid,
  user_id uuid,
  display_name text,
  normalized_email text,
  platform_role text,
  device_label text,
  browser_family text,
  operating_system text,
  network_reference text,
  authentication_level text,
  authenticated_at timestamptz,
  last_activity_at timestamptz,
  idle_expires_at timestamptz,
  status text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = platform, identity, pg_catalog
AS $$
#variable_conflict use_column
BEGIN
  PERFORM platform._assert_console_caller();
  RETURN QUERY
  SELECT
    s.id AS session_id,
    s.user_id,
    u.display_name,
    u.normalized_email,
    pm.platform_role,
    s.device_label,
    s.browser_family,
    s.operating_system,
    s.network_reference,
    s.authentication_level,
    s.authenticated_at,
    s.last_activity_at,
    s.idle_expires_at,
    CASE
      WHEN s.revoked_at IS NOT NULL THEN 'revoked'
      WHEN s.idle_expires_at <= now() OR s.absolute_expires_at <= now() THEN 'expired'
      ELSE 'active'
    END AS status
  FROM identity.sessions s
  INNER JOIN identity.users u ON u.id = s.user_id
  INNER JOIN platform.platform_memberships pm ON pm.id = s.platform_membership_id
  WHERE s.authentication_realm = 'PLATFORM'
  ORDER BY s.last_activity_at DESC
  LIMIT 100;
END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION platform.revoke_platform_session_admin(p_session_id uuid)
RETURNS TABLE (session_id uuid, user_id uuid)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = identity, pg_catalog
AS $$
#variable_conflict use_column
DECLARE
  v_row RECORD;
BEGIN
  PERFORM platform._assert_console_caller();

  SELECT s.id, s.user_id INTO v_row
  FROM identity.sessions s
  WHERE s.id = p_session_id AND s.authentication_realm = 'PLATFORM'
  FOR UPDATE;

  IF v_row IS NULL THEN
    RAISE EXCEPTION 'NOT_FOUND: Platform session not found.';
  END IF;

  UPDATE identity.sessions
  SET revoked_at = COALESCE(revoked_at, now()),
      revocation_reason = COALESCE(revocation_reason, 'ADMIN_REVOKED'),
      updated_at = now()
  WHERE id = v_row.id;

  RETURN QUERY SELECT v_row.id, v_row.user_id;
END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION platform.list_pgboss_queue_summary()
RETURNS TABLE (
  queue_name text,
  active_count integer,
  retry_count integer,
  failed_count integer,
  completed_count integer
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pgboss, pg_catalog
AS $$
#variable_conflict use_column
BEGIN
  PERFORM platform._assert_console_caller();
  RETURN QUERY
  SELECT
    q.name AS queue_name,
    COALESCE(q.active_count, 0)::integer,
    COALESCE((SELECT count(*) FROM pgboss.job j WHERE j.name = q.name AND j.state = 'retry'), 0)::integer,
    COALESCE(q.failed_count, 0)::integer,
    COALESCE((SELECT count(*) FROM pgboss.job j WHERE j.name = q.name AND j.state = 'completed'), 0)::integer
  FROM pgboss.queue q
  ORDER BY q.name ASC;
END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION platform.list_pgboss_jobs(
  p_queue_filter text DEFAULT NULL,
  p_status_filter text DEFAULT NULL,
  p_tenant_id uuid DEFAULT NULL,
  p_limit integer DEFAULT 50
)
RETURNS TABLE (
  job_id uuid,
  queue_name text,
  tenant_id uuid,
  status text,
  attempt_count integer,
  retry_limit integer,
  safe_failure_category text,
  created_at timestamptz,
  started_at timestamptz,
  completed_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pgboss, pg_catalog
AS $$
#variable_conflict use_column
BEGIN
  PERFORM platform._assert_console_caller();
  RETURN QUERY
  SELECT
    j.id AS job_id,
    j.name AS queue_name,
    CASE
      WHEN (j.data->>'tenantId') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        THEN (j.data->>'tenantId')::uuid
      ELSE NULL
    END AS tenant_id,
    j.state::text AS status,
    j.retry_count::integer AS attempt_count,
    j.retry_limit::integer AS retry_limit,
    CASE
      WHEN j.state::text = 'failed' THEN COALESCE(NULLIF(j.output->>'code', ''), 'PROCESSING_FAILED')
      ELSE NULL
    END AS safe_failure_category,
    j.created_on AS created_at,
    j.started_on AS started_at,
    j.completed_on AS completed_at
  FROM pgboss.job j
  WHERE (p_queue_filter IS NULL OR j.name = p_queue_filter)
    AND (p_status_filter IS NULL OR j.state::text = p_status_filter)
    AND (
      p_tenant_id IS NULL OR (
        (j.data->>'tenantId') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        AND (j.data->>'tenantId')::uuid = p_tenant_id
      )
    )
  ORDER BY j.created_on DESC
  LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 50), 100));
END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION platform.retry_allowlisted_pgboss_job(
  p_queue_name text,
  p_job_id uuid
)
RETURNS TABLE (
  job_id uuid,
  queue_name text,
  new_state text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pgboss, pg_catalog
AS $$
#variable_conflict use_column
DECLARE
  v_job RECORD;
BEGIN
  PERFORM platform._assert_console_caller();

  IF p_queue_name NOT IN ('tenant-verification', 'platform-notifications') THEN
    RAISE EXCEPTION 'JOB_RETRY_NOT_ALLOWLISTED: Queue % cannot be manually retried from Console.', p_queue_name;
  END IF;

  SELECT j.id, j.name, j.state::text AS state_text
  INTO v_job
  FROM pgboss.job j
  WHERE j.name = p_queue_name AND j.id = p_job_id
  FOR UPDATE;

  IF v_job IS NULL THEN
    RAISE EXCEPTION 'NOT_FOUND: Background job % not found in queue %.', p_job_id, p_queue_name;
  END IF;

  IF v_job.state_text NOT IN ('failed', 'cancelled') THEN
    RAISE EXCEPTION 'CONFLICT: Only failed or cancelled jobs can be retried (current state: %).', v_job.state_text;
  END IF;

  UPDATE pgboss.job
  SET state = 'retry'::pgboss.job_state,
      retry_limit = retry_limit + 1,
      start_after = now(),
      completed_on = NULL
  WHERE name = p_queue_name AND id = p_job_id;

  RETURN QUERY SELECT v_job.id, v_job.name, 'retry'::text;
END;
$$;
--> statement-breakpoint

-- 4. Lock down function execution strictly to Platform Console caller & owner
DO $$
BEGIN
  REVOKE ALL ON FUNCTION platform._assert_console_caller() FROM PUBLIC;
  REVOKE ALL ON FUNCTION platform.get_global_console_counts() FROM PUBLIC;
  REVOKE ALL ON FUNCTION platform.get_per_tenant_aggregate_counts() FROM PUBLIC;
  REVOKE ALL ON FUNCTION platform.get_tenant_company_metadata(uuid) FROM PUBLIC;
  REVOKE ALL ON FUNCTION platform.list_tenant_admin_directory(uuid) FROM PUBLIC;
  REVOKE ALL ON FUNCTION platform.get_tenant_security_summary(uuid) FROM PUBLIC;
  REVOKE ALL ON FUNCTION platform.list_tenant_recent_security_events(uuid, integer) FROM PUBLIC;
  REVOKE ALL ON FUNCTION platform.provision_tenant_workspace(uuid, text, text, text, text, text, text, text, text, text, text, text, text, text, text, text, text, uuid, text, text, timestamptz, timestamptz, timestamptz, text, text, text, text, boolean, text, timestamptz) FROM PUBLIC;
  REVOKE ALL ON FUNCTION platform.transition_tenant_lifecycle(uuid, text, text, text, uuid, text, integer) FROM PUBLIC;
  REVOKE ALL ON FUNCTION platform.invite_tenant_administrator(uuid, uuid, text, text, text, text, uuid, text, timestamptz) FROM PUBLIC;
  REVOKE ALL ON FUNCTION platform.resend_tenant_admin_invitation(uuid, uuid, text, timestamptz) FROM PUBLIC;
  REVOKE ALL ON FUNCTION platform.revoke_tenant_admin_invitation(uuid) FROM PUBLIC;
  REVOKE ALL ON FUNCTION platform.set_tenant_admin_membership_status(uuid, uuid, text) FROM PUBLIC;
  REVOKE ALL ON FUNCTION platform.list_platform_team_directory() FROM PUBLIC;
  REVOKE ALL ON FUNCTION platform.invite_platform_staff(text, text, text, uuid, text, timestamptz) FROM PUBLIC;
  REVOKE ALL ON FUNCTION platform.update_platform_member_role(uuid, text, uuid) FROM PUBLIC;
  REVOKE ALL ON FUNCTION platform.set_platform_member_status(uuid, text, uuid) FROM PUBLIC;
  REVOKE ALL ON FUNCTION platform.resend_platform_staff_invitation(uuid, uuid, text, timestamptz) FROM PUBLIC;
  REVOKE ALL ON FUNCTION platform.revoke_platform_staff_invitation(uuid) FROM PUBLIC;
  REVOKE ALL ON FUNCTION platform.list_platform_sessions_admin() FROM PUBLIC;
  REVOKE ALL ON FUNCTION platform.revoke_platform_session_admin(uuid) FROM PUBLIC;
  REVOKE ALL ON FUNCTION platform.list_pgboss_queue_summary() FROM PUBLIC;
  REVOKE ALL ON FUNCTION platform.list_pgboss_jobs(text, text, uuid, integer) FROM PUBLIC;
  REVOKE ALL ON FUNCTION platform.retry_allowlisted_pgboss_job(text, uuid) FROM PUBLIC;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'plantivo_platform_api')
     AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'plantivo_owner') THEN
    GRANT EXECUTE ON FUNCTION platform._assert_console_caller() TO plantivo_platform_api, plantivo_owner;
    GRANT EXECUTE ON FUNCTION platform.get_global_console_counts() TO plantivo_platform_api, plantivo_owner;
    GRANT EXECUTE ON FUNCTION platform.get_per_tenant_aggregate_counts() TO plantivo_platform_api, plantivo_owner;
    GRANT EXECUTE ON FUNCTION platform.get_tenant_company_metadata(uuid) TO plantivo_platform_api, plantivo_owner;
    GRANT EXECUTE ON FUNCTION platform.list_tenant_admin_directory(uuid) TO plantivo_platform_api, plantivo_owner;
    GRANT EXECUTE ON FUNCTION platform.get_tenant_security_summary(uuid) TO plantivo_platform_api, plantivo_owner;
    GRANT EXECUTE ON FUNCTION platform.list_tenant_recent_security_events(uuid, integer) TO plantivo_platform_api, plantivo_owner;
    GRANT EXECUTE ON FUNCTION platform.provision_tenant_workspace(uuid, text, text, text, text, text, text, text, text, text, text, text, text, text, text, text, text, uuid, text, text, timestamptz, timestamptz, timestamptz, text, text, text, text, boolean, text, timestamptz) TO plantivo_platform_api, plantivo_owner;
    GRANT EXECUTE ON FUNCTION platform.transition_tenant_lifecycle(uuid, text, text, text, uuid, text, integer) TO plantivo_platform_api, plantivo_owner;
    GRANT EXECUTE ON FUNCTION platform.invite_tenant_administrator(uuid, uuid, text, text, text, text, uuid, text, timestamptz) TO plantivo_platform_api, plantivo_owner;
    GRANT EXECUTE ON FUNCTION platform.resend_tenant_admin_invitation(uuid, uuid, text, timestamptz) TO plantivo_platform_api, plantivo_owner;
    GRANT EXECUTE ON FUNCTION platform.revoke_tenant_admin_invitation(uuid) TO plantivo_platform_api, plantivo_owner;
    GRANT EXECUTE ON FUNCTION platform.set_tenant_admin_membership_status(uuid, uuid, text) TO plantivo_platform_api, plantivo_owner;
    GRANT EXECUTE ON FUNCTION platform.list_platform_team_directory() TO plantivo_platform_api, plantivo_owner;
    GRANT EXECUTE ON FUNCTION platform.invite_platform_staff(text, text, text, uuid, text, timestamptz) TO plantivo_platform_api, plantivo_owner;
    GRANT EXECUTE ON FUNCTION platform.update_platform_member_role(uuid, text, uuid) TO plantivo_platform_api, plantivo_owner;
    GRANT EXECUTE ON FUNCTION platform.set_platform_member_status(uuid, text, uuid) TO plantivo_platform_api, plantivo_owner;
    GRANT EXECUTE ON FUNCTION platform.resend_platform_staff_invitation(uuid, uuid, text, timestamptz) TO plantivo_platform_api, plantivo_owner;
    GRANT EXECUTE ON FUNCTION platform.revoke_platform_staff_invitation(uuid) TO plantivo_platform_api, plantivo_owner;
    GRANT EXECUTE ON FUNCTION platform.list_platform_sessions_admin() TO plantivo_platform_api, plantivo_owner;
    GRANT EXECUTE ON FUNCTION platform.revoke_platform_session_admin(uuid) TO plantivo_platform_api, plantivo_owner;
    GRANT EXECUTE ON FUNCTION platform.list_pgboss_queue_summary() TO plantivo_platform_api, plantivo_owner;
    GRANT EXECUTE ON FUNCTION platform.list_pgboss_jobs(text, text, uuid, integer) TO plantivo_platform_api, plantivo_owner;
    GRANT EXECUTE ON FUNCTION platform.retry_allowlisted_pgboss_job(text, uuid) TO plantivo_platform_api, plantivo_owner;
  END IF;
END
$$;
