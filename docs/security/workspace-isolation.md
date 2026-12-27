# Personal Workspace & Multi-Layer Isolation Security

Phase 4 introduces 10 `workspace.*` tables enforced simultaneously across **4 isolation dimensions**:

1. **Authentication Realm Separation:** Platform Console tokens (`PLATFORM` realm, `plantivo_platform_api`) cannot invoke `/api/v1/tenant/*` routes and hold zero privileges on `workspace.*` PostgreSQL tables.
2. **Tenant Isolation:** Every `workspace.*` row stores `tenant_id` guarded by `FORCE ROW LEVEL SECURITY` (`tenant_id = core.current_tenant_id()`).
3. **Company & Plant Scoping:** Company-scoped workspace items (`tasks`, `task_history`, `calendar_events`, `personal_notes`, `reminders`, `dashboard_layouts`) verify both `company_id = core.current_company_id()` (or `core.is_tenant_wide_scope()`) and optional `plant_id` composite foreign keys into `core.plants(tenant_id, company_id, id)`.
4. **User-Level Ownership (`owner_user_id = core.current_user_id()`):** One employee inside Company A1 (`operator.a1`) can never read, edit, or search another employee's (`tenant.admin.a`) tasks, calendar events, notes, favorites, preferences, notifications, dashboard layout, or private profile avatar — enforced identically in Express service guards AND PostgreSQL RLS policies!

## Private Avatar Object Storage Isolation

Profile photographs store under `tenants/{tenantId}/avatars/{userId}/{uuid}.{ext}` with strict server-side magic-byte inspection (`validateImageMagicBytes`), owner assertion (`expectedUserId`), `nosniff` streaming headers (`GET /api/v1/tenant/profile/photo/image`), and deletion of superseded objects.

## Diagram 13 — User-Level Workspace Data Isolation

```mermaid
flowchart TD
    Req["Customer Request -> Express API"] --> Auth["Verify __Host-plantivo-erp Session & TENANT Realm"]
    Auth --> Tx["withTenantTransaction(tenantId, companyId, userId, plantId)"]
    Tx --> GUC["SET LOCAL app.current_tenant_id / company_id / user_id / plant_id"]
    GUC --> PG{"PostgreSQL FORCE RLS Policy Evaluation"}
    PG -->|"tenant_id == current_tenant_id AND company_id == current_company_id AND owner_user_id == current_user_id"| Allow["Return Strictly Owned Rows"]
    PG -->|"Mismatched Tenant, Company, or User"| Deny["Zero Rows Returned / Mutation Rejected"]
    Console["Platform Console Role (plantivo_platform_api)"] -->|"REVOKE ALL ON SCHEMA workspace"| Blocked["Zero Direct Read/Write Access to Personal Data"]
```
