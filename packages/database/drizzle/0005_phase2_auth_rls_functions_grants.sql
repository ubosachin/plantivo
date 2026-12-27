-- ==============================================================================
-- Migration 0005: Phase 2 Identity RLS Policies, Narrow Auth Bootstrap Functions,
-- Least-Privilege Role Grants & Default Platform Authentication Policy
-- ==============================================================================

-- 1. Seed Default Platform Authentication Policy Baseline
INSERT INTO identity.authentication_policies (
  policy_scope,
  tenant_id,
  mfa_required,
  mfa_required_for_admin_roles,
  session_idle_minutes,
  session_absolute_hours,
  reauth_minutes,
  failed_login_threshold,
  restriction_minutes,
  min_password_length,
  allow_email_login,
  allow_employee_id_login
)
VALUES ('PLATFORM', NULL, true, true, 15, 8, 5, 5, 15, 15, true, false)
ON CONFLICT DO NOTHING;
--> statement-breakpoint

-- 2. Enable & Force Row-Level Security on All Identity & Email Tables
ALTER TABLE identity.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity.users FORCE ROW LEVEL SECURITY;
ALTER TABLE identity.user_credentials ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity.user_credentials FORCE ROW LEVEL SECURITY;
ALTER TABLE identity.employee_identifiers ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity.employee_identifiers FORCE ROW LEVEL SECURITY;
ALTER TABLE identity.sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity.sessions FORCE ROW LEVEL SECURITY;
ALTER TABLE identity.authentication_challenges ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity.authentication_challenges FORCE ROW LEVEL SECURITY;
ALTER TABLE identity.login_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity.login_attempts FORCE ROW LEVEL SECURITY;
ALTER TABLE identity.login_restrictions ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity.login_restrictions FORCE ROW LEVEL SECURITY;
ALTER TABLE identity.password_reset_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity.password_reset_tokens FORCE ROW LEVEL SECURITY;
ALTER TABLE identity.account_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity.account_invitations FORCE ROW LEVEL SECURITY;
ALTER TABLE identity.mfa_factors ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity.mfa_factors FORCE ROW LEVEL SECURITY;
ALTER TABLE identity.mfa_recovery_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity.mfa_recovery_codes FORCE ROW LEVEL SECURITY;
ALTER TABLE identity.security_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity.security_events FORCE ROW LEVEL SECURITY;
ALTER TABLE identity.authentication_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity.authentication_policies FORCE ROW LEVEL SECURITY;
ALTER TABLE jobs.email_deliveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE jobs.email_deliveries FORCE ROW LEVEL SECURITY;
--> statement-breakpoint

-- 3. Narrow SECURITY DEFINER Functions for Realm-Separated Authentication Bootstrap
-- Each function sets an explicit safe search_path, returns only required columns,
-- and validates session_user against the intended authentication realm.

CREATE OR REPLACE FUNCTION identity._assert_realm_caller(p_expected_realm text)
RETURNS void
LANGUAGE plpgsql
STABLE
AS $$
BEGIN
  IF p_expected_realm NOT IN ('PLATFORM', 'TENANT') THEN
    RAISE EXCEPTION 'Invalid authentication realm';
  END IF;
  IF session_user = 'plantivo_api' AND p_expected_realm <> 'TENANT' THEN
    RAISE EXCEPTION 'Role plantivo_api cannot invoke PLATFORM authentication bootstrap';
  END IF;
  IF session_user = 'plantivo_platform_api' AND p_expected_realm <> 'PLATFORM' THEN
    RAISE EXCEPTION 'Role plantivo_platform_api cannot invoke TENANT authentication bootstrap';
  END IF;
