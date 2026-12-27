# Structured Security Audit & Authentication Event Logging

Audit logs are strictly partitioned between platform governance and tenant workspaces, complemented by Phase 2 authentication event and login attempt history tables:

- `audit.platform_audit_logs`: Records `DATABASE_MIGRATION_COMPLETED`, `PLATFORM_OWNER_BOOTSTRAPPED`, platform tenant lifecycle actions, platform worker failures, and `PLATFORM` realm security events.
- `audit.tenant_audit_logs`: Records tenant-visible events (`MODULE_ACCESS_DENIED`, `TENANT_ACCESS_DENIED`, `WORKER_JOB_FAILED`, tenant auth lifecycle events) protected by `FORCE ROW LEVEL SECURITY` (`tenant_id = core.current_tenant_id()`).
- `identity.security_events`: Realm-scoped user/tenant security timeline rendered on `/settings/security` (`AUTH_LOGIN_SUCCESS`, `AUTH_LOGIN_FAILED`, `AUTH_MFA_ENROLLED`, `AUTH_MFA_VERIFIED`, `AUTH_MFA_RECOVERY_USED`, `AUTH_PASSWORD_RESET_REQUESTED`, `AUTH_PASSWORD_RESET_COMPLETED`, `AUTH_PASSWORD_CHANGED`, `AUTH_COMPANY_SWITCHED`, `AUTH_SESSION_REVOKED`, `AUTH_LOGOUT`, `AUTH_LOGOUT_ALL`, etc.).
- `identity.login_attempts`: Paginated device/browser/OS/masked-network sign-in log rendered in the user's configured timezone (`Asia/Kolkata` or tenant timezone, stored in UTC) on `/settings/login-history`.

## Append-Only Integrity & Redaction

Runtime roles (`plantivo_api`, `plantivo_worker`, `plantivo_platform_api`) hold `INSERT` (and `SELECT` where permitted) only — **never** `UPDATE`, `DELETE`, or `TRUNCATE` on audit tables. Sensitive keys (`password`, `passphrase`, `secret`, `token`, `recoveryCode`, `manualKey`, `qrCodeDataUri`, `authorization`, `cookie`, `x-csrf-token`, `connectionString`, `databaseUrl`) are automatically redacted before logging or audit persistence.
