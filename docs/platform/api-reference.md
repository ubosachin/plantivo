# Plantivo Console REST API Reference (`/api/v1/platform/*`)

All endpoints below are mounted under `/api/v1/platform`, require a verified `PLATFORM` realm session (`plantivo_platform_api`), enforce completed TOTP MFA (`mfaEnabled === true`), enforce CSRF tokens on state-changing routes, and deny access unless the caller's role explicitly grants the listed permission code.

## Dashboard & Global Search

| Method | Path                                           | Permission                    | Reauth | Purpose                                          |
| ------ | ---------------------------------------------- | ----------------------------- | :----: | ------------------------------------------------ |
| `GET`  | `/api/v1/platform/dashboard/summary`           | `platform.dashboard.read`     |   —    | 12 live PostgreSQL KPI cards + last updated      |
| `GET`  | `/api/v1/platform/dashboard/trends`            | `platform.dashboard.read`     |   —    | Recorded creation & active tenant series         |
| `GET`  | `/api/v1/platform/dashboard/plan-distribution` | `platform.subscriptions.read` |   —    | Active/trialing subscription breakdown by plan   |
| `GET`  | `/api/v1/platform/dashboard/module-adoption`   | `platform.modules.read`       |   —    | Tenant licensing adoption across ERP modules     |
| `GET`  | `/api/v1/platform/dashboard/alerts`            | `platform.notifications.read` |   —    | Operational attention list & warnings            |
| `GET`  | `/api/v1/platform/search`                      | `platform.search.read`        |   —    | Permission-filtered `Cmd+K` search across groups |

## Organizations, Provisioning, Lifecycle & Client Administrators

| Method  | Path                                                                     | Permission                      | Reauth | Purpose                                          |
| ------- | ------------------------------------------------------------------------ | ------------------------------- | :----: | ------------------------------------------------ |
| `GET`   | `/api/v1/platform/tenants/check-availability`                            | `platform.tenants.create`       |   —    | Unique tenant code, slug & subdomain check       |
| `GET`   | `/api/v1/platform/tenants`                                               | `platform.tenants.read`         |   —    | Server-side paginated/filtered tenant directory  |
| `POST`  | `/api/v1/platform/tenants/provision`                                     | `platform.tenants.create`       |  Yes   | Idempotent atomic 5-step workspace provisioning  |
| `GET`   | `/api/v1/platform/tenants/:tenantId`                                     | `platform.tenants.read`         |   —    | Organization overview & lifecycle history        |
| `PATCH` | `/api/v1/platform/tenants/:tenantId`                                     | `platform.tenants.update`       |   —    | Optimistic-locked metadata update                |
| `POST`  | `/api/v1/platform/tenants/:tenantId/suspend`                             | `platform.tenants.suspend`      |  Yes   | Suspend tenant + revoke tenant sessions          |
| `POST`  | `/api/v1/platform/tenants/:tenantId/reactivate`                          | `platform.tenants.reactivate`   |  Yes   | Restore suspended workspace & re-evaluate access |
| `POST`  | `/api/v1/platform/tenants/:tenantId/archive`                             | `platform.tenants.archive`      |  Yes   | Owner-only non-destructive archival              |
| `GET`   | `/api/v1/platform/tenants/:tenantId/companies`                           | `platform.tenants.read`         |   —    | Sanitized company/plant/warehouse/member counts  |
| `GET`   | `/api/v1/platform/tenants/:tenantId/administrators`                      | `platform.tenant_admins.read`   |   —    | Tenant administrator statuses & invite state     |
| `GET`   | `/api/v1/platform/tenants/:tenantId/subscription`                        | `platform.subscriptions.read`   |   —    | Active subscription & plan version metadata      |
| `GET`   | `/api/v1/platform/tenants/:tenantId/modules`                             | `platform.modules.read`         |   —    | Effective module state & entitlement overrides   |
| `GET`   | `/api/v1/platform/tenants/:tenantId/usage`                               | `platform.usage.read`           |   —    | Current consumption vs quota limits              |
| `GET`   | `/api/v1/platform/tenants/:tenantId/domains`                             | `platform.domains.read`         |   —    | Registered subdomains & custom domains           |
| `GET`   | `/api/v1/platform/tenants/:tenantId/branding`                            | `platform.branding.read`        |   —    | White-label palette & asset references           |
| `GET`   | `/api/v1/platform/tenants/:tenantId/security-summary`                    | `platform.security.read`        |   —    | Masked tenant security counters (no secrets)     |
| `GET`   | `/api/v1/platform/tenants/:tenantId/activity`                            | `platform.audit.read`           |   —    | Tenant-related platform administrative audit log |
| `GET`   | `/api/v1/platform/client-administrators`                                 | `platform.tenant_admins.read`   |   —    | Cross-tenant admin directory                     |
| `POST`  | `/api/v1/platform/tenants/:tenantId/administrators/invite`               | `platform.tenant_admins.invite` |  Yes   | Enqueue `TENANT_INVITATION` outbox email         |
| `POST`  | `/api/v1/platform/invitations/:invitationId/resend`                      | `platform.tenant_admins.resend` |   —    | Support/Admin-accessible safe invite resend      |
| `POST`  | `/api/v1/platform/invitations/:invitationId/revoke`                      | `platform.tenant_admins.revoke` |  Yes   | Revoke pending invitation token                  |
| `POST`  | `/api/v1/platform/tenants/:tenantId/administrators/:membershipId/status` | `platform.tenant_admins.invite` |  Yes   | Suspend or reactivate tenant admin membership    |

