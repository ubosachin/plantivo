-- Fix ambiguous PL/pgSQL variable/column resolution in RETURNS TABLE helper functions.
-- Preserves exact parameter signatures, return types, search_path, and SECURITY DEFINER boundaries.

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
#variable_conflict use_column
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

  INSERT INTO identity.user_credentials AS uc (
    user_id, authentication_realm, password_hash, password_changed_at, must_change_password, credential_version
  ) VALUES (
    v_user_id, 'PLATFORM', p_new_password_hash, now(), false, 1
  )
  ON CONFLICT (user_id, authentication_realm)
  DO UPDATE SET
    password_hash = EXCLUDED.password_hash,
    password_changed_at = now(),
    must_change_password = false,
    credential_version = uc.credential_version + 1,
    updated_at = now();

  UPDATE identity.sessions s
  SET revoked_at = now(), revocation_reason = 'PASSWORD_RESET', updated_at = now()
  WHERE s.user_id = v_user_id
    AND s.authentication_realm = 'PLATFORM'
    AND s.revoked_at IS NULL;

  UPDATE identity.authentication_challenges ac
  SET consumed_at = now()
  WHERE ac.user_id = v_user_id
    AND ac.authentication_realm = 'PLATFORM'
    AND ac.consumed_at IS NULL;

  RETURN QUERY
  SELECT u.id, u.normalized_email, u.display_name, uc.credential_version
  FROM identity.users u
  INNER JOIN identity.user_credentials uc ON uc.user_id = u.id AND uc.authentication_realm = 'PLATFORM'
  WHERE u.id = v_user_id;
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
#variable_conflict use_column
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

  UPDATE identity.users u
  SET status = CASE WHEN u.status = 'invited' THEN 'active' ELSE u.status END,
      updated_at = now()
  WHERE u.id = v_inv.user_id;

  UPDATE platform.platform_memberships pm
  SET status = CASE WHEN pm.status = 'invited' THEN 'active' ELSE pm.status END,
      updated_at = now()
  WHERE pm.id = v_inv.platform_membership_id;

  UPDATE identity.account_invitations ai
  SET accepted_at = now()
  WHERE ai.id = v_inv.id;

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
#variable_conflict use_column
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

  INSERT INTO identity.user_credentials AS uc (
    user_id, authentication_realm, password_hash, password_changed_at, must_change_password, credential_version
  ) VALUES (
    v_user_id, 'TENANT', p_new_password_hash, now(), false, 1
  )
  ON CONFLICT (user_id, authentication_realm)
  DO UPDATE SET
    password_hash = EXCLUDED.password_hash,
    password_changed_at = now(),
    must_change_password = false,
    credential_version = uc.credential_version + 1,
    updated_at = now();

  UPDATE identity.sessions s
  SET revoked_at = now(), revocation_reason = 'PASSWORD_RESET', updated_at = now()
  WHERE s.user_id = v_user_id
    AND s.authentication_realm = 'TENANT'
    AND s.revoked_at IS NULL;

  UPDATE identity.authentication_challenges ac
  SET consumed_at = now()
  WHERE ac.user_id = v_user_id
    AND ac.authentication_realm = 'TENANT'
    AND ac.consumed_at IS NULL;

  RETURN QUERY
  SELECT u.id, u.normalized_email, u.display_name, uc.credential_version
  FROM identity.users u
  INNER JOIN identity.user_credentials uc ON uc.user_id = u.id AND uc.authentication_realm = 'TENANT'
  WHERE u.id = v_user_id;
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
#variable_conflict use_column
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

  UPDATE identity.users u
  SET status = CASE WHEN u.status = 'invited' THEN 'active' ELSE u.status END,
      updated_at = now()
  WHERE u.id = v_inv.user_id;

  UPDATE identity.tenant_memberships tm
  SET status = CASE WHEN tm.status = 'invited' THEN 'active' ELSE tm.status END,
      updated_at = now()
  WHERE tm.id = v_inv.tenant_membership_id AND tm.tenant_id = v_inv.tenant_id;

  IF v_inv.company_membership_id IS NOT NULL THEN
    UPDATE identity.company_memberships cm
    SET status = CASE WHEN cm.status = 'invited' THEN 'active' ELSE cm.status END,
        updated_at = now()
    WHERE cm.id = v_inv.company_membership_id AND cm.tenant_id = v_inv.tenant_id;
  END IF;

  UPDATE identity.account_invitations ai
  SET accepted_at = now()
  WHERE ai.id = v_inv.id;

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
#variable_conflict use_column
DECLARE
  v_tenant_id uuid;
BEGIN
  PERFORM identity._assert_realm_caller(p_realm);
  v_tenant_id := CASE WHEN p_realm = 'PLATFORM' THEN NULL ELSE p_tenant_id END;

  RETURN QUERY
  INSERT INTO identity.login_restrictions AS lr (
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
    user_id = COALESCE(EXCLUDED.user_id, lr.user_id),
    tenant_id = COALESCE(EXCLUDED.tenant_id, lr.tenant_id),
    failure_count = CASE
      WHEN lr.restricted_until IS NOT NULL AND lr.restricted_until <= now() THEN 1
      WHEN lr.last_attempt_at < now() - make_interval(mins => p_restriction_minutes) THEN 1
      ELSE lr.failure_count + 1
    END,
    window_started_at = CASE
      WHEN lr.restricted_until IS NOT NULL AND lr.restricted_until <= now() THEN now()
      WHEN lr.last_attempt_at < now() - make_interval(mins => p_restriction_minutes) THEN now()
      ELSE lr.window_started_at
    END,
    last_attempt_at = now(),
    restricted_until = CASE
      WHEN lr.restricted_until IS NOT NULL AND lr.restricted_until > now() THEN lr.restricted_until
      WHEN (
        CASE
          WHEN lr.restricted_until IS NOT NULL AND lr.restricted_until <= now() THEN 1
          WHEN lr.last_attempt_at < now() - make_interval(mins => p_restriction_minutes) THEN 1
          ELSE lr.failure_count + 1
        END
      ) >= p_threshold THEN now() + make_interval(mins => p_restriction_minutes)
      ELSE NULL
    END,
    updated_at = now()
  RETURNING
    lr.failure_count,
    lr.restricted_until,
    (lr.restricted_until IS NOT NULL AND lr.restricted_until > now());
END;
$$;
