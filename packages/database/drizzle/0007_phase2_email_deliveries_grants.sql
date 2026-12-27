-- Phase 2 Additive Grant & RLS Policy for plantivo_api on jobs.email_deliveries
-- Required so INSERT INTO jobs.email_deliveries ... RETURNING id operates under least-privilege plantivo_api.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'plantivo_api') THEN
    GRANT SELECT, INSERT ON jobs.email_deliveries TO plantivo_api;

    DROP POLICY IF EXISTS p_email_deliveries_api_select ON jobs.email_deliveries;
    CREATE POLICY p_email_deliveries_api_select ON jobs.email_deliveries
      FOR SELECT TO plantivo_api
      USING (
        authentication_realm = 'TENANT'
        AND (core.current_tenant_id() IS NULL OR tenant_id IS NULL OR tenant_id = core.current_tenant_id())
      );
  END IF;
END
$$;