## Commercial Licensing, Usage, Domains & Branding

| Method   | Path                                                             | Permission                      | Reauth | Purpose                                                 |
| -------- | ---------------------------------------------------------------- | ------------------------------- | :----: | ------------------------------------------------------- |
| `GET`    | `/api/v1/platform/subscriptions`                                 | `platform.subscriptions.read`   |   —    | Cross-tenant subscription directory                     |
| `GET`    | `/api/v1/platform/subscriptions/:subscriptionId`                 | `platform.subscriptions.read`   |   —    | Subscription version & grace details                    |
| `GET`    | `/api/v1/platform/plans`                                         | `platform.subscriptions.read`   |   —    | Active plans & version catalog                          |
| `GET`    | `/api/v1/platform/plans/:planId/versions`                        | `platform.subscriptions.read`   |   —    | Plan version modules & limit templates                  |
| `POST`   | `/api/v1/platform/tenants/:tenantId/subscription/assign`         | `platform.subscriptions.assign` |  Yes   | Assign plan version & trial/period dates                |
| `GET`    | `/api/v1/platform/modules`                                       | `platform.modules.read`         |   —    | Full catalog distinguishing `AVAILABLE` vs `REGISTERED` |
| `GET`    | `/api/v1/platform/modules/:moduleId`                             | `platform.modules.read`         |   —    | Module dependencies & tenant adoption detail            |
| `GET`    | `/api/v1/platform/entitlements`                                  | `platform.modules.read`         |   —    | Cross-tenant active/scheduled overrides                 |
| `POST`   | `/api/v1/platform/tenants/:tenantId/entitlements`                | `platform.entitlements.manage`  |  Yes   | Create override with optional dependency auto-enable    |
| `PATCH`  | `/api/v1/platform/entitlements/:entitlementId`                   | `platform.entitlements.manage`  |  Yes   | Update override state/reason/window                     |
| `DELETE` | `/api/v1/platform/tenants/:tenantId/entitlements/:entitlementId` | `platform.entitlements.manage`  |  Yes   | Remove entitlement override                             |
| `GET`    | `/api/v1/platform/usage`                                         | `platform.usage.read`           |   —    | Quota consumption & overage threshold directory         |
| `PUT`    | `/api/v1/platform/tenants/:tenantId/usage-limits/:resourceType`  | `platform.usage.manage`         |  Yes   | Configure numeric override or unlimited (`-1`)          |
| `GET`    | `/api/v1/platform/domains`                                       | `platform.domains.read`         |   —    | Global domain registry & verification states            |
| `GET`    | `/api/v1/platform/domains/:domainId`                             | `platform.domains.read`         |   —    | DNS TXT/domain diagnostic detail                        |
| `POST`   | `/api/v1/platform/tenants/:tenantId/domains`                     | `platform.domains.manage`       |  Yes   | Register pending subdomain or custom domain             |
| `POST`   | `/api/v1/platform/tenants/:tenantId/domains/:domainId/primary`   | `platform.domains.manage`       |  Yes   | Promote verified domain as primary                      |
| `DELETE` | `/api/v1/platform/tenants/:tenantId/domains/:domainId`           | `platform.domains.manage`       |  Yes   | Remove pending/non-primary domain                       |
| `GET`    | `/api/v1/platform/branding`                                      | `platform.branding.read`        |   —    | Cross-tenant white-label branding summary               |

## Team Governance, Notifications, Security, Audit, Reports, System & Settings

