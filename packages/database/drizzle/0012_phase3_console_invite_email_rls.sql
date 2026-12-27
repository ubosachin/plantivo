-- Additive Phase 3 migration 0012:
-- Permit plantivo_platform_api to enqueue and inspect ONLY TENANT_INVITATION delivery rows
-- when provisioning organizations or inviting/resending tenant administrator invitations.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'plantivo_platform_api') THEN
    DROP POLICY IF EXISTS p_email_deliveries_platform_tenant_invite_insert ON jobs.email_deliveries;
    CREATE POLICY p_email_deliveries_platform_tenant_invite_insert ON jobs.email_deliveries
      FOR INSERT TO plantivo_platform_api
      WITH CHECK (
        authentication_realm = 'TENANT'
        AND tenant_id IS NOT NULL
        AND template_key = 'TENANT_INVITATION'
      );

    DROP POLICY IF EXISTS p_email_deliveries_platform_tenant_invite_select ON jobs.email_deliveries;
    CREATE POLICY p_email_deliveries_platform_tenant_invite_select ON jobs.email_deliveries
      FOR SELECT TO plantivo_platform_api
      USING (
        authentication_realm = 'TENANT'
        AND tenant_id IS NOT NULL
        AND template_key = 'TENANT_INVITATION'
      );
  END IF;
END
$$;
