# Legal Company Context & Safe Switching

In Plantivo, a **Tenant** (`platform.tenants`) represents a subscribing customer organization, while a **Company** (`core.companies`) represents an independent legal entity within that tenant. One user may hold memberships across multiple companies with distinct roles and employee codes.

## Context Switch Lifecycle

1. User triggers the **Company Switcher** in the header (`POST /api/v1/tenant/auth/select-company`) or via `/select-company`.
2. Backend verifies active tenant membership, active company membership, and clears incompatible cross-company `active_plant_id` before rotating the `identity.sessions` row (`session_token_hash` & CSRF secret) inside PostgreSQL.
3. Frontend updates auth state, clears `window.sessionStorage` search history and TanStack Query `["workspace"]` / `["tenant-auth"]` caches so zero records from the previous company can flicker or persist in memory.
4. Forms tracking unsaved edits trigger `UnsavedChangesDialog` before initiating the company switch.

## Diagram 7 — Company Switching Flow

```mermaid
sequenceDiagram
    participant U as User (Web Shell)
    participant Q as TanStack Query Cache
    participant API as Express Auth & Workspace API
    participant DB as PostgreSQL (identity.sessions)

    U->>API: POST /tenant/auth/select-company (targetCompanyId)
    API->>DB: Verify active company membership & clear incompatible active_plant_id
    API->>DB: Auto-select sole plant if restricted, else plantId = null
    API->>DB: Rotate session token & update identity.sessions.active_company_id
    DB-->>API: Rotated Session Cookie + CSRF Token
    API-->>U: Eligible company context active
    U->>Q: Purge previous company sessionStorage & removeQueries(["workspace"])
    U->>API: Refetch /tenant/auth/me, /tenant/navigation, /tenant/dashboard/summary
```
