# Structured Security Audit Logging

Audit logs are split cleanly between platform governance and tenant operations:

- `audit.platform_audit_logs`: Records `DATABASE_MIGRATION_COMPLETED`, platform tenant lifecycle actions, and unauthenticated/platform worker errors.
- `audit.tenant_audit_logs`: Records tenant-visible events (`MODULE_ACCESS_DENIED`, `TENANT_ACCESS_DENIED`, `WORKER_JOB_FAILED`, etc.) protected by `FORCE ROW LEVEL SECURITY` (`tenant_id = core.current_tenant_id()`).

## Append-Only Integrity

Runtime roles (`plantivo_api`, `plantivo_worker`, `plantivo_platform_api`) hold `INSERT` (and `SELECT` where permitted) only — **never** `UPDATE`, `DELETE`, or `TRUNCATE`. Sensitive keys (`password`, `secret`, `token`, `authorization`, `cookie`, `connectionString`) are automatically redacted before persistence.
