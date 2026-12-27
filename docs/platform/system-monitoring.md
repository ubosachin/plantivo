# System Monitoring, Background Jobs & Security Centre

System diagnostics, background queue inspection, and Console-wide security telemetry live under `/system/health`, `/system/jobs`, and `/security`.

## Key Controls

- **Honest Infrastructure Telemetry (`/system/health`):** Reports live PostgreSQL connectivity/latency/idle pool connections, applied Drizzle migrations (`14`), `jobs.worker_heartbeats` operational state, `pgboss` queue counters, and email/storage adapter modes (`LOCAL` vs `SMTP`/`S3`). Uninstrumented host OS metrics (CPU, memory, network throughput) explicitly show `"Monitoring not configured"`.
- **Safe `pg-boss` Queue Inspection (`/system/jobs`):** Queries job state, queue name, attempt counts, and sanitized failure categories through `platform.list_pgboss_jobs()` without revealing encrypted email payloads or reset tokens.
- **Allowlisted Retries (`POST /api/v1/platform/system/jobs/:jobId/retry`):** Strictly limited to `tenant-verification` and `platform-notifications` queues (`platform.retry_allowlisted_pgboss_job`). Auth-email jobs cannot be arbitrarily replayed from UI.
- **Security Centre (`/security`):** Summarizes active `PLATFORM` sessions, staff MFA coverage, 24h failed logins, and active temporary login restrictions via `platform.get_platform_security_summary()` (`0013`), plus authorized remote session revocation (`platform.sessions.revoke`).

## Diagram 13 — Console Security & Database Entities (`0009`–`0013`)

```mermaid
erDiagram
    TENANTS ||--o{ TENANT_STATUS_HISTORY : "lifecycle audit"
    TENANTS ||--o{ PROVISIONING_OPERATIONS : "idempotent keys"
    TENANTS ||--o{ USAGE_SNAPSHOTS : "daily telemetry"
    MODULES ||--o{ MODULE_DEPENDENCIES : "prerequisite graph"
    PLATFORM_NOTIFICATIONS ||--o{ PLATFORM_NOTIFICATION_RECIPIENTS : "operator read state"
    PLATFORM_SETTINGS ||--o{ PLATFORM_SETTING_HISTORY : "config change diffs"
    PLATFORM_MEMBERSHIPS ||--o{ PLATFORM_EXPORTS : "report history"
```
