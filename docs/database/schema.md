# Database Schema & Data Ownership Classification

## Schemas

- **Active Schemas:** `platform`, `core`, `identity`, `audit`, `jobs` (plus `drizzle` and `pgboss`).
- **Reserved Future Schemas:** `billing`, `sales`, `engineering`, `procurement`, `inventory`, `manufacturing`, `quality`, `logistics`, `finance`, `hrms`, `documents`, `analytics`.

## Table Ownership Classification

| Category                                   | Tables                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Isolation & Access Policy                                                                                                                                                                                                                              |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **1. Global Platform Data**                | `platform.modules`, `platform.plans`, `platform.plan_versions`, `platform.plan_modules`, `platform.platform_memberships`, `platform.feature_flags` (`tenant_id IS NULL`), `audit.platform_audit_logs`, `identity.authentication_policies` (`policy_scope = 'PLATFORM'`)                                                                                                                                                                                                               | Managed by `plantivo_platform_api`. `platform_memberships` and `platform_audit_logs` are inaccessible to customer `plantivo_api`.                                                                                                                      |
| **2. Tenant-Scoped Data**                  | `platform.tenants`, `platform.tenant_domains`, `platform.tenant_branding`, `platform.subscriptions`, `platform.tenant_entitlements`, `platform.usage_limits` (`tenant_id IS NOT NULL`), `platform.usage_records`, `platform.feature_flags` (`tenant_id IS NOT NULL`), `core.companies`, `core.system_settings`, `identity.tenant_memberships`, `identity.roles`, `identity.role_permissions`, `identity.authentication_policies` (`tenant_id IS NOT NULL`), `audit.tenant_audit_logs` | `FORCE ROW LEVEL SECURITY`: restricted to `core.current_tenant_id()`. `audit.tenant_audit_logs` is append-only (`SELECT, INSERT` only).                                                                                                                |
| **3. Company-Scoped Data**                 | `core.branches`, `core.departments`, `identity.company_memberships`, `identity.employee_identifiers`                                                                                                                                                                                                                                                                                                                                                                                  | `FORCE ROW LEVEL SECURITY`: restricted to `core.current_tenant_id()` AND (`core.is_tenant_wide_scope()` OR `company_id = core.current_company_id()`). Composite FKs prevent cross-tenant/cross-company employee ID collisions.                         |
| **4. Plant-Scoped Data**                   | `core.plants`, `core.warehouses`, `identity.user_role_assignments`                                                                                                                                                                                                                                                                                                                                                                                                                    | `FORCE ROW LEVEL SECURITY`: restricted by tenant, company, and optional `core.current_plant_id()`. Composite FKs prevent cross-company linkage.                                                                                                        |
| **5. Global & Realm-Scoped Identity Data** | `identity.users`, `identity.permissions`, `identity.user_credentials`, `identity.sessions`, `identity.authentication_challenges`, `identity.login_attempts`, `identity.login_restrictions`, `identity.password_reset_tokens`, `identity.account_invitations`, `identity.mfa_factors`, `identity.mfa_recovery_codes`, `identity.security_events`                                                                                                                                       | Partitioned by `authentication_realm` (`PLATFORM` vs `TENANT`). Pre-auth access permitted strictly via narrow `SECURITY DEFINER` realm-validated lookups; post-auth queries run inside `withTenantTransaction` or `withUserTransaction` (`FORCE RLS`). |
| **6. Operational Infrastructure**          | `jobs.worker_heartbeats`, `jobs.verification_executions`, `jobs.email_deliveries`, `pgboss.*`, `drizzle.__drizzle_migrations`                                                                                                                                                                                                                                                                                                                                                         | `jobs.verification_executions` and `jobs.email_deliveries` enforce RLS per `tenant_id` (`p_email_deliveries_api_select`). Worker encrypts/clears email payloads on delivery.                                                                           |

See also [Phase 2 Authentication Schema & Bootstrap RLS](./auth-schema-and-rls.md) for the complete Phase 2 ER diagram.

## Core Database Entity Relationships (Phase 1 Baseline)

```mermaid
erDiagram
    TENANTS ||--o{ TENANT_DOMAINS : "owns"
    TENANTS ||--|| TENANT_BRANDING : "configures"
    TENANTS ||--o{ SUBSCRIPTIONS : "holds"
    PLANS ||--o{ PLAN_VERSIONS : "versions"
    PLAN_VERSIONS ||--o{ PLAN_MODULES : "includes"
    MODULES ||--o{ PLAN_MODULES : "referenced"
    PLAN_VERSIONS ||--o{ SUBSCRIPTIONS : "governs"
    TENANTS ||--o{ TENANT_ENTITLEMENTS : "overrides"
    TENANTS ||--o{ COMPANIES : "owns"
    COMPANIES ||--o{ BRANCHES : "contains"
    COMPANIES ||--o{ PLANTS : "operates"
    BRANCHES ||--o{ PLANTS : "optional_branch"
    COMPANIES ||--o{ WAREHOUSES : "owns"
    PLANTS ||--o{ WAREHOUSES : "optional_plant"
    COMPANIES ||--o{ DEPARTMENTS : "organizes"
    TENANTS ||--o{ TENANT_MEMBERSHIPS : "grants"
    USERS ||--o{ TENANT_MEMBERSHIPS : "joins"
    TENANT_MEMBERSHIPS ||--o{ COMPANY_MEMBERSHIPS : "scopes"
    COMPANIES ||--o{ COMPANY_MEMBERSHIPS : "authorizes"
    USERS ||--o{ PLATFORM_MEMBERSHIPS : "platform_roles"
```