| Method  | Path                                                     | Permission                      | Reauth | Purpose                                                                |
| ------- | -------------------------------------------------------- | ------------------------------- | :----: | ---------------------------------------------------------------------- |
| `GET`   | `/api/v1/platform/team`                                  | `platform.team.read`            |   —    | Console operators & pending staff invitations                          |
| `GET`   | `/api/v1/platform/team/permissions`                      | `platform.team.read`            |   —    | Fixed Phase 3 5-role RBAC permission matrix                            |
| `GET`   | `/api/v1/platform/team/:membershipId`                    | `platform.team.read`            |   —    | Console operator detail & active sessions                              |
| `POST`  | `/api/v1/platform/team/invite`                           | `platform.team.manage`          |  Yes   | Invite new platform operator (`PLATFORM_OWNER`)                        |
| `PATCH` | `/api/v1/platform/team/:membershipId/role`               | `platform.team.manage`          |  Yes   | Change role (enforces self & last-owner locks)                         |
| `POST`  | `/api/v1/platform/team/:membershipId/status`             | `platform.team.manage`          |  Yes   | Suspend/reactivate Console member                                      |
| `POST`  | `/api/v1/platform/team/:membershipId/revoke-sessions`    | `platform.sessions.revoke`      |  Yes   | Terminate all active Console sessions for member                       |
| `POST`  | `/api/v1/platform/team/invitations/:invitationId/resend` | `platform.team.manage`          |   —    | Resend Console staff invitation                                        |
| `POST`  | `/api/v1/platform/team/invitations/:invitationId/revoke` | `platform.team.manage`          |  Yes   | Revoke Console staff invitation                                        |
| `GET`   | `/api/v1/platform/notifications`                         | `platform.notifications.read`   |   —    | Paginated platform notifications                                       |
| `GET`   | `/api/v1/platform/notifications/unread-count`            | `platform.notifications.read`   |   —    | Polled unread notification badge count                                 |
| `POST`  | `/api/v1/platform/notifications/:notificationId/read`    | `platform.notifications.manage` |   —    | Mark notification read for caller                                      |
| `POST`  | `/api/v1/platform/notifications/read-all`                | `platform.notifications.manage` |   —    | Mark all notifications read for caller                                 |
| `GET`   | `/api/v1/platform/security/summary`                      | `platform.security.read`        |   —    | Console MFA, session & restriction telemetry                           |
| `GET`   | `/api/v1/platform/security/events`                       | `platform.security.read`        |   —    | Filtered `PLATFORM` security events                                    |
| `GET`   | `/api/v1/platform/security/sessions`                     | `platform.security.read`        |   —    | Active Console sessions across operators                               |
| `POST`  | `/api/v1/platform/security/sessions/:sessionId/revoke`   | `platform.sessions.revoke`      |  Yes   | Revoke targeted Console device session                                 |
| `GET`   | `/api/v1/platform/audit-logs`                            | `platform.audit.read`           |   —    | Append-only `platform_audit_logs` stream                               |
| `GET`   | `/api/v1/platform/audit-logs/export`                     | `platform.audit.read`           |   —    | Formula-safe sanitized audit CSV export                                |
| `GET`   | `/api/v1/platform/audit-logs/:eventId`                   | `platform.audit.read`           |   —    | Individual audit event diff/details                                    |
| `GET`   | `/api/v1/platform/system/health`                         | `platform.system.read`          |   —    | Live DB, migration, worker & queue diagnostics                         |
| `GET`   | `/api/v1/platform/system/jobs`                           | `platform.system.read`          |   —    | `pgboss.job` inspector via `SECURITY DEFINER` proc                     |
| `GET`   | `/api/v1/platform/system/jobs/:jobId`                    | `platform.system.read`          |   —    | Job payload & failure output inspection                                |
| `POST`  | `/api/v1/platform/system/jobs/:jobId/retry`              | `platform.jobs.retry`           |   —    | Retry allowlisted `tenant-verification` / `platform-notifications` job |
| `GET`   | `/api/v1/platform/settings`                              | `platform.settings.read`        |   —    | Read global `platform_settings` configuration                          |
| `PATCH` | `/api/v1/platform/settings`                              | `platform.settings.update`      |  Yes   | Version-checked settings update + history diff                         |
| `GET`   | `/api/v1/platform/settings/history`                      | `platform.settings.read`        |   —    | Settings mutation history                                              |
| `GET`   | `/api/v1/platform/reports`                               | `platform.reports.read`         |   —    | Sanitized operational report catalog                                   |
| `GET`   | `/api/v1/platform/reports/:reportCode/preview`           | `platform.reports.read`         |   —    | Live JSON report preview                                               |
| `POST`  | `/api/v1/platform/reports/:reportCode/export`            | `platform.reports.export`       |   —    | Generate & store CSV/XLSX report artifact                              |
| `GET`   | `/api/v1/platform/exports/:exportId/download`            | `platform.reports.export`       |   —    | Download stored CSV/XLSX export                                        |
