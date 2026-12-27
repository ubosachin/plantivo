# Plantivo Console RBAC Matrix (Phase 3)

Phase 3 enforces a centrally defined, deny-by-default authorization matrix across 5 platform roles (`PlatformRole`) and 34 permission codes (`ALL_PLATFORM_PERMISSION_CODES`) in `@plantivo/contracts` and `@plantivo/authorization`. Both `apps/admin` UI controls (`<PermissionGuard>`) and `apps/api` backend route handlers (`requireConsolePermission`) evaluate these permissions independently; mandatory MFA (`mfaEnabled === true`) is required prior to granting any permission.

## Complete 5-Role Permission Matrix

| Permission Code                 | OWNER | ADMIN | SUPPORT | BILLING | AUDITOR |
| ------------------------------- | :---: | :---: | :-----: | :-----: | :-----: |
| `platform.dashboard.read`       |  Yes  |  Yes  |   Yes   |   Yes   |   Yes   |
| `platform.tenants.read`         |  Yes  |  Yes  |   Yes   |   Yes   |   Yes   |
| `platform.tenants.create`       |  Yes  |  Yes  |    —    |    —    |    —    |
| `platform.tenants.update`       |  Yes  |  Yes  |    —    |    —    |    —    |
| `platform.tenants.suspend`      |  Yes  |  Yes  |    —    |    —    |    —    |
| `platform.tenants.reactivate`   |  Yes  |  Yes  |    —    |    —    |    —    |
| `platform.tenants.archive`      |  Yes  |   —   |    —    |    —    |    —    |
| `platform.tenant_admins.read`   |  Yes  |  Yes  |   Yes   |    —    |   Yes   |
| `platform.tenant_admins.invite` |  Yes  |  Yes  |    —    |    —    |    —    |
| `platform.tenant_admins.resend` |  Yes  |  Yes  |   Yes   |    —    |    —    |
| `platform.tenant_admins.revoke` |  Yes  |  Yes  |    —    |    —    |    —    |
| `platform.modules.read`         |  Yes  |  Yes  |   Yes   |   Yes   |   Yes   |
| `platform.entitlements.manage`  |  Yes  |  Yes  |    —    |    —    |    —    |
| `platform.subscriptions.read`   |  Yes  |  Yes  |    —    |   Yes   |   Yes   |
| `platform.subscriptions.assign` |  Yes  |   —   |    —    |   Yes   |    —    |
| `platform.usage.read`           |  Yes  |  Yes  |    —    |   Yes   |   Yes   |
| `platform.usage.manage`         |  Yes  |  Yes  |    —    |    —    |    —    |
| `platform.domains.read`         |  Yes  |  Yes  |   Yes   |    —    |   Yes   |
| `platform.domains.manage`       |  Yes  |  Yes  |    —    |    —    |    —    |
| `platform.branding.read`        |  Yes  |  Yes  |   Yes   |    —    |   Yes   |
| `platform.team.read`            |  Yes  |  Yes  |    —    |    —    |   Yes   |
| `platform.team.manage`          |  Yes  |   —   |    —    |    —    |    —    |
| `platform.security.read`        |  Yes  |  Yes  |    —    |    —    |   Yes   |
| `platform.sessions.revoke`      |  Yes  |   —   |    —    |    —    |    —    |
| `platform.audit.read`           |  Yes  |  Yes  |    —    |    —    |   Yes   |
| `platform.reports.read`         |  Yes  |  Yes  |    —    |   Yes   |   Yes   |
| `platform.reports.export`       |  Yes  |  Yes  |    —    |   Yes   |    —    |
| `platform.system.read`          |  Yes  |  Yes  |   Yes   |    —    |   Yes   |
| `platform.jobs.retry`           |  Yes  |  Yes  |    —    |    —    |    —    |
| `platform.notifications.read`   |  Yes  |  Yes  |   Yes   |   Yes   |   Yes   |
| `platform.notifications.manage` |  Yes  |  Yes  |   Yes   |   Yes   |    —    |
| `platform.settings.read`        |  Yes  |  Yes  |    —    |    —    |   Yes   |
| `platform.settings.update`      |  Yes  |   —   |    —    |    —    |    —    |
| `platform.search.read`          |  Yes  |  Yes  |   Yes   |   Yes   |   Yes   |

## Last-Owner & Privilege-Escalation Protections

Enforced inside both API service handlers and database procedures (`platform.update_platform_member_role`, `platform.set_platform_member_status`):

1. An operator cannot change or suspend their own platform membership.
2. Only `PLATFORM_OWNER` (`platform.team.manage`) can invite staff, assign/promote `PLATFORM_OWNER`, revoke invitations, or update global `platform_settings`.
3. Downgrading or suspending the final active `PLATFORM_OWNER` raises a deterministic `CONFLICT` error.

## Diagram 4 — Platform Role Evaluation & Escalation Guard

```mermaid
flowchart TD
    Caller["Authenticated Console Principal"] --> ActiveCheck{"Membership Active + MFA Enrolled?"}
    ActiveCheck -->|No| Deny["403 AuthorizationDenied"]
    ActiveCheck -->|Yes| Matrix["Lookup PLATFORM_ROLE_PERMISSIONS[platformRole]"]
    Matrix --> TargetCheck{"Team Governance Mutation?"}
    TargetCheck -->|No| Permit["Allow Operation (If Reauth Valid)"]
    TargetCheck -->|Yes| SelfCheck{"Target == Acting Operator?"}
    SelfCheck -->|Yes| BlockSelf["403/409 Cannot Mutate Self"]
    SelfCheck -->|No| LastOwner{"Last Active PLATFORM_OWNER Affected?"}
    LastOwner -->|Yes| BlockOwner["409 Must Retain Active Owner"]
    LastOwner -->|No| Permit
```
