# Customer ERP Application Architecture & Shell

The Customer ERP application (`apps/web`, `@plantivo/web`) provides a persistent multi-tenant operational workspace separated cleanly from the internal Plantivo Console (`apps/admin`).

## Application Shell Layout

- **Collapsible Desktop Sidebar (`250px` expanded / `68px` collapsed):** Section-grouped navigation generated from `/api/v1/tenant/navigation`, Favorites shortcuts, active route highlight, collapsed icon tooltips, and persisted sidebar state in `workspace.user_preferences`.
- **Sticky Application Header (`64px`):** Organization logo/branding, Company Switcher dialog with instant search and TanStack Query cache invalidation, Authorized Plant Selector, Global Search trigger (`Cmd/Ctrl+K`), Quick Create (`+`) menu, Notification Bell with unread indicator, quick Light/Dark theme switch, and Profile dropdown.
- **Breadcrumb Bar & Workspace Content Area:** Responsive route-mapped breadcrumbs, `PageHeader`, unsaved-changes guard (`UnsavedChangesDialog`), and mobile drawer (`< lg`) supporting viewports from `360px` to `1920px`.
- **Browser History & Cache Hardening:** Protected routes return `Cache-Control: private, no-store, no-cache, must-revalidate` in [next.config.ts](../../apps/web/next.config.ts).

## Diagram 1 — Customer Application Architecture

```mermaid
flowchart LR
    Browser["Browser Client (360px - 1920px)"] -->|"HTTPS / Cookie __Host-plantivo-erp"| Shell["CustomerWorkspaceShell (apps/web)"]
    Shell -->|"Same-Origin /api/v1 Rewrite"| API["Express 5 REST API (apps/api)"]
    API -->|"withTenantTransaction + RLS"| PG[("PostgreSQL 15+ (workspace.*, core.*, platform.*, identity.*)")]
    API -->|"Enqueues & Queries"| Boss["pg-boss Queues (workspace-reminders, send-auth-email)"]
    Worker["Background Worker (apps/worker)"] -->|"SECURITY DEFINER Sweep"| PG
    Worker -->|"Private Avatar & Assets"| Store["Tenant Storage Adapter (Local / S3)"]
    API -->|"Validated Avatar Stream"| Store
```

## Diagram 2 — Authentication and Workspace Initialization

```mermaid
sequenceDiagram
    participant U as Employee Browser
    participant W as Next.js App (apps/web)
    participant A as Express API (apps/api)
    participant DB as PostgreSQL (RLS)

    U->>W: GET /dashboard
    W->>A: GET /api/v1/tenant/auth/me
    A->>DB: Validate opaque __Host-plantivo-erp session + active tenant/company/plant
    DB-->>A: Session + Principal + Branding + Plant Context + AccessMode
    A-->>W: TenantMeResponse
    W->>W: Resolve contrast-safe CSS vars & mount CustomerWorkspaceShell
    W->>A: Parallel GET /tenant/navigation, /tenant/preferences, /tenant/notifications/unread-count
    A->>DB: Execute inside withTenantTransaction + FORCE RLS
    DB-->>A: Authorized navigation, saved preferences & counts
    A-->>W: Hydrate sidebar, theme, density, badges & workspace route
```

## Diagram 5 — Subscription Enforcement Across the Workspace

```mermaid
flowchart TD
    Req["Incoming Request (/api/v1/tenant/*)"] --> Sess["Validate Active Session & Realm"]
    Sess --> Mode{"Tenant Subscription AccessMode"}
    Mode -->|"BLOCKED (SUSPENDED/CANCELLED/TRIAL_EXPIRED)"| Block["Redirect /subscription-expired; Reject Workspace Mutations"]
    Mode -->|"EXPIRED_RESTRICTED"| Restrict["Allow Account Security, Billing Admin Notice & Read-Only Support Routes Only"]
    Mode -->|"GRACE_READ_ONLY"| Grace["Allow Read Queries; Block Workspace Write Mutations with Warning Banner"]
    Mode -->|"FULL_ACCESS (ACTIVE / TRIAL)"| ModCheck["Evaluate Module Entitlement & RBAC Permission"]
    ModCheck --> Allow["Execute Scoped Operation"]
```
