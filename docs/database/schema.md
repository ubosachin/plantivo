# Database Schema & Data Ownership Classification

## Schemas

- **Active Phase 1 Schemas:** `platform`, `core`, `identity`, `audit`, `jobs` (plus `drizzle` and `pgboss`).
- **Reserved Future Schemas:** `billing`, `sales`, `engineering`, `procurement`, `inventory`, `manufacturing`, `quality`, `logistics`, `finance`, `hrms`, `documents`, `analytics`.

## Table Ownership Classification

| Category                          | Tables                                                                                                                                                                                                                                                                                                                                                                                                                            | Isolation & Access Policy                                                                                                                                                                          |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **1. Global Platform Data**       | `platform.modules`, `platform.plans`, `platform.plan_versions`, `platform.plan_modules`, `platform.platform_memberships`, `platform.feature_flags` (when `tenant_id IS NULL`), `audit.platform_audit_logs`                                                                                                                                                                                                                        | Read-only reference for API (`modules`/`plans`); managed by `plantivo_platform_api`. `platform_memberships` and `platform_audit_logs` are inaccessible for read to customer API role.              |
| **2. Tenant-Scoped Data**         | `platform.tenants`, `platform.tenant_domains`, `platform.tenant_branding`, `platform.subscriptions`, `platform.tenant_entitlements`, `platform.usage_limits` (when `tenant_id IS NOT NULL`), `platform.usage_records`, `platform.feature_flags` (when `tenant_id IS NOT NULL`), `core.companies`, `core.system_settings`, `identity.tenant_memberships`, `identity.roles`, `identity.role_permissions`, `audit.tenant_audit_logs` | `FORCE ROW LEVEL SECURITY`: restricted to `core.current_tenant_id()`. `audit.tenant_audit_logs` is append-only (`SELECT, INSERT` only).                                                            |
| **3. Company-Scoped Data**        | `core.branches`, `core.departments`, `identity.company_memberships`                                                                                                                                                                                                                                                                                                                                                               | `FORCE ROW LEVEL SECURITY`: restricted to `core.current_tenant_id()` AND (`core.is_tenant_wide_scope()` OR `company_id = core.current_company_id()`). Composite FKs enforce same-tenant ownership. |
| **4. Plant-Scoped Data**          | `core.plants`, `core.warehouses`, `identity.user_role_assignments`                                                                                                                                                                                                                                                                                                                                                                | `FORCE ROW LEVEL SECURITY`: restricted by tenant, company, and optional `core.current_plant_id()`. Composite FKs prevent cross-company plant or warehouse linkage.                                 |
| **5. Global Identity Data**       | `identity.users`, `identity.permissions`                                                                                                                                                                                                                                                                                                                                                                                          | Global human identity and global permission catalog. Users join tenants/companies via explicit active memberships.                                                                                 |
| **6. Operational Infrastructure** | `jobs.worker_heartbeats`, `jobs.verification_executions`, `pgboss.*`, `drizzle.__drizzle_migrations`                                                                                                                                                                                                                                                                                                                              | `jobs.verification_executions` enforces RLS isolation per `tenant_id` (or null-context system jobs).                                                                                               |

## Diagram 3 — Core Database Entity Relationships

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
