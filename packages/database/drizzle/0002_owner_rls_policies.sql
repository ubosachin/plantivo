-- ==============================================================================
-- Migration 0002: Explicit RLS Owner Policies for plantivo_owner (NOLOGIN)
-- Runtime roles (plantivo_api, plantivo_worker, plantivo_platform_api) are NOT
-- members of plantivo_owner and remain strictly bound by their scoped policies.
-- ==============================================================================

DO $$
DECLARE
  r RECORD;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'plantivo_owner') THEN
    FOR r IN
      SELECT n.nspname AS schema_name, c.relname AS table_name
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE c.relrowsecurity = true
        AND n.nspname IN ('platform', 'core', 'identity', 'audit', 'jobs')
    LOOP
      EXECUTE format(
        'DROP POLICY IF EXISTS p_owner_full_access ON %I.%I',
        r.schema_name,
        r.table_name
      );
      EXECUTE format(
        'CREATE POLICY p_owner_full_access ON %I.%I FOR ALL TO plantivo_owner USING (true) WITH CHECK (true)',
        r.schema_name,
        r.table_name
      );
    END LOOP;
  END IF;
END
$$;
