# Multi-Company Selection & Session-Rotating Switching

Inside any single Plantivo tenant, a user may hold active company memberships (`identity.company_memberships`) across one or more legal companies.

## Security Rules for Company Context

1. **Pre-Session Company Selection (`/select-company`):** When an authenticating user holds two or more active companies under the resolved tenant, authentication returns `SELECT_COMPANY` with a short-lived `COMPANY_SELECTION` challenge rather than issuing a partial workspace session. If exactly one active company exists, it is selected automatically.
2. **Authenticated Company Switching (`POST /api/v1/tenant/auth/switch-company`):**
   - Validates an active session in `TENANT` realm (`requireTenantSession`) and synchronizer CSRF token (`enforceCsrf`).
   - Verifies that `targetCompanyId` belongs to the exact same `activeTenantId` (`core.companies`), both the company and the user's `identity.company_memberships` row are `active`, and the target tenant matches.
   - **Rotates the PostgreSQL session identifier** (`rotateSessionInTx`) to issue a new opaque token, new CSRF secret/token, and updated `active_company_id`, preventing fixation across company contexts.
   - Records `AUTH_COMPANY_SWITCHED` in `identity.security_events` inside the tenant transaction.
   - Clears client-side React Query caches (`queryClient.clear()`) and broadcasts `"COMPANY_SWITCH"` on `BroadcastChannel` (`plantivo-erp-auth-sync`) so open browser tabs drop stale company views immediately.

## Diagram 5 — Multi-Company Selection & Session-Rotating Switching Sequence

```mermaid
sequenceDiagram
    participant UI as CustomerProtectedShell (apps/web)
    participant API as POST /api/v1/tenant/auth/switch-company
    participant DB as PostgreSQL (RLS Scope: Tenant -> Target Company)

    UI->>API: Header Company Switcher Click (companyId + X-CSRF-Token)
    API->>DB: Verify targetCompanyId owned by session.tenant_id + active membership
    alt Unauthorized or Cross-Tenant Company
        API-->>UI: 403 CROSS_TENANT_ACCESS_DENIED / MEMBERSHIP_INACTIVE
    else Authorized Active Company
        API->>DB: rotateSessionInTx (Revoke old session -> Insert new session with targetCompanyId)
        API->>DB: Record AUTH_COMPANY_SWITCHED security event
        API-->>UI: Set Rotated plantivo_erp_sid + Fresh csrfToken
        UI->>UI: queryClient.clear() + Broadcast COMPANY_SWITCH + refetch /me
    end
```
