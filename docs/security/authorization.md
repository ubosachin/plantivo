# Authorization Model (RBAC + ABAC Scope)

Plantivo evaluates access across explicit active memberships (`identity.tenant_memberships`, `identity.company_memberships`), role permissions, and resource scopes (`TENANT`, `COMPANY`, `PLANT`, plus reserved future scopes `BRANCH`, `WAREHOUSE`, `DEPARTMENT`, `PROJECT`).

## Diagram 6 — Request Authorization Lifecycle

```mermaid
sequenceDiagram
    participant Client
    participant API as Express API
    participant Auth as "@plantivo/authorization"
    participant Ent as "@plantivo/entitlements"
    participant DB as PostgreSQL (RLS)

    Client->>API: HTTP Request
    API->>API: Validate RequestId, Hostname, CORS, Body
    API->>API: Authenticate Principal (Phase 1 Fail-Closed 401)
    API->>Ent: requireModule(tenantId, moduleCode)
    Ent->>DB: withTenantTransaction (SET LOCAL app.current_tenant_id)
    Ent-->>API: Entitlement Decision
    API->>Auth: evaluateTenantAuthorization(principal, permission, scope)
    Auth-->>API: Authorization Decision (Tenant/Company/Plant)
    API->>DB: Execute RLS-Scoped Query on Checked-Out Client
    DB-->>Client: Typed ApiResponse Envelope
```
