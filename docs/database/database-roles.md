# PostgreSQL Least-Privilege Roles & Permissions

Plantivo separates object ownership, migration execution, customer API access, background processing, and platform control-plane access across distinct PostgreSQL roles.

| Role                    | Login     | Bypass RLS | Purpose & Permissions                                                                                                                                                                                                                        |
| ----------------------- | --------- | ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `plantivo_owner`        | `NOLOGIN` | `false`    | Owns all schemas, tables, functions, and `pgboss` objects. Never used by runtime apps.                                                                                                                                                       |
| `plantivo_migrator`     | `LOGIN`   | `false`    | Member of `plantivo_owner`; executes Drizzle migrations via `SET ROLE plantivo_owner`.                                                                                                                                                       |
| `plantivo_api`          | `LOGIN`   | `false`    | Runtime Express API role. Bound by `FORCE ROW LEVEL SECURITY`. Cannot modify/delete audit logs or read `platform_audit_logs`.                                                                                                                |
| `plantivo_worker`       | `LOGIN`   | `false`    | Runtime `pg-boss` worker role. Queue execution + tenant-scoped RLS job execution + heartbeats.                                                                                                                                               |
| `plantivo_platform_api` | `LOGIN`   | `false`    | Platform control plane role. Manages `platform.*` & `audit.platform_audit_logs`. Has **zero** grants on `core.branches`, `core.plants`, `core.warehouses`, `core.departments`, `identity.company_memberships`, or `audit.tenant_audit_logs`. |

## Reserved Future Roles

- `plantivo_reporting` (read-only replica / analytics role scoped to reporting views)
- `plantivo_backup` (restricted dump-only role with read privileges for automated backups)
- `plantivo_monitor` (PG metrics & `pg_stat_*` telemetry only)
- `plantivo_auditor` (read-only access to `audit.*` tables for compliance audits)
