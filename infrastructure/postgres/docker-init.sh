#!/usr/bin/env bash
set -euo pipefail

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<-EOSQL
  DO \$\$
  BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'plantivo_owner') THEN
      CREATE ROLE plantivo_owner NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'plantivo_migrator') THEN
      CREATE ROLE plantivo_migrator LOGIN PASSWORD '${PLANTIVO_MIGRATOR_PASSWORD:-plantivo_dev_migrator_pass}'
        NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION IN ROLE plantivo_owner;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'plantivo_api') THEN
      CREATE ROLE plantivo_api LOGIN PASSWORD '${PLANTIVO_API_PASSWORD:-plantivo_dev_api_pass}'
        NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'plantivo_worker') THEN
      CREATE ROLE plantivo_worker LOGIN PASSWORD '${PLANTIVO_WORKER_PASSWORD:-plantivo_dev_worker_pass}'
        NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'plantivo_platform_api') THEN
      CREATE ROLE plantivo_platform_api LOGIN PASSWORD '${PLANTIVO_PLATFORM_PASSWORD:-plantivo_dev_platform_pass}'
        NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
    END IF;
  END
  \$\$;

  REVOKE ALL ON SCHEMA public FROM PUBLIC;
  GRANT CONNECT ON DATABASE "$POSTGRES_DB" TO plantivo_api, plantivo_worker, plantivo_platform_api, plantivo_migrator;
  GRANT CREATE ON DATABASE "$POSTGRES_DB" TO plantivo_owner, plantivo_migrator;
EOSQL
