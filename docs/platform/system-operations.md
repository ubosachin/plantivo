# System Operations, Notifications, Reports & Worker Monitoring

## Operational Notification Centre & Worker Sweep (`apps/worker`)

- **Worker Queue (`platform-notifications`):** Initialized in `0009` inside `pgboss` and executed periodically (`runPlatformNotificationSweep`) by `apps/worker` (`WORKER_CONCURRENCY`, `platform.generate_platform_notifications_sweep()`).
- **Automated Alerts Generated:**
  - Trials expiring within configured reminder window (`trialReminderDaysBefore`).
  - Active/grace subscriptions expiring within `subscriptionExpiryReminderDaysBefore`.
  - Organizations crossing `usageWarningThresholdPercent` (`>= 90%` default) against configured resource limits.
- **Deduplication & Targeting:** Unique partial index `uq_platform_notifications_dedup` prevents notification storms across repeated worker sweeps; per-operator read/unread state is stored in `platform.platform_notification_recipients`.

## Operational Reports & Exports (`/reports`)

Licensed and authorized operators (`platform.reports.read` / `platform.reports.export`) generate sanitized operational reports (`ORGANIZATION_DIRECTORY`, `SUBSCRIPTIONS_RENEWALS`, `USAGE_UTILIZATION`, `MODULE_ADOPTION`, `AUDIT_SUMMARY`, `DOMAIN_REGISTRY`):

- Live JSON preview (`GET /api/v1/platform/reports/:reportCode/preview`)
- Real CSV and RFC-compliant OpenXML `.xlsx` archive generation (`POST /api/v1/platform/reports/:reportCode/export`, using `spreadsheet-writer.ts` + CSV formula-injection neutralization) saved via `@plantivo/tenancy` tenant/platform-scoped storage (`buildPlatformExportObjectKey`) and recorded in `platform.platform_exports` with TTL expiry and tracked download links (`GET /api/v1/platform/exports/:exportId/download`).

## System Health, Background Jobs & Platform Settings

- **System Health (`/system/health`):** Live PostgreSQL latency and pool idle stats, latest applied Drizzle migration count/state, latest `jobs.worker_heartbeats` active worker status, email/storage adapter status (`LOCAL` vs `SMTP` / `S3`), and `pgboss` queue depth (`active`, `failed`, `done`). Uninstrumented host OS metrics (CPU, RAM, network throughput) explicitly render `"Monitoring not configured"` rather than synthetic percentages.
- **Background Jobs (`/system/jobs`):** Inspect `pgboss.job` states across queues without granting general SQL access (`platform.list_pgboss_jobs`). Allowlisted retries (`platform.retry_allowlisted_pgboss_job`) are strictly constrained to `tenant-verification` and `platform-notifications`, require `platform.jobs.retry` + mandatory reason, and emit audit records.
- **Global Platform Settings (`/settings/platform`):** Stores typed JSONB categories (`general`, `organization_defaults`, `notifications`, `security_defaults`, `session_policies`) in `platform.platform_settings` with `version`-checked updates, recent password reauthentication, and full before/after diffs in `platform.platform_setting_history`.

## Diagram 13 — Background Worker Notification & Report Export Pipelines

```mermaid
flowchart LR
    Cron["pg-boss Worker Schedule"] -->|"platform-notifications"| Sweep["platform.generate_platform_notifications_sweep()"]
    Sweep --> Dedup["Upsert Deduplicated Notifications + Per-Role Recipients"]
    Dedup --> Bell["Topbar NotificationDropdown (30s Unread Badge)"]

    Op["Operator /reports"] -->|"POST .../export (csv | xlsx)"| Gen["Generate CSV (Safe Escaping) or XLSX"]
    Gen --> Store["@plantivo/tenancy Storage Adapter (Local / S3)"]
    Store --> Record["platform.platform_exports Metadata + Download Stream"]
```

## Diagram 14 — Command Palette (`Cmd/Ctrl+K`) Global Search Scope

```mermaid
flowchart TD
    Query["GET /api/v1/platform/search?q=..."] --> CheckPerm["Filter Result Groups by Caller Permissions"]
    CheckPerm --> Orgs["Organizations (platform.tenants.read)"]
    CheckPerm --> Admins["Client Administrators (platform.tenant_admins.read)"]
    CheckPerm --> Domains["Domains (platform.domains.read)"]
    CheckPerm --> Modules["Modules (platform.modules.read)"]
    CheckPerm --> Subs["Subscriptions (platform.subscriptions.read)"]
```
