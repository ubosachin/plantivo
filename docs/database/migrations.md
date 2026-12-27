# Database Migrations & Existing VATS Data Migration Strategy

## Drizzle Migration Sequence (`packages/database/drizzle/`)

1. `0000_plantivo_foundation.sql`: Creates active schemas (`platform`, `core`, `identity`, `audit`, `jobs`) and all 30 Phase 1 tables, composite foreign keys, unique constraints, and check constraints.
2. `0001_rls_functions_policies_grants.sql`: Installs `core.current_*()` helpers, `platform.resolve_tenant_by_hostname()`, enables & forces RLS on tenant/company/audit tables, and applies least-privilege grants.
3. `0002_owner_rls_policies.sql`: Attaches explicit owner policies for `plantivo_owner` (`NOLOGIN`) on RLS-forced tables so migrations and seeds work cleanly.
4. `0003_pgboss_setup.sql`: Initializes `pgboss` schema, pre-creates `tenant-verification` and `system-heartbeat` queues, and grants runtime DML privileges to `plantivo_worker` and `plantivo_api`.
5. `0004_phase2_authentication_identity.sql`: Adds Phase 2 authentication tables (`identity.user_credentials`, `identity.employee_identifiers`, `identity.sessions`, `identity.authentication_challenges`, `identity.login_attempts`, `identity.login_restrictions`, `identity.password_reset_tokens`, `identity.account_invitations`, `identity.mfa_factors`, `identity.mfa_recovery_codes`, `identity.security_events`, `identity.authentication_policies`, `jobs.email_deliveries`) and expands lifecycle statuses (`invited`, `disabled`) while preserving migrations `0000`–`0003` untouched.
6. `0005_phase2_auth_rls_functions_grants.sql`: Installs Phase 2 RLS policies and narrow `SECURITY DEFINER` realm-validated bootstrap lookup helpers (`_assert_realm_caller`), plus `jobs.cleanup_expired_auth_artifacts()` and least-privilege grants.
7. `0006_pgboss_auth_email_queue.sql`: Registers the `send-auth-email` queue inside `pgboss` and refreshes worker/API `pgboss` grants.
8. `0007_phase2_email_deliveries_grants.sql`: Grants `SELECT, INSERT` and attaches `p_email_deliveries_api_select` RLS policy on `jobs.email_deliveries` for `plantivo_api`.
9. `0008_phase2_plpgsql_column_qualification.sql`: Applies `#variable_conflict use_column` and explicit table-alias qualification across the 5 PL/pgSQL `RETURNS TABLE` helper functions (`platform_consume_reset_token`, `platform_accept_invitation`, `tenant_consume_reset_token`, `tenant_accept_invitation`, `record_login_failure`).
10. `0009_phase3_platform_console_schema.sql`: Adds Phase 3 columns on `platform.tenants` (`country`, `primary_contact_email`, `primary_contact_phone`, `suspended_by`, `suspension_reference`, `archived_by`, `archive_reason`, `version`), 9 Phase 3 `platform.*` tables (`tenant_status_history`, `platform_notifications`, `platform_notification_recipients`, `platform_settings`, `platform_setting_history`, `provisioning_operations`, `module_dependencies`, `usage_snapshots`, `platform_exports`), and initializes the `pgboss` `platform-notifications` queue.
11. `0010_phase3_platform_procedures_rls_grants.sql`: Enables Force-RLS + policies on Phase 3 tables and installs `SECURITY DEFINER` Console boundary procedures guarded by `platform._assert_console_caller()`, plus grants for `plantivo_platform_api`.
12. `0011_phase3_worker_notification_sweep.sql`: Installs `platform.generate_platform_notifications_sweep()` for `plantivo_worker` automated trial/subscription/quota alert generation.
13. `0012_phase3_console_invite_email_rls.sql`: Scopes `jobs.email_deliveries` insert/select policies for `plantivo_platform_api` strictly to `TENANT_INVITATION` tenant-admin invites.
14. `0013_phase3_platform_security_summary.sql`: Installs `platform.get_platform_security_summary()` `SECURITY DEFINER` procedure to report Console security metrics without broad reads on `identity.login_restrictions`.
15. `0014_phase4_workspace_schema.sql`: Adds `identity.sessions.active_plant_id` (with composite FK `fk_identity_sessions_tenant_company_plant` & check constraint) plus the `workspace` schema and all 10 Phase 4 tables (`user_preferences`, `dashboard_layouts`, `favorites`, `recent_pages`, `tasks`, `task_history`, `calendar_events`, `reminders`, `personal_notes`, `notifications`) with deduplication constraints and query indexes.
16. `0015_phase4_workspace_rls_worker_grants.sql`: Enables `FORCE ROW LEVEL SECURITY` + strict user-level ownership policies on `workspace.*`, grants least-privilege access to `plantivo_api` and `plantivo_owner` (keeping `plantivo_platform_api` blocked), creates the `pgboss` `workspace-reminders` queue, and installs `workspace.process_due_workspace_reminders_sweep()` & `workspace.cleanup_old_workspace_artifacts()`.

## Existing Company-Based Data Migration (`scripts/migration/vats-to-plantivo.mjs`)

Any existing company-centric PostgreSQL database (such as `vats_erp`) is NEVER modified in place automatically, NEVER merged into a single default tenant, and NEVER assumed to belong to VATS Group.

## Diagram 12 — Existing Project Migration Strategy (Phase 1 Baseline)

```mermaid
flowchart TD
    Inspect["1. Inspect Source Tables & Counts"] --> DryRun["2. Run Mapping Dry-Run (--dry-run)"]
    DryRun --> Ambiguous{"Explicit Mapping Valid for All Companies?"}
    Ambiguous -->|No| Halt["Stop & Report Ambiguity (Zero DB Mutations)"]
    Ambiguous -->|Yes| Expand["3. Expand: Add Nullable tenant_id & platform.tenants"]
    Expand --> Backfill["4. Backfill: Map Verified Companies to Respective Tenants"]
    Backfill --> Validate["5. Validate: Counts, FKs, Memberships, Zero Orphans"]
    Validate --> Enforce["6. Enforce: SET NOT NULL, Composite FKs & RLS Policies"]
```