END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION identity.platform_lookup_auth_user(p_normalized_email text)
RETURNS TABLE (
  user_id uuid,
  normalized_email text,
  display_name text,
  user_status text,
  platform_membership_id uuid,
  platform_role text,
  membership_status text,
  valid_from timestamptz,
  valid_until timestamptz,
  password_hash text,
  password_changed_at timestamptz,
  must_change_password boolean,
  credential_version integer,
  last_login_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = identity, platform, pg_catalog
AS $$
BEGIN
  PERFORM identity._assert_realm_caller('PLATFORM');
  RETURN QUERY
  SELECT
    u.id AS user_id,
    u.normalized_email,
    u.display_name,
    u.status AS user_status,
    pm.id AS platform_membership_id,
    pm.platform_role,
    pm.status AS membership_status,
    pm.valid_from,
    pm.valid_until,
    uc.password_hash,
    uc.password_changed_at,
    COALESCE(uc.must_change_password, false) AS must_change_password,
    uc.credential_version,
    uc.last_login_at
  FROM identity.users u
  LEFT JOIN platform.platform_memberships pm
    ON pm.user_id = u.id
  LEFT JOIN identity.user_credentials uc
    ON uc.user_id = u.id AND uc.authentication_realm = 'PLATFORM'
  WHERE u.normalized_email = lower(trim(coalesce(p_normalized_email, '')))
  ORDER BY CASE WHEN pm.status = 'active' THEN 0 WHEN pm.status = 'invited' THEN 1 ELSE 2 END, pm.created_at ASC
  LIMIT 1;
END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION identity.platform_lookup_session(p_token_hash text)
RETURNS TABLE (
  session_id uuid,
  user_id uuid,
  normalized_email text,
  display_name text,
  user_status text,
  platform_membership_id uuid,
  platform_role text,
  membership_status text,
  authentication_level text,
  credential_version integer,
  current_credential_version integer,
  password_changed_at timestamptz,
  must_change_password boolean,
  last_login_at timestamptz,
  csrf_token_hash text,
  device_label text,
  browser_family text,
  operating_system text,
  network_reference text,
  authenticated_at timestamptz,
  last_reauthenticated_at timestamptz,
  last_activity_at timestamptz,
  idle_expires_at timestamptz,
  absolute_expires_at timestamptz,
  revoked_at timestamptz,
  revocation_reason text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = identity, platform, pg_catalog
AS $$
BEGIN
  PERFORM identity._assert_realm_caller('PLATFORM');
  RETURN QUERY
  SELECT
    s.id AS session_id,
    s.user_id,
    u.normalized_email,
    u.display_name,
    u.status AS user_status,
    s.platform_membership_id,
    pm.platform_role,
    pm.status AS membership_status,
    s.authentication_level,
    s.credential_version,
    COALESCE(uc.credential_version, s.credential_version) AS current_credential_version,
    uc.password_changed_at,
    COALESCE(uc.must_change_password, false) AS must_change_password,
    uc.last_login_at,
    s.csrf_token_hash,
    s.device_label,
    s.browser_family,
    s.operating_system,
    s.network_reference,
    s.authenticated_at,
    s.last_reauthenticated_at,
    s.last_activity_at,
    s.idle_expires_at,
    s.absolute_expires_at,
    s.revoked_at,
    s.revocation_reason
  FROM identity.sessions s
  INNER JOIN identity.users u ON u.id = s.user_id
  INNER JOIN platform.platform_memberships pm ON pm.id = s.platform_membership_id AND pm.user_id = s.user_id
  LEFT JOIN identity.user_credentials uc ON uc.user_id = s.user_id AND uc.authentication_realm = 'PLATFORM'
  WHERE s.authentication_realm = 'PLATFORM'
    AND s.session_token_hash = p_token_hash
  LIMIT 1;
END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION identity.platform_lookup_challenge(p_token_hash text)
RETURNS TABLE (
  challenge_id uuid,
  user_id uuid,
  challenge_type text,
  challenge_metadata jsonb,
  expires_at timestamptz,
  consumed_at timestamptz,
  attempt_count integer
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = identity, pg_catalog
AS $$
BEGIN
  PERFORM identity._assert_realm_caller('PLATFORM');
  RETURN QUERY
  SELECT
    ac.id,
    ac.user_id,
    ac.challenge_type,
    ac.challenge_metadata,
    ac.expires_at,
    ac.consumed_at,
    ac.attempt_count
  FROM identity.authentication_challenges ac
  WHERE ac.authentication_realm = 'PLATFORM'
    AND ac.challenge_token_hash = p_token_hash
  LIMIT 1;
END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION identity.platform_consume_challenge(p_token_hash text, p_expected_type text)
RETURNS TABLE (
  challenge_id uuid,
  user_id uuid,
  challenge_type text,
  challenge_metadata jsonb
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = identity, pg_catalog
AS $$
BEGIN
  PERFORM identity._assert_realm_caller('PLATFORM');
  RETURN QUERY
  UPDATE identity.authentication_challenges ac
  SET consumed_at = now()
  WHERE ac.authentication_realm = 'PLATFORM'
    AND ac.challenge_token_hash = p_token_hash
    AND ac.challenge_type = p_expected_type
    AND ac.consumed_at IS NULL
    AND ac.expires_at > now()
  RETURNING ac.id, ac.user_id, ac.challenge_type, ac.challenge_metadata;
END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION identity.platform_create_reset_token(
  p_user_id uuid,
  p_token_hash text,
  p_expires_at timestamptz
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = identity, pg_catalog
AS $$
DECLARE
  v_id uuid;
BEGIN
  PERFORM identity._assert_realm_caller('PLATFORM');
  UPDATE identity.password_reset_tokens
  SET revoked_at = now()
  WHERE user_id = p_user_id
    AND authentication_realm = 'PLATFORM'
    AND consumed_at IS NULL
    AND revoked_at IS NULL;

  INSERT INTO identity.password_reset_tokens (
    user_id, authentication_realm, token_hash, expires_at
  ) VALUES (
    p_user_id, 'PLATFORM', p_token_hash, p_expires_at
  )
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION identity.platform_lookup_reset_token(p_token_hash text)
RETURNS TABLE (
  token_id uuid,
  user_id uuid,
  expires_at timestamptz,
  consumed_at timestamptz,
  revoked_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = identity, pg_catalog
AS $$
BEGIN
  PERFORM identity._assert_realm_caller('PLATFORM');
  RETURN QUERY
  SELECT prt.id, prt.user_id, prt.expires_at, prt.consumed_at, prt.revoked_at
  FROM identity.password_reset_tokens prt
  WHERE prt.authentication_realm = 'PLATFORM'
    AND prt.token_hash = p_token_hash
  LIMIT 1;
END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION identity.platform_consume_reset_token(
  p_token_hash text,
  p_new_password_hash text
)
RETURNS TABLE (
  user_id uuid,
  normalized_email text,
  display_name text,
  credential_version integer
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = identity, pg_catalog
AS $$
DECLARE
  v_user_id uuid;
BEGIN
  PERFORM identity._assert_realm_caller('PLATFORM');

  UPDATE identity.password_reset_tokens prt
  SET consumed_at = now()
  WHERE prt.authentication_realm = 'PLATFORM'
    AND prt.token_hash = p_token_hash
    AND prt.consumed_at IS NULL
    AND prt.revoked_at IS NULL
    AND prt.expires_at > now()
  RETURNING prt.user_id INTO v_user_id;

  IF v_user_id IS NULL THEN
    RETURN;
  END IF;

  INSERT INTO identity.user_credentials (
    user_id, authentication_realm, password_hash, password_changed_at, must_change_password, credential_version
  ) VALUES (
    v_user_id, 'PLATFORM', p_new_password_hash, now(), false, 1
  )
  ON CONFLICT (user_id, authentication_realm)
  DO UPDATE SET
    password_hash = EXCLUDED.password_hash,
    password_changed_at = now(),
    must_change_password = false,
    credential_version = identity.user_credentials.credential_version + 1,
    updated_at = now();

  UPDATE identity.sessions
  SET revoked_at = now(), revocation_reason = 'PASSWORD_RESET', updated_at = now()
  WHERE user_id = v_user_id
    AND authentication_realm = 'PLATFORM'
    AND revoked_at IS NULL;

  UPDATE identity.authentication_challenges
  SET consumed_at = now()
  WHERE user_id = v_user_id
    AND authentication_realm = 'PLATFORM'
    AND consumed_at IS NULL;

  RETURN QUERY
  SELECT u.id, u.normalized_email, u.display_name, uc.credential_version
  FROM identity.users u
  INNER JOIN identity.user_credentials uc ON uc.user_id = u.id AND uc.authentication_realm = 'PLATFORM'
  WHERE u.id = v_user_id;
END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION identity.platform_lookup_invitation(p_token_hash text)
RETURNS TABLE (
  invitation_id uuid,
  user_id uuid,
  normalized_email text,
  display_name text,
  user_status text,
  platform_membership_id uuid,
  platform_role text,
  membership_status text,
  intended_role_summary text,
  has_credentials boolean,
  has_active_mfa boolean,
  expires_at timestamptz,
  accepted_at timestamptz,
  revoked_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = identity, platform, pg_catalog
AS $$
BEGIN
  PERFORM identity._assert_realm_caller('PLATFORM');
  RETURN QUERY
  SELECT
    ai.id AS invitation_id,
    ai.user_id,
    u.normalized_email,
    u.display_name,
    u.status AS user_status,
    ai.platform_membership_id,
    pm.platform_role,
    pm.status AS membership_status,
    ai.intended_role_summary,
    EXISTS (
      SELECT 1 FROM identity.user_credentials uc
      WHERE uc.user_id = ai.user_id AND uc.authentication_realm = 'PLATFORM'
    ) AS has_credentials,
    EXISTS (
      SELECT 1 FROM identity.mfa_factors mf
      WHERE mf.user_id = ai.user_id AND mf.authentication_realm = 'PLATFORM' AND mf.status = 'ACTIVE'
    ) AS has_active_mfa,
    ai.expires_at,
    ai.accepted_at,
    ai.revoked_at
  FROM identity.account_invitations ai
  INNER JOIN identity.users u ON u.id = ai.user_id
  INNER JOIN platform.platform_memberships pm ON pm.id = ai.platform_membership_id AND pm.user_id = ai.user_id
  WHERE ai.authentication_realm = 'PLATFORM'
    AND ai.invitation_token_hash = p_token_hash
  LIMIT 1;
END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION identity.platform_accept_invitation(
  p_token_hash text,
  p_new_password_hash text DEFAULT NULL
)
RETURNS TABLE (
  invitation_id uuid,
  user_id uuid,
  normalized_email text,
  display_name text,
  platform_membership_id uuid,
  platform_role text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = identity, platform, pg_catalog
AS $$
DECLARE
  v_inv RECORD;
  v_has_cred boolean;
BEGIN
  PERFORM identity._assert_realm_caller('PLATFORM');

  SELECT ai.id, ai.user_id, ai.platform_membership_id
  INTO v_inv
  FROM identity.account_invitations ai
  WHERE ai.authentication_realm = 'PLATFORM'
    AND ai.invitation_token_hash = p_token_hash
    AND ai.accepted_at IS NULL
    AND ai.revoked_at IS NULL
    AND ai.expires_at > now()
  FOR UPDATE;

  IF v_inv IS NULL THEN
    RETURN;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM identity.user_credentials uc
    WHERE uc.user_id = v_inv.user_id AND uc.authentication_realm = 'PLATFORM'
  ) INTO v_has_cred;

  IF NOT v_has_cred THEN
    IF p_new_password_hash IS NULL OR length(p_new_password_hash) < 10 THEN
      RAISE EXCEPTION 'Password hash required for first-time account activation';
    END IF;
    INSERT INTO identity.user_credentials (
      user_id, authentication_realm, password_hash, password_changed_at, must_change_password, credential_version
    ) VALUES (
      v_inv.user_id, 'PLATFORM', p_new_password_hash, now(), false, 1
    );
  END IF;

  UPDATE identity.users
  SET status = CASE WHEN status = 'invited' THEN 'active' ELSE status END,
      updated_at = now()
  WHERE id = v_inv.user_id;

  UPDATE platform.platform_memberships
  SET status = CASE WHEN status = 'invited' THEN 'active' ELSE status END,
      updated_at = now()
  WHERE id = v_inv.platform_membership_id;

  UPDATE identity.account_invitations
  SET accepted_at = now()
  WHERE id = v_inv.id;

  RETURN QUERY
  SELECT
    v_inv.id,
    u.id,
    u.normalized_email,
    u.display_name,
    pm.id,
    pm.platform_role
  FROM identity.users u
  INNER JOIN platform.platform_memberships pm ON pm.id = v_inv.platform_membership_id
  WHERE u.id = v_inv.user_id;
END;
$$;
--> statement-breakpoint

-- TENANT REALM FUNCTIONS (accessible only to plantivo_api, owner, migrator)

CREATE OR REPLACE FUNCTION identity.tenant_resolve_org_by_code(p_code text)
RETURNS TABLE (
  tenant_id uuid,
  tenant_code text,
  slug text,
  display_name text,
  status text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = identity, platform, pg_catalog
AS $$
BEGIN
  PERFORM identity._assert_realm_caller('TENANT');
  RETURN QUERY
  SELECT t.id, t.tenant_code, t.slug, t.display_name, t.status
  FROM platform.tenants t
  WHERE (upper(t.tenant_code) = upper(trim(coalesce(p_code, '')))
     OR lower(t.slug) = lower(trim(coalesce(p_code, ''))))
    AND t.status <> 'ARCHIVED'
  LIMIT 1;
END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION identity.tenant_lookup_user_by_email(p_normalized_email text)
RETURNS TABLE (
  user_id uuid,
  normalized_email text,
  display_name text,
  user_status text,
  password_hash text,
  password_changed_at timestamptz,
  must_change_password boolean,
  credential_version integer,
  last_login_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = identity, pg_catalog
AS $$
BEGIN
  PERFORM identity._assert_realm_caller('TENANT');
  RETURN QUERY
  SELECT
    u.id AS user_id,
    u.normalized_email,
    u.display_name,
    u.status AS user_status,
    uc.password_hash,
    uc.password_changed_at,
    COALESCE(uc.must_change_password, false) AS must_change_password,
    uc.credential_version,
    uc.last_login_at
  FROM identity.users u
  LEFT JOIN identity.user_credentials uc
    ON uc.user_id = u.id AND uc.authentication_realm = 'TENANT'
  WHERE u.normalized_email = lower(trim(coalesce(p_normalized_email, '')))
  LIMIT 1;
END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION identity.tenant_lookup_employee(
  p_tenant_id uuid,
  p_company_code text,
  p_employee_code text
)
RETURNS TABLE (
  user_id uuid,
  normalized_email text,
  display_name text,
  user_status text,
  tenant_id uuid,
  company_id uuid,
  company_code text,
  company_status text,
  tenant_membership_id uuid,
  tenant_membership_status text,
  company_membership_id uuid,
  company_membership_status text,
  employee_identifier_id uuid,
  employee_code text,
  employee_status text,
  password_hash text,
  password_changed_at timestamptz,
  must_change_password boolean,
  credential_version integer,
  last_login_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = identity, platform, core, pg_catalog
AS $$
BEGIN
  PERFORM identity._assert_realm_caller('TENANT');
  RETURN QUERY
  SELECT
    u.id AS user_id,
    u.normalized_email,
    u.display_name,
    u.status AS user_status,
    ei.tenant_id,
    ei.company_id,
    c.company_code,
    c.status AS company_status,
    tm.id AS tenant_membership_id,
    tm.status AS tenant_membership_status,
    cm.id AS company_membership_id,
    cm.status AS company_membership_status,
    ei.id AS employee_identifier_id,
    ei.employee_code,
    ei.status AS employee_status,
    uc.password_hash,
    uc.password_changed_at,
    COALESCE(uc.must_change_password, false) AS must_change_password,
    uc.credential_version,
    uc.last_login_at
  FROM identity.employee_identifiers ei
  INNER JOIN core.companies c ON c.tenant_id = ei.tenant_id AND c.id = ei.company_id
  INNER JOIN identity.company_memberships cm ON cm.tenant_id = ei.tenant_id AND cm.company_id = ei.company_id AND cm.id = ei.company_membership_id
  INNER JOIN identity.tenant_memberships tm ON tm.tenant_id = ei.tenant_id AND tm.id = cm.tenant_membership_id
  INNER JOIN identity.users u ON u.id = cm.user_id
  LEFT JOIN identity.user_credentials uc ON uc.user_id = u.id AND uc.authentication_realm = 'TENANT'
  WHERE ei.tenant_id = p_tenant_id
    AND ei.normalized_employee_code = upper(trim(coalesce(p_employee_code, '')))
    AND (p_company_code IS NULL OR upper(c.company_code) = upper(trim(p_company_code)));
END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION identity.tenant_list_user_memberships(p_user_id uuid)
RETURNS TABLE (
  tenant_id uuid,
  tenant_code text,
  slug text,
  display_name text,
  tenant_status text,
  primary_hostname text,
  logo_object_key text,
  tenant_membership_id uuid,
  membership_type text,
  membership_status text,
  company_count bigint,
  policy_mfa_required boolean,
  policy_mfa_admin_roles boolean,
  subscription_status text,
  current_period_end timestamptz,
  trial_ends_at timestamptz,
  grace_period_ends_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = identity, platform, core, pg_catalog
AS $$
BEGIN
  PERFORM identity._assert_realm_caller('TENANT');
  RETURN QUERY
  SELECT
    t.id AS tenant_id,
    t.tenant_code,
    t.slug,
    t.display_name,
    t.status AS tenant_status,
    (
      SELECT td.hostname FROM platform.tenant_domains td
      WHERE td.tenant_id = t.id AND td.verification_status = 'VERIFIED'
      ORDER BY td.is_primary DESC, td.created_at ASC
      LIMIT 1
    ) AS primary_hostname,
    tb.logo_object_key,
    tm.id AS tenant_membership_id,
    tm.membership_type,
    tm.status AS membership_status,
    (
      SELECT count(*)
      FROM identity.company_memberships cm
      INNER JOIN core.companies c ON c.tenant_id = cm.tenant_id AND c.id = cm.company_id
      WHERE cm.tenant_id = t.id AND cm.user_id = p_user_id AND cm.status = 'active' AND c.status = 'active'
    ) AS company_count,
    COALESCE(ap.mfa_required, false) AS policy_mfa_required,
    COALESCE(ap.mfa_required_for_admin_roles, true) AS policy_mfa_admin_roles,
    s.subscription_status,
    s.current_period_end,
    s.trial_ends_at,
    s.grace_period_ends_at
  FROM identity.tenant_memberships tm
  INNER JOIN platform.tenants t ON t.id = tm.tenant_id
  LEFT JOIN platform.tenant_branding tb ON tb.tenant_id = t.id
  LEFT JOIN identity.authentication_policies ap ON ap.policy_scope = 'TENANT' AND ap.tenant_id = t.id
  LEFT JOIN platform.subscriptions s ON s.tenant_id = t.id
  WHERE tm.user_id = p_user_id
  ORDER BY t.display_name ASC, s.created_at DESC NULLS LAST;
END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION identity.tenant_list_user_companies(p_user_id uuid, p_tenant_id uuid)
RETURNS TABLE (
  company_id uuid,
  company_code text,
  legal_name text,
  display_name text,
  company_status text,
  company_membership_id uuid,
  company_membership_status text,
  employee_code text,
  role_summary text,
  plant_summary text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = identity, core, pg_catalog
AS $$
BEGIN
  PERFORM identity._assert_realm_caller('TENANT');
  RETURN QUERY
  SELECT
    c.id AS company_id,
    c.company_code,
    c.legal_name,
    c.display_name,
    c.status AS company_status,
    cm.id AS company_membership_id,
    cm.status AS company_membership_status,
    ei.employee_code,
    COALESCE((
      SELECT string_agg(DISTINCT r.role_code, ', ')
      FROM identity.user_role_assignments ura
      INNER JOIN identity.roles r ON r.id = ura.role_id AND r.tenant_id = ura.tenant_id
      WHERE ura.tenant_id = p_tenant_id
        AND ura.tenant_membership_id = cm.tenant_membership_id
        AND (ura.company_id IS NULL OR ura.company_id = c.id)
        AND r.status = 'active'
    ), 'Member') AS role_summary,
    (
      SELECT string_agg(DISTINCT p.name, ', ')
      FROM core.plants p
      WHERE p.tenant_id = p_tenant_id AND p.company_id = c.id AND p.status = 'active'
    ) AS plant_summary
  FROM identity.company_memberships cm
  INNER JOIN core.companies c ON c.tenant_id = cm.tenant_id AND c.id = cm.company_id
  LEFT JOIN identity.employee_identifiers ei ON ei.company_membership_id = cm.id AND ei.status = 'active'
  WHERE cm.user_id = p_user_id
    AND cm.tenant_id = p_tenant_id
  ORDER BY c.display_name ASC;
END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION identity.tenant_lookup_session(p_token_hash text)
RETURNS TABLE (
  session_id uuid,
  user_id uuid,
  normalized_email text,
  display_name text,
  user_status text,
  tenant_id uuid,
  tenant_code text,
  tenant_slug text,
  tenant_display_name text,
  tenant_status text,
  tenant_timezone text,
  active_company_id uuid,
  authentication_level text,
  credential_version integer,
  current_credential_version integer,
  password_changed_at timestamptz,
  must_change_password boolean,
  last_login_at timestamptz,
  csrf_token_hash text,
  device_label text,
  browser_family text,
  operating_system text,
  network_reference text,
  authenticated_at timestamptz,
  last_reauthenticated_at timestamptz,
  last_activity_at timestamptz,
  idle_expires_at timestamptz,
  absolute_expires_at timestamptz,
  revoked_at timestamptz,
  revocation_reason text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = identity, platform, pg_catalog
AS $$
BEGIN
  PERFORM identity._assert_realm_caller('TENANT');
  RETURN QUERY
  SELECT
    s.id AS session_id,
    s.user_id,
    u.normalized_email,
    u.display_name,
    u.status AS user_status,
    s.tenant_id,
    t.tenant_code,
    t.slug AS tenant_slug,
    t.display_name AS tenant_display_name,
    t.status AS tenant_status,
    t.default_timezone AS tenant_timezone,
    s.active_company_id,
    s.authentication_level,
    s.credential_version,
    COALESCE(uc.credential_version, s.credential_version) AS current_credential_version,
    uc.password_changed_at,
    COALESCE(uc.must_change_password, false) AS must_change_password,
    uc.last_login_at,
    s.csrf_token_hash,
    s.device_label,
    s.browser_family,
    s.operating_system,
    s.network_reference,
    s.authenticated_at,
    s.last_reauthenticated_at,
    s.last_activity_at,
    s.idle_expires_at,
    s.absolute_expires_at,
    s.revoked_at,
    s.revocation_reason
  FROM identity.sessions s
  INNER JOIN identity.users u ON u.id = s.user_id
  INNER JOIN platform.tenants t ON t.id = s.tenant_id
  LEFT JOIN identity.user_credentials uc ON uc.user_id = s.user_id AND uc.authentication_realm = 'TENANT'
  WHERE s.authentication_realm = 'TENANT'
    AND s.session_token_hash = p_token_hash
  LIMIT 1;
END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION identity.tenant_lookup_challenge(p_token_hash text)
RETURNS TABLE (
  challenge_id uuid,
  user_id uuid,
  tenant_id uuid,
  company_id uuid,
  challenge_type text,
  challenge_metadata jsonb,
  expires_at timestamptz,
  consumed_at timestamptz,
  attempt_count integer
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = identity, pg_catalog
AS $$
BEGIN
  PERFORM identity._assert_realm_caller('TENANT');
  RETURN QUERY
  SELECT
    ac.id,
    ac.user_id,
    ac.tenant_id,
    ac.company_id,
    ac.challenge_type,
    ac.challenge_metadata,
    ac.expires_at,
    ac.consumed_at,
    ac.attempt_count
  FROM identity.authentication_challenges ac
  WHERE ac.authentication_realm = 'TENANT'
    AND ac.challenge_token_hash = p_token_hash
  LIMIT 1;
END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION identity.tenant_consume_challenge(p_token_hash text, p_expected_type text)
RETURNS TABLE (
  challenge_id uuid,
  user_id uuid,
  tenant_id uuid,
  company_id uuid,
  challenge_type text,
  challenge_metadata jsonb
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = identity, pg_catalog
AS $$
BEGIN
  PERFORM identity._assert_realm_caller('TENANT');
  RETURN QUERY
  UPDATE identity.authentication_challenges ac
  SET consumed_at = now()
  WHERE ac.authentication_realm = 'TENANT'
    AND ac.challenge_token_hash = p_token_hash
    AND ac.challenge_type = p_expected_type
    AND ac.consumed_at IS NULL
    AND ac.expires_at > now()
  RETURNING ac.id, ac.user_id, ac.tenant_id, ac.company_id, ac.challenge_type, ac.challenge_metadata;
END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION identity.tenant_create_reset_token(
  p_user_id uuid,
  p_token_hash text,
  p_expires_at timestamptz
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = identity, pg_catalog
AS $$
DECLARE
  v_id uuid;
BEGIN
  PERFORM identity._assert_realm_caller('TENANT');
  UPDATE identity.password_reset_tokens
  SET revoked_at = now()
  WHERE user_id = p_user_id
    AND authentication_realm = 'TENANT'
    AND consumed_at IS NULL
    AND revoked_at IS NULL;

  INSERT INTO identity.password_reset_tokens (
    user_id, authentication_realm, token_hash, expires_at
  ) VALUES (
    p_user_id, 'TENANT', p_token_hash, p_expires_at
  )
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION identity.tenant_lookup_reset_token(p_token_hash text)
RETURNS TABLE (
  token_id uuid,
  user_id uuid,
  expires_at timestamptz,
  consumed_at timestamptz,
  revoked_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = identity, pg_catalog
AS $$
BEGIN
  PERFORM identity._assert_realm_caller('TENANT');
  RETURN QUERY
  SELECT prt.id, prt.user_id, prt.expires_at, prt.consumed_at, prt.revoked_at
  FROM identity.password_reset_tokens prt
  WHERE prt.authentication_realm = 'TENANT'
    AND prt.token_hash = p_token_hash
  LIMIT 1;
END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION identity.tenant_consume_reset_token(
  p_token_hash text,
  p_new_password_hash text
)
RETURNS TABLE (
  user_id uuid,
  normalized_email text,
  display_name text,
  credential_version integer
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = identity, pg_catalog
AS $$
DECLARE
  v_user_id uuid;
BEGIN
  PERFORM identity._assert_realm_caller('TENANT');

  UPDATE identity.password_reset_tokens prt
  SET consumed_at = now()
  WHERE prt.authentication_realm = 'TENANT'
    AND prt.token_hash = p_token_hash
    AND prt.consumed_at IS NULL
    AND prt.revoked_at IS NULL
    AND prt.expires_at > now()
  RETURNING prt.user_id INTO v_user_id;

  IF v_user_id IS NULL THEN
    RETURN;
  END IF;

  INSERT INTO identity.user_credentials (
    user_id, authentication_realm, password_hash, password_changed_at, must_change_password, credential_version
  ) VALUES (
    v_user_id, 'TENANT', p_new_password_hash, now(), false, 1
  )
  ON CONFLICT (user_id, authentication_realm)
  DO UPDATE SET
    password_hash = EXCLUDED.password_hash,
    password_changed_at = now(),
    must_change_password = false,
    credential_version = identity.user_credentials.credential_version + 1,
    updated_at = now();

  UPDATE identity.sessions
  SET revoked_at = now(), revocation_reason = 'PASSWORD_RESET', updated_at = now()
  WHERE user_id = v_user_id
    AND authentication_realm = 'TENANT'
    AND revoked_at IS NULL;

  UPDATE identity.authentication_challenges
  SET consumed_at = now()
  WHERE user_id = v_user_id
    AND authentication_realm = 'TENANT'
    AND consumed_at IS NULL;

  RETURN QUERY
  SELECT u.id, u.normalized_email, u.display_name, uc.credential_version
  FROM identity.users u
  INNER JOIN identity.user_credentials uc ON uc.user_id = u.id AND uc.authentication_realm = 'TENANT'
  WHERE u.id = v_user_id;
END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION identity.tenant_lookup_invitation(p_token_hash text)
RETURNS TABLE (
  invitation_id uuid,
  user_id uuid,
  normalized_email text,
  display_name text,
  user_status text,
  tenant_id uuid,
  tenant_display_name text,
  tenant_slug text,
  company_id uuid,
  company_display_name text,
  tenant_membership_id uuid,
  company_membership_id uuid,
  intended_role_summary text,
  has_credentials boolean,
  has_active_mfa boolean,
  mfa_required boolean,
  expires_at timestamptz,
  accepted_at timestamptz,
  revoked_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = identity, platform, core, pg_catalog
AS $$
BEGIN
  PERFORM identity._assert_realm_caller('TENANT');
  RETURN QUERY
  SELECT
    ai.id AS invitation_id,
    ai.user_id,
    u.normalized_email,
    u.display_name,
    u.status AS user_status,
    ai.tenant_id,
    t.display_name AS tenant_display_name,
    t.slug AS tenant_slug,
    ai.company_id,
    c.display_name AS company_display_name,
    ai.tenant_membership_id,
    ai.company_membership_id,
    ai.intended_role_summary,
    EXISTS (
      SELECT 1 FROM identity.user_credentials uc
      WHERE uc.user_id = ai.user_id AND uc.authentication_realm = 'TENANT'
    ) AS has_credentials,
    EXISTS (
      SELECT 1 FROM identity.mfa_factors mf
      WHERE mf.user_id = ai.user_id AND mf.authentication_realm = 'TENANT' AND mf.status = 'ACTIVE'
    ) AS has_active_mfa,
    COALESCE(ap.mfa_required, false) AS mfa_required,
    ai.expires_at,
    ai.accepted_at,
    ai.revoked_at
  FROM identity.account_invitations ai
  INNER JOIN identity.users u ON u.id = ai.user_id
  INNER JOIN platform.tenants t ON t.id = ai.tenant_id
  LEFT JOIN core.companies c ON c.tenant_id = ai.tenant_id AND c.id = ai.company_id
  LEFT JOIN identity.authentication_policies ap ON ap.policy_scope = 'TENANT' AND ap.tenant_id = ai.tenant_id
  WHERE ai.authentication_realm = 'TENANT'
    AND ai.invitation_token_hash = p_token_hash
  LIMIT 1;
END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION identity.tenant_accept_invitation(
  p_token_hash text,
  p_new_password_hash text DEFAULT NULL
)
RETURNS TABLE (
  invitation_id uuid,
  user_id uuid,
  normalized_email text,
  display_name text,
  tenant_id uuid,
  company_id uuid,
  tenant_membership_id uuid,
  company_membership_id uuid
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = identity, pg_catalog
AS $$
DECLARE
  v_inv RECORD;
  v_has_cred boolean;
BEGIN
  PERFORM identity._assert_realm_caller('TENANT');

  SELECT ai.id, ai.user_id, ai.tenant_id, ai.company_id, ai.tenant_membership_id, ai.company_membership_id
  INTO v_inv
  FROM identity.account_invitations ai
  WHERE ai.authentication_realm = 'TENANT'
    AND ai.invitation_token_hash = p_token_hash
    AND ai.accepted_at IS NULL
    AND ai.revoked_at IS NULL
    AND ai.expires_at > now()
  FOR UPDATE;

  IF v_inv IS NULL THEN
    RETURN;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM identity.user_credentials uc
    WHERE uc.user_id = v_inv.user_id AND uc.authentication_realm = 'TENANT'
  ) INTO v_has_cred;

  IF NOT v_has_cred THEN
    IF p_new_password_hash IS NULL OR length(p_new_password_hash) < 10 THEN
      RAISE EXCEPTION 'Password hash required for first-time account activation';
    END IF;
    INSERT INTO identity.user_credentials (
      user_id, authentication_realm, password_hash, password_changed_at, must_change_password, credential_version
    ) VALUES (
      v_inv.user_id, 'TENANT', p_new_password_hash, now(), false, 1
    );
  END IF;

  UPDATE identity.users
  SET status = CASE WHEN status = 'invited' THEN 'active' ELSE status END,
      updated_at = now()
  WHERE id = v_inv.user_id;

  UPDATE identity.tenant_memberships
  SET status = CASE WHEN status = 'invited' THEN 'active' ELSE status END,
      updated_at = now()
  WHERE id = v_inv.tenant_membership_id AND tenant_id = v_inv.tenant_id;

  IF v_inv.company_membership_id IS NOT NULL THEN
    UPDATE identity.company_memberships
    SET status = CASE WHEN status = 'invited' THEN 'active' ELSE status END,
        updated_at = now()
    WHERE id = v_inv.company_membership_id AND tenant_id = v_inv.tenant_id;
  END IF;

  UPDATE identity.account_invitations
  SET accepted_at = now()
  WHERE id = v_inv.id;

  RETURN QUERY
  SELECT
    v_inv.id,
    u.id,
    u.normalized_email,
    u.display_name,
    v_inv.tenant_id,
    v_inv.company_id,
    v_inv.tenant_membership_id,
    v_inv.company_membership_id
  FROM identity.users u
  WHERE u.id = v_inv.user_id;
END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION identity.revoke_sessions_in_realm(
  p_realm text,
  p_user_id uuid,
  p_reason text,
  p_except_session_id uuid DEFAULT NULL
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = identity, pg_catalog
AS $$
DECLARE
  v_count integer;
BEGIN
  PERFORM identity._assert_realm_caller(p_realm);
  UPDATE identity.sessions s
  SET revoked_at = now(),
      revocation_reason = p_reason,
      updated_at = now()
  WHERE s.authentication_realm = p_realm
    AND s.user_id = p_user_id
    AND s.revoked_at IS NULL
    AND (p_except_session_id IS NULL OR s.id <> p_except_session_id);
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION identity.check_login_restriction(
  p_realm text,
  p_scope_type text,
  p_scope_key_hash text
)
RETURNS TABLE (
  failure_count integer,
  restricted_until timestamptz,
  is_restricted boolean
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = identity, pg_catalog
AS $$
BEGIN
  PERFORM identity._assert_realm_caller(p_realm);
  RETURN QUERY
  SELECT
    lr.failure_count,
    lr.restricted_until,
    (lr.restricted_until IS NOT NULL AND lr.restricted_until > now()) AS is_restricted
  FROM identity.login_restrictions lr
  WHERE lr.authentication_realm = p_realm
    AND lr.scope_type = p_scope_type
    AND lr.scope_key_hash = p_scope_key_hash
  LIMIT 1;
END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION identity.record_login_failure(
  p_realm text,
  p_scope_type text,
  p_scope_key_hash text,
  p_threshold integer,
  p_restriction_minutes integer,
  p_user_id uuid DEFAULT NULL,
  p_tenant_id uuid DEFAULT NULL
)
RETURNS TABLE (
  failure_count integer,
  restricted_until timestamptz,
  is_restricted boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = identity, pg_catalog
AS $$
DECLARE
  v_tenant_id uuid;
BEGIN
  PERFORM identity._assert_realm_caller(p_realm);
  v_tenant_id := CASE WHEN p_realm = 'PLATFORM' THEN NULL ELSE p_tenant_id END;

  RETURN QUERY
  INSERT INTO identity.login_restrictions (
    authentication_realm, scope_type, scope_key_hash, user_id, tenant_id,
    failure_count, window_started_at, last_attempt_at, restricted_until
  )
  VALUES (
    p_realm,
    p_scope_type,
    p_scope_key_hash,
    p_user_id,
    v_tenant_id,
    1,
    now(),
    now(),
    CASE WHEN 1 >= p_threshold THEN now() + make_interval(mins => p_restriction_minutes) ELSE NULL END
  )
  ON CONFLICT (authentication_realm, scope_type, scope_key_hash)
  DO UPDATE SET
    user_id = COALESCE(EXCLUDED.user_id, identity.login_restrictions.user_id),
    tenant_id = COALESCE(EXCLUDED.tenant_id, identity.login_restrictions.tenant_id),
    failure_count = CASE
      WHEN identity.login_restrictions.restricted_until IS NOT NULL AND identity.login_restrictions.restricted_until <= now() THEN 1
      WHEN identity.login_restrictions.last_attempt_at < now() - make_interval(mins => p_restriction_minutes) THEN 1
      ELSE identity.login_restrictions.failure_count + 1
    END,
    window_started_at = CASE
      WHEN identity.login_restrictions.restricted_until IS NOT NULL AND identity.login_restrictions.restricted_until <= now() THEN now()
      WHEN identity.login_restrictions.last_attempt_at < now() - make_interval(mins => p_restriction_minutes) THEN now()
      ELSE identity.login_restrictions.window_started_at
    END,
    last_attempt_at = now(),
    restricted_until = CASE
      WHEN identity.login_restrictions.restricted_until IS NOT NULL AND identity.login_restrictions.restricted_until > now() THEN identity.login_restrictions.restricted_until
      WHEN (
        CASE
          WHEN identity.login_restrictions.restricted_until IS NOT NULL AND identity.login_restrictions.restricted_until <= now() THEN 1
          WHEN identity.login_restrictions.last_attempt_at < now() - make_interval(mins => p_restriction_minutes) THEN 1
          ELSE identity.login_restrictions.failure_count + 1
        END
      ) >= p_threshold THEN now() + make_interval(mins => p_restriction_minutes)
      ELSE NULL
    END,
    updated_at = now()
  RETURNING
    identity.login_restrictions.failure_count,
    identity.login_restrictions.restricted_until,
    (identity.login_restrictions.restricted_until IS NOT NULL AND identity.login_restrictions.restricted_until > now());
END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION identity.clear_login_restriction(
  p_realm text,
  p_scope_type text,
  p_scope_key_hash text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = identity, pg_catalog
AS $$
BEGIN
  PERFORM identity._assert_realm_caller(p_realm);
  DELETE FROM identity.login_restrictions lr
  WHERE lr.authentication_realm = p_realm
    AND lr.scope_type = p_scope_type
    AND lr.scope_key_hash = p_scope_key_hash;
END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION identity.increment_challenge_attempt(
  p_realm text,
  p_token_hash text,
  p_max_attempts integer DEFAULT 5
)
RETURNS TABLE (
  attempt_count integer,
  consumed_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = identity, pg_catalog
AS $$
BEGIN
  PERFORM identity._assert_realm_caller(p_realm);
  RETURN QUERY
  UPDATE identity.authentication_challenges ac
  SET attempt_count = ac.attempt_count + 1,
      consumed_at = CASE WHEN ac.attempt_count + 1 >= p_max_attempts THEN now() ELSE ac.consumed_at END
  WHERE ac.authentication_realm = p_realm
    AND ac.challenge_token_hash = p_token_hash
    AND ac.consumed_at IS NULL
  RETURNING ac.attempt_count, ac.consumed_at;
END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION jobs.cleanup_expired_auth_artifacts(p_retention_days integer DEFAULT 30)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = jobs, identity, pg_catalog
AS $$
DECLARE
  v_challenges integer := 0;
  v_resets integer := 0;
  v_restrictions integer := 0;
  v_sessions integer := 0;
BEGIN
  DELETE FROM identity.authentication_challenges
  WHERE expires_at < now() - interval '1 hour';
  GET DIAGNOSTICS v_challenges = ROW_COUNT;

  DELETE FROM identity.password_reset_tokens
  WHERE expires_at < now() - interval '1 day';
  GET DIAGNOSTICS v_resets = ROW_COUNT;

  DELETE FROM identity.login_restrictions
  WHERE restricted_until IS NOT NULL AND restricted_until < now() - interval '1 day';
  GET DIAGNOSTICS v_restrictions = ROW_COUNT;

  DELETE FROM identity.sessions
  WHERE (absolute_expires_at < now() - make_interval(days => p_retention_days))
     OR (revoked_at IS NOT NULL AND revoked_at < now() - make_interval(days => p_retention_days));
  GET DIAGNOSTICS v_sessions = ROW_COUNT;

  RETURN jsonb_build_object(
    'challengesRemoved', v_challenges,
    'resetTokensRemoved', v_resets,
    'restrictionsRemoved', v_restrictions,
    'sessionsRemoved', v_sessions
  );
END;
$$;
--> statement-breakpoint

-- 4. Row-Level Security Policies & Least-Privilege Runtime Role Grants
DO $$
DECLARE
  r RECORD;
BEGIN
  -- Refresh owner policies across all RLS-enabled tables (plantivo_owner NOLOGIN)
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'plantivo_owner') THEN
    FOR r IN
      SELECT n.nspname AS schema_name, c.relname AS table_name
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE c.relrowsecurity = true
        AND n.nspname IN ('platform', 'core', 'identity', 'audit', 'jobs')
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS p_owner_full_access ON %I.%I', r.schema_name, r.table_name);
      EXECUTE format(
        'CREATE POLICY p_owner_full_access ON %I.%I FOR ALL TO plantivo_owner USING (true) WITH CHECK (true)',
        r.schema_name,
        r.table_name
      );
    END LOOP;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'plantivo_api')
     AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'plantivo_worker')
     AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'plantivo_platform_api') THEN

    -- identity.users: never allow listing whole directory; scoped to current user/tenant/platform
    DROP POLICY IF EXISTS p_users_api_isolation ON identity.users;
    CREATE POLICY p_users_api_isolation ON identity.users
      FOR SELECT TO plantivo_api
      USING (
        id = core.current_user_id()
        OR EXISTS (
          SELECT 1 FROM identity.tenant_memberships tm
          WHERE tm.user_id = users.id AND tm.tenant_id = core.current_tenant_id()
        )
      );

    DROP POLICY IF EXISTS p_users_platform_isolation ON identity.users;
    CREATE POLICY p_users_platform_isolation ON identity.users
      FOR SELECT TO plantivo_platform_api
      USING (
        id = core.current_user_id()
        OR EXISTS (
          SELECT 1 FROM platform.platform_memberships pm
          WHERE pm.user_id = users.id
        )
      );

    -- identity.user_credentials
    DROP POLICY IF EXISTS p_credentials_api ON identity.user_credentials;
    CREATE POLICY p_credentials_api ON identity.user_credentials
      FOR ALL TO plantivo_api
      USING (authentication_realm = 'TENANT' AND user_id = core.current_user_id())
      WITH CHECK (authentication_realm = 'TENANT' AND user_id = core.current_user_id());

    DROP POLICY IF EXISTS p_credentials_platform ON identity.user_credentials;
    CREATE POLICY p_credentials_platform ON identity.user_credentials
      FOR ALL TO plantivo_platform_api
      USING (authentication_realm = 'PLATFORM' AND user_id = core.current_user_id())
      WITH CHECK (authentication_realm = 'PLATFORM' AND user_id = core.current_user_id());

    -- identity.employee_identifiers (strict tenant + company RLS)
    DROP POLICY IF EXISTS p_employee_identifiers_api ON identity.employee_identifiers;
    CREATE POLICY p_employee_identifiers_api ON identity.employee_identifiers
      FOR ALL TO plantivo_api
      USING (
        tenant_id = core.current_tenant_id()
        AND (core.is_tenant_wide_scope() OR company_id = core.current_company_id())
      )
      WITH CHECK (
        tenant_id = core.current_tenant_id()
        AND (core.is_tenant_wide_scope() OR company_id = core.current_company_id())
      );

    -- identity.sessions
    DROP POLICY IF EXISTS p_sessions_api ON identity.sessions;
    CREATE POLICY p_sessions_api ON identity.sessions
      FOR ALL TO plantivo_api
      USING (
        authentication_realm = 'TENANT'
        AND user_id = core.current_user_id()
        AND tenant_id = core.current_tenant_id()
      )
      WITH CHECK (
        authentication_realm = 'TENANT'
        AND user_id = core.current_user_id()
        AND tenant_id = core.current_tenant_id()
      );

    DROP POLICY IF EXISTS p_sessions_platform ON identity.sessions;
    CREATE POLICY p_sessions_platform ON identity.sessions
      FOR ALL TO plantivo_platform_api
      USING (authentication_realm = 'PLATFORM' AND user_id = core.current_user_id())
      WITH CHECK (authentication_realm = 'PLATFORM' AND user_id = core.current_user_id());

    -- identity.authentication_challenges
    DROP POLICY IF EXISTS p_challenges_api ON identity.authentication_challenges;
    CREATE POLICY p_challenges_api ON identity.authentication_challenges
      FOR ALL TO plantivo_api
      USING (authentication_realm = 'TENANT' AND user_id = core.current_user_id())
      WITH CHECK (authentication_realm = 'TENANT' AND user_id = core.current_user_id());

    DROP POLICY IF EXISTS p_challenges_platform ON identity.authentication_challenges;
    CREATE POLICY p_challenges_platform ON identity.authentication_challenges
      FOR ALL TO plantivo_platform_api
      USING (authentication_realm = 'PLATFORM' AND user_id = core.current_user_id())
      WITH CHECK (authentication_realm = 'PLATFORM' AND user_id = core.current_user_id());

    -- identity.login_attempts (append-only SELECT/INSERT)
    DROP POLICY IF EXISTS p_login_attempts_api_select ON identity.login_attempts;
    CREATE POLICY p_login_attempts_api_select ON identity.login_attempts
      FOR SELECT TO plantivo_api
      USING (
        authentication_realm = 'TENANT'
        AND user_id = core.current_user_id()
        AND (tenant_id IS NULL OR tenant_id = core.current_tenant_id())
      );

    DROP POLICY IF EXISTS p_login_attempts_api_insert ON identity.login_attempts;
    CREATE POLICY p_login_attempts_api_insert ON identity.login_attempts
      FOR INSERT TO plantivo_api
      WITH CHECK (
        authentication_realm = 'TENANT'
        AND (core.current_tenant_id() IS NULL OR tenant_id IS NULL OR tenant_id = core.current_tenant_id())
      );

    DROP POLICY IF EXISTS p_login_attempts_platform_select ON identity.login_attempts;
    CREATE POLICY p_login_attempts_platform_select ON identity.login_attempts
      FOR SELECT TO plantivo_platform_api
      USING (authentication_realm = 'PLATFORM' AND user_id = core.current_user_id());

    DROP POLICY IF EXISTS p_login_attempts_platform_insert ON identity.login_attempts;
    CREATE POLICY p_login_attempts_platform_insert ON identity.login_attempts
      FOR INSERT TO plantivo_platform_api
      WITH CHECK (authentication_realm = 'PLATFORM' AND tenant_id IS NULL);

    -- identity.login_restrictions
    DROP POLICY IF EXISTS p_login_restrictions_api ON identity.login_restrictions;
    CREATE POLICY p_login_restrictions_api ON identity.login_restrictions
      FOR ALL TO plantivo_api
      USING (authentication_realm = 'TENANT' AND user_id = core.current_user_id())
      WITH CHECK (authentication_realm = 'TENANT' AND user_id = core.current_user_id());

    DROP POLICY IF EXISTS p_login_restrictions_platform ON identity.login_restrictions;
    CREATE POLICY p_login_restrictions_platform ON identity.login_restrictions
      FOR ALL TO plantivo_platform_api
      USING (authentication_realm = 'PLATFORM' AND user_id = core.current_user_id())
      WITH CHECK (authentication_realm = 'PLATFORM' AND user_id = core.current_user_id());

    -- identity.password_reset_tokens
    DROP POLICY IF EXISTS p_reset_tokens_api ON identity.password_reset_tokens;
    CREATE POLICY p_reset_tokens_api ON identity.password_reset_tokens
      FOR ALL TO plantivo_api
      USING (authentication_realm = 'TENANT' AND user_id = core.current_user_id())
      WITH CHECK (authentication_realm = 'TENANT' AND user_id = core.current_user_id());

    DROP POLICY IF EXISTS p_reset_tokens_platform ON identity.password_reset_tokens;
    CREATE POLICY p_reset_tokens_platform ON identity.password_reset_tokens
      FOR ALL TO plantivo_platform_api
      USING (authentication_realm = 'PLATFORM' AND user_id = core.current_user_id())
      WITH CHECK (authentication_realm = 'PLATFORM' AND user_id = core.current_user_id());

    -- identity.account_invitations
    DROP POLICY IF EXISTS p_invitations_api ON identity.account_invitations;
    CREATE POLICY p_invitations_api ON identity.account_invitations
      FOR ALL TO plantivo_api
      USING (authentication_realm = 'TENANT' AND tenant_id = core.current_tenant_id())
      WITH CHECK (authentication_realm = 'TENANT' AND tenant_id = core.current_tenant_id());

    DROP POLICY IF EXISTS p_invitations_platform ON identity.account_invitations;
    CREATE POLICY p_invitations_platform ON identity.account_invitations
      FOR ALL TO plantivo_platform_api
      USING (authentication_realm = 'PLATFORM')
      WITH CHECK (authentication_realm = 'PLATFORM');

    -- identity.mfa_factors
    DROP POLICY IF EXISTS p_mfa_factors_api ON identity.mfa_factors;
    CREATE POLICY p_mfa_factors_api ON identity.mfa_factors
      FOR ALL TO plantivo_api
      USING (authentication_realm = 'TENANT' AND user_id = core.current_user_id())
      WITH CHECK (authentication_realm = 'TENANT' AND user_id = core.current_user_id());

    DROP POLICY IF EXISTS p_mfa_factors_platform ON identity.mfa_factors;
    CREATE POLICY p_mfa_factors_platform ON identity.mfa_factors
      FOR ALL TO plantivo_platform_api
      USING (authentication_realm = 'PLATFORM' AND user_id = core.current_user_id())
      WITH CHECK (authentication_realm = 'PLATFORM' AND user_id = core.current_user_id());

    -- identity.mfa_recovery_codes
    DROP POLICY IF EXISTS p_mfa_recovery_api ON identity.mfa_recovery_codes;
    CREATE POLICY p_mfa_recovery_api ON identity.mfa_recovery_codes
      FOR ALL TO plantivo_api
      USING (authentication_realm = 'TENANT' AND user_id = core.current_user_id())
      WITH CHECK (authentication_realm = 'TENANT' AND user_id = core.current_user_id());

    DROP POLICY IF EXISTS p_mfa_recovery_platform ON identity.mfa_recovery_codes;
    CREATE POLICY p_mfa_recovery_platform ON identity.mfa_recovery_codes
      FOR ALL TO plantivo_platform_api
      USING (authentication_realm = 'PLATFORM' AND user_id = core.current_user_id())
      WITH CHECK (authentication_realm = 'PLATFORM' AND user_id = core.current_user_id());

    -- identity.security_events (append-only SELECT/INSERT)
    DROP POLICY IF EXISTS p_security_events_api_select ON identity.security_events;
    CREATE POLICY p_security_events_api_select ON identity.security_events
      FOR SELECT TO plantivo_api
      USING (
        authentication_realm = 'TENANT'
        AND user_id = core.current_user_id()
        AND (tenant_id IS NULL OR tenant_id = core.current_tenant_id())
      );

    DROP POLICY IF EXISTS p_security_events_api_insert ON identity.security_events;
    CREATE POLICY p_security_events_api_insert ON identity.security_events
      FOR INSERT TO plantivo_api
      WITH CHECK (
        authentication_realm = 'TENANT'
        AND (core.current_tenant_id() IS NULL OR tenant_id IS NULL OR tenant_id = core.current_tenant_id())
      );

    DROP POLICY IF EXISTS p_security_events_platform_select ON identity.security_events;
    CREATE POLICY p_security_events_platform_select ON identity.security_events
      FOR SELECT TO plantivo_platform_api
      USING (authentication_realm = 'PLATFORM' AND user_id = core.current_user_id());

    DROP POLICY IF EXISTS p_security_events_platform_insert ON identity.security_events;
    CREATE POLICY p_security_events_platform_insert ON identity.security_events
      FOR INSERT TO plantivo_platform_api
      WITH CHECK (authentication_realm = 'PLATFORM' AND tenant_id IS NULL AND company_id IS NULL);

    -- identity.authentication_policies
    DROP POLICY IF EXISTS p_auth_policies_api_select ON identity.authentication_policies;
    CREATE POLICY p_auth_policies_api_select ON identity.authentication_policies
      FOR SELECT TO plantivo_api
      USING (policy_scope = 'PLATFORM' OR tenant_id = core.current_tenant_id());

    DROP POLICY IF EXISTS p_auth_policies_platform ON identity.authentication_policies;
    CREATE POLICY p_auth_policies_platform ON identity.authentication_policies
      FOR ALL TO plantivo_platform_api
      USING (policy_scope = 'PLATFORM')
      WITH CHECK (policy_scope = 'PLATFORM');

    -- jobs.email_deliveries
    DROP POLICY IF EXISTS p_email_deliveries_api_insert ON jobs.email_deliveries;
    CREATE POLICY p_email_deliveries_api_insert ON jobs.email_deliveries
      FOR INSERT TO plantivo_api
      WITH CHECK (
        authentication_realm = 'TENANT'
        AND (core.current_tenant_id() IS NULL OR tenant_id IS NULL OR tenant_id = core.current_tenant_id())
      );

    DROP POLICY IF EXISTS p_email_deliveries_platform_insert ON jobs.email_deliveries;
    CREATE POLICY p_email_deliveries_platform_insert ON jobs.email_deliveries
      FOR INSERT TO plantivo_platform_api
      WITH CHECK (authentication_realm = 'PLATFORM' AND tenant_id IS NULL);

    DROP POLICY IF EXISTS p_email_deliveries_platform_select ON jobs.email_deliveries;
    CREATE POLICY p_email_deliveries_platform_select ON jobs.email_deliveries
      FOR SELECT TO plantivo_platform_api
      USING (authentication_realm = 'PLATFORM' AND tenant_id IS NULL);

    DROP POLICY IF EXISTS p_email_deliveries_worker ON jobs.email_deliveries;
    CREATE POLICY p_email_deliveries_worker ON jobs.email_deliveries
      FOR ALL TO plantivo_worker
      USING (true)
      WITH CHECK (true);

    -- Table Grants for plantivo_api
    GRANT SELECT, INSERT, UPDATE, DELETE ON
      identity.user_credentials,
      identity.employee_identifiers,
      identity.sessions,
      identity.authentication_challenges,
      identity.password_reset_tokens,
      identity.account_invitations,
      identity.mfa_factors,
      identity.mfa_recovery_codes
    TO plantivo_api;

    GRANT SELECT, INSERT ON
      identity.login_attempts,
      identity.security_events
    TO plantivo_api;

    GRANT SELECT ON identity.authentication_policies TO plantivo_api;
    GRANT INSERT ON jobs.email_deliveries TO plantivo_api;
    GRANT INSERT ON pgboss.job TO plantivo_api;

    -- Table Grants for plantivo_platform_api (strictly NO tenant business tables)
    GRANT SELECT, INSERT, UPDATE, DELETE ON
      identity.user_credentials,
      identity.sessions,
      identity.authentication_challenges,
      identity.password_reset_tokens,
      identity.account_invitations,
      identity.mfa_factors,
      identity.mfa_recovery_codes,
      identity.authentication_policies
    TO plantivo_platform_api;

    GRANT SELECT, INSERT ON
      identity.login_attempts,
      identity.security_events
    TO plantivo_platform_api;

    GRANT SELECT, INSERT ON jobs.email_deliveries TO plantivo_platform_api;

    -- Table Grants for plantivo_worker
    GRANT SELECT, UPDATE ON jobs.email_deliveries TO plantivo_worker;

    -- Function Execution ACLs
    REVOKE ALL ON FUNCTION identity._assert_realm_caller(text) FROM PUBLIC;
    REVOKE ALL ON FUNCTION identity.platform_lookup_auth_user(text) FROM PUBLIC;
    REVOKE ALL ON FUNCTION identity.platform_lookup_session(text) FROM PUBLIC;
    REVOKE ALL ON FUNCTION identity.platform_lookup_challenge(text) FROM PUBLIC;
    REVOKE ALL ON FUNCTION identity.platform_consume_challenge(text, text) FROM PUBLIC;
    REVOKE ALL ON FUNCTION identity.platform_create_reset_token(uuid, text, timestamptz) FROM PUBLIC;
    REVOKE ALL ON FUNCTION identity.platform_lookup_reset_token(text) FROM PUBLIC;
    REVOKE ALL ON FUNCTION identity.platform_consume_reset_token(text, text) FROM PUBLIC;
    REVOKE ALL ON FUNCTION identity.platform_lookup_invitation(text) FROM PUBLIC;
    REVOKE ALL ON FUNCTION identity.platform_accept_invitation(text, text) FROM PUBLIC;

    REVOKE ALL ON FUNCTION identity.tenant_resolve_org_by_code(text) FROM PUBLIC;
    REVOKE ALL ON FUNCTION identity.tenant_lookup_user_by_email(text) FROM PUBLIC;
    REVOKE ALL ON FUNCTION identity.tenant_lookup_employee(uuid, text, text) FROM PUBLIC;
    REVOKE ALL ON FUNCTION identity.tenant_list_user_memberships(uuid) FROM PUBLIC;
    REVOKE ALL ON FUNCTION identity.tenant_list_user_companies(uuid, uuid) FROM PUBLIC;
    REVOKE ALL ON FUNCTION identity.tenant_lookup_session(text) FROM PUBLIC;
    REVOKE ALL ON FUNCTION identity.tenant_lookup_challenge(text) FROM PUBLIC;
    REVOKE ALL ON FUNCTION identity.tenant_consume_challenge(text, text) FROM PUBLIC;
    REVOKE ALL ON FUNCTION identity.tenant_create_reset_token(uuid, text, timestamptz) FROM PUBLIC;
    REVOKE ALL ON FUNCTION identity.tenant_lookup_reset_token(text) FROM PUBLIC;
    REVOKE ALL ON FUNCTION identity.tenant_consume_reset_token(text, text) FROM PUBLIC;
    REVOKE ALL ON FUNCTION identity.tenant_lookup_invitation(text) FROM PUBLIC;
    REVOKE ALL ON FUNCTION identity.tenant_accept_invitation(text, text) FROM PUBLIC;

    REVOKE ALL ON FUNCTION identity.revoke_sessions_in_realm(text, uuid, text, uuid) FROM PUBLIC;
    REVOKE ALL ON FUNCTION identity.check_login_restriction(text, text, text) FROM PUBLIC;
    REVOKE ALL ON FUNCTION identity.record_login_failure(text, text, text, integer, integer, uuid, uuid) FROM PUBLIC;
    REVOKE ALL ON FUNCTION identity.clear_login_restriction(text, text, text) FROM PUBLIC;
    REVOKE ALL ON FUNCTION identity.increment_challenge_attempt(text, text, integer) FROM PUBLIC;
    REVOKE ALL ON FUNCTION jobs.cleanup_expired_auth_artifacts(integer) FROM PUBLIC;

    GRANT EXECUTE ON FUNCTION identity._assert_realm_caller(text) TO plantivo_api, plantivo_platform_api, plantivo_owner;
    GRANT EXECUTE ON FUNCTION identity.platform_lookup_auth_user(text) TO plantivo_platform_api, plantivo_owner;
    GRANT EXECUTE ON FUNCTION identity.platform_lookup_session(text) TO plantivo_platform_api, plantivo_owner;
    GRANT EXECUTE ON FUNCTION identity.platform_lookup_challenge(text) TO plantivo_platform_api, plantivo_owner;
    GRANT EXECUTE ON FUNCTION identity.platform_consume_challenge(text, text) TO plantivo_platform_api, plantivo_owner;
    GRANT EXECUTE ON FUNCTION identity.platform_create_reset_token(uuid, text, timestamptz) TO plantivo_platform_api, plantivo_owner;
    GRANT EXECUTE ON FUNCTION identity.platform_lookup_reset_token(text) TO plantivo_platform_api, plantivo_owner;
    GRANT EXECUTE ON FUNCTION identity.platform_consume_reset_token(text, text) TO plantivo_platform_api, plantivo_owner;
    GRANT EXECUTE ON FUNCTION identity.platform_lookup_invitation(text) TO plantivo_platform_api, plantivo_owner;
    GRANT EXECUTE ON FUNCTION identity.platform_accept_invitation(text, text) TO plantivo_platform_api, plantivo_owner;

    GRANT EXECUTE ON FUNCTION identity.tenant_resolve_org_by_code(text) TO plantivo_api, plantivo_owner;
    GRANT EXECUTE ON FUNCTION identity.tenant_lookup_user_by_email(text) TO plantivo_api, plantivo_owner;
    GRANT EXECUTE ON FUNCTION identity.tenant_lookup_employee(uuid, text, text) TO plantivo_api, plantivo_owner;
    GRANT EXECUTE ON FUNCTION identity.tenant_list_user_memberships(uuid) TO plantivo_api, plantivo_owner;
    GRANT EXECUTE ON FUNCTION identity.tenant_list_user_companies(uuid, uuid) TO plantivo_api, plantivo_owner;
    GRANT EXECUTE ON FUNCTION identity.tenant_lookup_session(text) TO plantivo_api, plantivo_owner;
    GRANT EXECUTE ON FUNCTION identity.tenant_lookup_challenge(text) TO plantivo_api, plantivo_owner;
    GRANT EXECUTE ON FUNCTION identity.tenant_consume_challenge(text, text) TO plantivo_api, plantivo_owner;
    GRANT EXECUTE ON FUNCTION identity.tenant_create_reset_token(uuid, text, timestamptz) TO plantivo_api, plantivo_owner;
    GRANT EXECUTE ON FUNCTION identity.tenant_lookup_reset_token(text) TO plantivo_api, plantivo_owner;
    GRANT EXECUTE ON FUNCTION identity.tenant_consume_reset_token(text, text) TO plantivo_api, plantivo_owner;
    GRANT EXECUTE ON FUNCTION identity.tenant_lookup_invitation(text) TO plantivo_api, plantivo_owner;
    GRANT EXECUTE ON FUNCTION identity.tenant_accept_invitation(text, text) TO plantivo_api, plantivo_owner;

    GRANT EXECUTE ON FUNCTION identity.revoke_sessions_in_realm(text, uuid, text, uuid) TO plantivo_api, plantivo_platform_api, plantivo_owner;
    GRANT EXECUTE ON FUNCTION identity.check_login_restriction(text, text, text) TO plantivo_api, plantivo_platform_api, plantivo_owner;
    GRANT EXECUTE ON FUNCTION identity.record_login_failure(text, text, text, integer, integer, uuid, uuid) TO plantivo_api, plantivo_platform_api, plantivo_owner;
    GRANT EXECUTE ON FUNCTION identity.clear_login_restriction(text, text, text) TO plantivo_api, plantivo_platform_api, plantivo_owner;
    GRANT EXECUTE ON FUNCTION identity.increment_challenge_attempt(text, text, integer) TO plantivo_api, plantivo_platform_api, plantivo_owner;
    GRANT EXECUTE ON FUNCTION jobs.cleanup_expired_auth_artifacts(integer) TO plantivo_worker, plantivo_owner;
  END IF;
END
$$;
--> statement-breakpoint

-- Re-assert core.current_user_id and pg_boss usage grants cleanly for platform & api pools
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'plantivo_platform_api') THEN
    GRANT USAGE ON SCHEMA jobs TO plantivo_platform_api;
    GRANT USAGE ON SCHEMA core TO plantivo_platform_api;
  END IF;
END
$$;
