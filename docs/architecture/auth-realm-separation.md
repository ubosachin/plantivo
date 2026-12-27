# Authentication Realm Separation (`PLATFORM` vs `TENANT`)

Plantivo enforces hard structural, database, cookie, CSRF, and UI isolation between internal platform operations (`PLATFORM` realm) and customer organizations (`TENANT` realm).

## Realm Architecture Comparison

| Control Dimension           | `PLATFORM` Realm (`apps/admin` — Plantivo Console)                                      | `TENANT` Realm (`apps/web` — Plantivo ERP)                                          |
| --------------------------- | --------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| **Applications & Hosts**    | `admin.localhost:3001` / `admin.plantivo.com`                                           | `app.localhost:3000`, `{tenant}.localhost:3000`, `{verified-custom-domain}`         |
| **REST Namespace**          | `/api/v1/platform/auth/*`                                                               | `/api/v1/tenant/auth/*`                                                             |
| **Session Cookie (Dev)**    | `plantivo_console_sid` (`HttpOnly`, `SameSite=Lax`, `Path=/`, no `Domain`)              | `plantivo_erp_sid` (`HttpOnly`, `SameSite=Lax`, `Path=/`, no `Domain`)              |
| **Session Cookie (Prod)**   | `__Host-plantivo-console` (`Secure`, `HttpOnly`, `SameSite=Lax`, `Path=/`, no `Domain`) | `__Host-plantivo-erp` (`Secure`, `HttpOnly`, `SameSite=Lax`, `Path=/`, no `Domain`) |
| **Pre-Login CSRF Cookie**   | `plantivo_console_precsrf`                                                              | `plantivo_erp_precsrf`                                                              |
| **PostgreSQL Runtime Pool** | `plantivo_platform_api` (`withUserTransaction`)                                         | `plantivo_api` (`withTenantTransaction` / `withUserTransaction`)                    |
| **Credential Storage**      | `identity.user_credentials` (`authentication_realm = 'PLATFORM'`)                       | `identity.user_credentials` (`authentication_realm = 'TENANT'`)                     |
| **MFA Enforcement**         | Mandatory for every operator (Disable endpoint omitted)                                 | Configurable via `identity.authentication_policies` and privileged role codes       |
| **Default Timeouts**        | Idle `15m`, Absolute `8h`, Reauth `5m`                                                  | Idle `30m`, Absolute `12h`, Reauth `10m`                                            |
| **Impersonation**           | **Explicitly prohibited** — zero customer impersonation routes or tokens                | **N/A**                                                                             |

## Diagram 1 — Auth Realm Separation

```mermaid
flowchart TB
    subgraph ConsoleRealm ["PLATFORM Realm (Internal Control Plane)"]
        AdminUI["apps/admin (Plantivo Console :3001)"]
        PlatformAPI["/api/v1/platform/auth/*"]
        PlatformPool["PostgreSQL Role: plantivo_platform_api"]
        PlatformCreds["identity.user_credentials (PLATFORM)"]
        PlatformSessions["identity.sessions (platform_membership_id SET, tenant_id NULL)"]
        PlatformAudit["audit.security_events + audit.platform_audit_logs"]
        AdminUI --> PlatformAPI --> PlatformPool
        PlatformPool --> PlatformCreds
        PlatformPool --> PlatformSessions
        PlatformPool --> PlatformAudit
    end

    subgraph TenantRealm ["TENANT Realm (Customer ERP Plane)"]
        WebUI["apps/web (Customer ERP :3000)"]
        TenantAPI["/api/v1/tenant/auth/*"]
        TenantPool["PostgreSQL Role: plantivo_api"]
        TenantCreds["identity.user_credentials (TENANT)"]
        TenantSessions["identity.sessions (tenant_id NOT NULL, platform_membership_id NULL)"]
        TenantAudit["identity.security_events + audit.tenant_audit_logs"]
        WebUI --> TenantAPI --> TenantPool
        TenantPool --> TenantCreds
        TenantPool --> TenantSessions
        TenantPool --> TenantAudit
    end

    PlatformAPI -.->|"403 ORIGIN_NOT_ALLOWED / 401 SESSION_INVALID"| WebUI
    TenantAPI -.->|"403 ORIGIN_NOT_ALLOWED / 401 SESSION_INVALID"| AdminUI
    PlatformPool -.->|"Blocked by PostgreSQL CHECK & Role Grants"| TenantSessions
```

## Non-Bypassable Guarantees

- Even if a human user (`identity.users`) shares an email across both `platform.platform_memberships` and `identity.tenant_memberships`, passwords, TOTP secrets, recovery codes, reset tokens, invitations, sessions, and CSRF secrets are strictly partitioned by `authentication_realm`.
- Database `CHECK` constraints (`chk_identity_sessions_realm_scope` and `chk_identity_invitations_realm_binding`) prevent a `PLATFORM` row from carrying `tenant_id` or `active_company_id`, and prevent a `TENANT` row from carrying `platform_membership_id`.
- `assertAllowedRealmOrigin()` rejects cross-realm `Origin` / `Referer` browser requests before session or CSRF acceptance.
