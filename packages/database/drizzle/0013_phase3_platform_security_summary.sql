-- ==============================================================================
-- Migration 0013: Phase 3 Narrow SECURITY DEFINER Security Summary Procedure
-- Exposes aggregate PLATFORM-realm counts (including login_restrictions) without
-- granting broad table SELECT on identity.login_restrictions to plantivo_platform_api.
-- ==============================================================================

CREATE OR REPLACE FUNCTION platform.get_platform_security_summary()
RETURNS TABLE (
  active_platform_sessions bigint,
  active_staff_count bigint,
  mfa_enrolled_staff_count bigint,
  failed_logins_24h bigint,
  restricted_accounts_count bigint,
  suspended_memberships_count bigint,
  recent_privilege_changes_count bigint,
  recent_recovery_events_count bigint
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = platform, identity, pg_catalog
AS $$
BEGIN
  PERFORM platform._assert_console_caller();

  RETURN QUERY
  SELECT
    (
      SELECT count(*)::bigint
      FROM identity.sessions s
      WHERE s.authentication_realm = 'PLATFORM'
        AND s.revoked_at IS NULL
        AND s.idle_expires_at > now()
        AND s.absolute_expires_at > now()
    ) AS active_platform_sessions,
    (
      SELECT count(*)::bigint
      FROM platform.platform_memberships pm
      WHERE pm.status = 'active'
    ) AS active_staff_count,
    (
      SELECT count(*)::bigint
      FROM platform.platform_memberships pm
      WHERE pm.status = 'active'
        AND EXISTS (
          SELECT 1
          FROM identity.mfa_factors mf
          WHERE mf.user_id = pm.user_id
            AND mf.authentication_realm = 'PLATFORM'
            AND mf.status = 'ACTIVE'
        )
    ) AS mfa_enrolled_staff_count,
    (
      SELECT count(*)::bigint
      FROM identity.login_attempts la
      WHERE la.authentication_realm = 'PLATFORM'
        AND la.outcome IN ('failure', 'restricted')
        AND la.attempted_at >= now() - interval '24 hours'
    ) AS failed_logins_24h,
    (
      SELECT count(*)::bigint
      FROM identity.login_restrictions lr
      WHERE lr.authentication_realm = 'PLATFORM'
        AND lr.restricted_until > now()
    ) AS restricted_accounts_count,
    (
      SELECT count(*)::bigint
      FROM platform.platform_memberships pm
      WHERE pm.status = 'suspended'
    ) AS suspended_memberships_count,
    (
      SELECT count(*)::bigint
      FROM identity.security_events se
      WHERE se.authentication_realm = 'PLATFORM'
        AND se.created_at >= now() - interval '7 days'
        AND se.event_type IN (
          'PLATFORM_ROLE_CHANGED',
          'PLATFORM_MEMBERSHIP_SUSPENDED',
          'PLATFORM_STAFF_INVITED'
        )
    ) AS recent_privilege_changes_count,
    (
      SELECT count(*)::bigint
      FROM identity.security_events se
      WHERE se.authentication_realm = 'PLATFORM'
        AND se.created_at >= now() - interval '7 days'
        AND se.event_type IN (
          'AUTH_PASSWORD_RESET_COMPLETED',
          'AUTH_RECOVERY_CODE_USED',
          'AUTH_MFA_RECOVERY_REGENERATED'
        )
    ) AS recent_recovery_events_count;
END;
$$;
--> statement-breakpoint

DO $$
BEGIN
  REVOKE ALL ON FUNCTION platform.get_platform_security_summary() FROM PUBLIC;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'plantivo_platform_api')
     AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'plantivo_owner') THEN
    GRANT EXECUTE ON FUNCTION platform.get_platform_security_summary() TO plantivo_platform_api, plantivo_owner;
  END IF;
END
$$;
