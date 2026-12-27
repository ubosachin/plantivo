-- ==============================================================================
-- Plantivo Least-Privilege PostgreSQL Role Initialization
-- Safe & idempotent: never drops or renames existing roles (including legacy vats_* roles).
-- ==============================================================================

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'plantivo_owner') THEN
    CREATE ROLE plantivo_owner NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'plantivo_migrator') THEN
    CREATE ROLE plantivo_migrator LOGIN PASSWORD 'plantivo_dev_migrator_pass'
      NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION IN ROLE plantivo_owner;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'plantivo_api') THEN
    CREATE ROLE plantivo_api LOGIN PASSWORD 'plantivo_dev_api_pass'
      NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'plantivo_worker') THEN
    CREATE ROLE plantivo_worker LOGIN PASSWORD 'plantivo_dev_worker_pass'
      NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'plantivo_platform_api') THEN
    CREATE ROLE plantivo_platform_api LOGIN PASSWORD 'plantivo_dev_platform_pass'
      NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
  END IF;
END
$$;
