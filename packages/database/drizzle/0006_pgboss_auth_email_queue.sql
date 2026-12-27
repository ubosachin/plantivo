-- ==============================================================================
-- Migration 0006: Register pg-boss send-auth-email queue and refresh grants
-- ==============================================================================

SELECT pgboss.create_queue('send-auth-email', '{"policy":"standard","partition":true,"retryLimit":3,"retryDelay":5}'::jsonb);
--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'plantivo_worker')
     AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'plantivo_api') THEN
    GRANT ALL ON ALL TABLES IN SCHEMA pgboss TO plantivo_worker;
    GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA pgboss TO plantivo_api;
  END IF;
END
$$;
