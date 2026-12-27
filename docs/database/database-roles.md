# PostgreSQL Least-Privilege Roles & Permissions

Plantivo separates object ownership, migration execution, customer API access, background processing, and platform control-plane access across distinct PostgreSQL roles.

| Role                    | Login     | Bypass RLS | Purpose & Permissions                                                                                                                                                                                                                                                                                                       |
| ----------------------- | --------- | ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `plantivo_owner`        | `NOLOGIN` | `false`    | Owns all schemas, tables, functions, and `pgboss` objects. Never used by runtime APIs or worker processes.                                                                                                                                                                                                                  |
| `plantivo_migrator`     | `LOGIN`   | `false`    | Member of `plantivo_owner`; executes Drizzle migrations (`0000`–`0008`), seeds, and CLI admin bootstrapping via `SET ROLE plantivo_owner`.                                                                                                                                                                                  |
| `plantivo_api`          | `LOGIN`   | `false`    | Runtime Customer ERP Express API role. Bound by `FORCE ROW LEVEL SECURITY`. Executes `TENANT` auth helpers (guarded by `_assert_realm_caller('TENANT')`) and `jobs.email_deliveries` (`SELECT, INSERT` under `p_email_deliveries_api_select`). Cannot query `platform.platform_memberships` or `audit.platform_audit_logs`. |
| `plantivo_worker`       | `LOGIN`   | `false`    | Runtime `pg-boss` worker role. Queue processing (`tenant-verification`, `system-heartbeat`, `send-auth-email`), encrypted `jobs.email_deliveries` delivery updates, and tenant-scoped RLS job execution.                                                                                                                    |
| `plantivo_platform_api` | `LOGIN`   | `false`    | Runtime Plantivo Console API role. Manages `platform.*`, `audit.platform_audit_logs`, and `PLATFORM` auth helpers (guarded by `_assert_realm_caller('PLATFORM')`). Has **zero** access to `core.companies` business records, `identity.company_memberships`, `TENANT` sessions, or `audit.tenant_audit_logs`.               |

## Reserved Future Roles

- `plantivo_reporting` (read-only replica / analytics role scoped to reporting views)
- `plantivo_backup` (restricted dump-only role with read privileges for automated backups)
- `plantivo_monitor` (PG metrics & `pg_stat_*` telemetry only)
- `plantivo_auditor` (read-only access to `audit.*` tables for compliance audits)
