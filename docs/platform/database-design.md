# Platform Console Database Architecture (Migrations `0009`–`0013`)

Phase 3 preserves all Phase 1 and Phase 2 Drizzle migrations (`0000`–`0008`) untouched and introduces 5 additive migrations (`0009`–`0013`).

## Schema Extensions & New Tables

### Extensions to `platform.tenants` (`0009`)

- `country`, `primary_contact_email`, `primary_contact_phone`
- `suspended_by` (`FK -> identity.users.id`), `suspension_reference`
- `archived_by` (`FK -> identity.users.id`), `archive_reason`
- `version` (`integer NOT NULL DEFAULT 1`, optimistic concurrency lock)

### 9 New `platform.*` Tables (`0009`)

| Table                                       | Category                 | Purpose & Constraints                                                                                                                     |
| ------------------------------------------- | ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `platform.tenant_status_history`            | Global platform audit    | Immutable lifecycle transitions (`previous_status`, `new_status`, `reason`, `reference_code`, `actor_id`, `request_id`).                  |
| `platform.platform_notifications`           | Global platform ops      | Platform alert events (`category`, `severity`, `target_roles`, unique `deduplication_key` where not null).                                |
| `platform.platform_notification_recipients` | Per-operator inbox       | Tracks per-member read/unread state (`notification_id`, `platform_membership_id`, `read_at`).                                             |
| `platform.platform_settings`                | Global configuration     | JSONB keys (`general`, `organization_defaults`, `notifications`, `security_defaults`, `session_policies`) with optimistic `version >= 1`. |
| `platform.platform_setting_history`         | Configuration audit      | Append-only sanitized setting change log (`setting_key`, `previous_safe_value`, `new_safe_value`, `actor_id`, `reason`).                  |
| `platform.provisioning_operations`          | Global platform ops      | Tracks provisioning steps & enforces unique `idempotency_reference` (`PENDING`, `COMPLETED`, `FAILED`).                                   |
| `platform.module_dependencies`              | Global platform catalog  | Module prerequisites (`module_id <> depends_on_module_id`, `is_mandatory`).                                                               |
| `platform.usage_snapshots`                  | Tenant aggregate metrics | Daily usage time-series (`tenant_id`, `resource_type`, `quantity >= 0`, `snapshot_date`) for real trend reporting.                        |
| `platform.platform_exports`                 | Global platform ops      | Tracks CSV/XLSX report exports (`report_code`, `format`, `row_count`, `storage_object_key`, `expires_at`).                                |

## Security Boundary Procedures (`0010`, `0011`, `0013`) & Invite Outbox RLS (`0012`)

- **Boundary Assertion (`platform._assert_console_caller()`):** Every `SECURITY DEFINER` console procedure verifies `session_user IN ('plantivo_platform_api', 'plantivo_owner')` and fails closed otherwise.
- **Aggregate Read Views without Table Scans:** `platform.get_global_console_counts()`, `platform.get_per_tenant_aggregate_counts()`, `platform.get_tenant_company_metadata(uuid)`, `platform.list_tenant_admin_directory(uuid)`, `platform.get_tenant_security_summary(uuid)`, `platform.list_tenant_recent_security_events(uuid, integer)`, and `platform.get_platform_security_summary()` (`0013`).
- **Transactional Write Procedures:** `platform.provision_tenant_workspace(...)`, `platform.transition_tenant_lifecycle(...)`, `platform.invite_tenant_administrator(...)`, `platform.resend_tenant_admin_invitation(...)`, `platform.revoke_tenant_admin_invitation(uuid)`, `platform.set_tenant_admin_membership_status(...)`, `platform.invite_platform_staff(...)`, `platform.update_platform_member_role(...)`, `platform.set_platform_member_status(...)`, `platform.resend_platform_staff_invitation(...)`, `platform.revoke_platform_staff_invitation(uuid)`, `platform.revoke_platform_session_admin(uuid)`, and `platform.retry_allowlisted_pgboss_job(text, uuid)`.
- **Worker Notification Sweep (`0011`):** `platform.generate_platform_notifications_sweep()` runs as `plantivo_worker` on the `pg-boss` `platform-notifications` queue to generate deduplicated alerts for expiring trials, expiring subscriptions, and `>= 90%` quota consumption.
- **Scoped Tenant Invitation Outbox RLS (`0012`):** `p_email_deliveries_platform_tenant_invite` permits `plantivo_platform_api` to enqueue/inspect `jobs.email_deliveries` rows for tenant admins ONLY when `authentication_realm = 'TENANT' AND tenant_id IS NOT NULL AND template_key = 'TENANT_INVITATION'`.

## Diagram 5 — Phase 3 Entity Relationship Overview

```mermaid
erDiagram
    TENANTS ||--o{ TENANT_STATUS_HISTORY : "records transitions"
    TENANTS ||--o{ PROVISIONING_OPERATIONS : "idempotent create"
    TENANTS ||--o{ USAGE_SNAPSHOTS : "daily metrics"
    MODULES ||--o{ MODULE_DEPENDENCIES : "requires"
    PLATFORM_NOTIFICATIONS ||--o{ PLATFORM_NOTIFICATION_RECIPIENTS : "delivered to"
    PLATFORM_MEMBERSHIPS ||--o{ PLATFORM_NOTIFICATION_RECIPIENTS : "reads"
    PLATFORM_MEMBERSHIPS ||--o{ PLATFORM_EXPORTS : "generates"
    PLATFORM_SETTINGS ||--o{ PLATFORM_SETTING_HISTORY : "audits"
```
