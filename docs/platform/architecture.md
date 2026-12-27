# Plantivo Console Architecture (Phase 3)

Plantivo Console (`apps/admin`) is the internal SaaS operational control plane for the organization operating Plantivo. It runs strictly within the `PLATFORM` authentication realm (`plantivo_platform_api`, host-only Console cookies, mandatory TOTP MFA, CSRF validation, and recent password reauthentication for privileged mutations), isolated from customer business data inside `apps/web` (`TENANT` realm).

## Architectural Boundaries

- **Realm & Role Isolation:** All Console endpoints under `/api/v1/platform/*` authenticate against `PLATFORM` sessions via `plantivo_platform_api`. Customer (`TENANT`) sessions receive HTTP 401/403 and cannot reach platform operations.
- **Zero Broad Customer Data Access:** `plantivo_platform_api` holds zero broad `SELECT` privileges on `core.*` or tenant business credentials. Cross-tenant operational metadata and aggregate metrics are exposed solely through `SECURITY DEFINER` PostgreSQL boundary procedures guarded by `platform._assert_console_caller()` checking `session_user IN ('plantivo_platform_api', 'plantivo_owner')`.
- **Zero Customer Impersonation:** Platform personnel can view sanitized operational metadata, suspend/reactivate workspaces, manage subscriptions/entitlements/quotas, and invite/resend/revoke client administrators—without signing in as a customer user.
- **Enterprise Application Shell (`apps/admin`):** Collapsible navigation sidebar (`248px` expanded / `72px` collapsed), sticky topbar with non-routable segment-safe breadcrumbs, `Cmd/Ctrl+K` Global Search Command Palette, live Notification Centre, Light/Dark themes (`#0C302C`/`#14B88A` and `#0B1518`/`#20C69A`), mobile drawer (`390px`–`768px`), and global `ReauthProvider` modal handling `REAUTHENTICATION_REQUIRED`.

## Diagram 1 — Plantivo Console End-to-End Architecture

```mermaid
flowchart LR
    Operator["Platform Operator Browser (admin.localhost:3001)"] --> Shell["apps/admin Next.js App Router Shell"]
    Shell --> AuthRoutes["(auth): /login, /activate-account, /auth/mfa/*"]
    Shell --> ConsoleRoutes["(protected): 25 Console Modules & Settings"]
    ConsoleRoutes -->|"/api/v1/platform/*"| Proxy["Same-Origin Next.js / Nginx Proxy"]
    Proxy --> Api["apps/api Express 5 REST Plane"]
    Api --> AuthMw["requireConsolePermission + Reauth Check"]
    AuthMw --> PlatformPool["plantivo_platform_api Pool"]
    PlatformPool --> DbProcs["SECURITY DEFINER Boundary Procs & RLS Tables"]
    PlatformPool --> Outbox["jobs.email_deliveries (TENANT_INVITATION / PLATFORM_INVITATION)"]
    Worker["apps/worker (pg-boss v12)"] -->|"platform-notifications + send-auth-email"| DbProcs
```

## Diagram 2 — Console Route & Permission Guard Flow

```mermaid
flowchart TD
    Req["HTTP Request to /api/v1/platform/*"] --> RealmCheck{"Valid PLATFORM Session + Active Membership?"}
    RealmCheck -->|No| R401["401/403 Authentication Failed"]
    RealmCheck -->|Yes| MfaCheck{"MFA Verified on Current Session?"}
    MfaCheck -->|No| R403Mfa["403 PLATFORM_MFA_REQUIRED"]
    MfaCheck -->|Yes| PermCheck{"Role Holds Required Permission Code?"}
    PermCheck -->|No| R403Perm["403 FORBIDDEN (Deny-by-Default)"]
    PermCheck -->|Yes| ReauthRoute{"Sensitive Operation (requireReauth)?"}
    ReauthRoute -->|No| Exec["Execute DB Query / SECURITY DEFINER Proc"]
    ReauthRoute -->|Yes| ReauthWindow{"hasRecentPlatformReauthentication?"}
    ReauthWindow -->|Expired| R403Reauth["403 REAUTHENTICATION_REQUIRED -> ReauthModal"]
    ReauthWindow -->|Fresh| Csrf["Validate CSRF Token -> Execute Transaction & Audit Log"]
```

## Diagram 3 — Navigation Taxonomy (`CONSOLE_NAV_SECTIONS`)

```mermaid
flowchart LR
    Root["PLANTIVO CONSOLE"] --> Ov["Overview: Dashboard, Analytics"]
    Root --> Cm["Customer Management: Organizations, Client Admins, Domains, Branding"]
    Root --> Co["Commercial: Subscriptions, Modules, Entitlements, Usage & Limits"]
    Root --> Op["Platform Operations: Platform Team, Notifications, Reports"]
    Root --> Sc["Security: Security Centre, Active Sessions, Audit Logs"]
    Root --> Sy["System: System Health, Background Jobs, Platform Settings"]
    Root --> Ac["Account: My Profile, Account Security, Sign Out"]
```
