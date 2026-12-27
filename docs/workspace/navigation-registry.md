# Dynamic Navigation & Future ERP Module Registry

Plantivo drives sidebar navigation, quick-create actions, command-palette navigation search, and the Module Launcher from a single typed registry (`WORKSPACE_NAVIGATION_REGISTRY` and `WORKSPACE_QUICK_ACTIONS_REGISTRY` in [@plantivo/contracts](../../packages/contracts/src/workspace.ts)).

## Core Rules

1. **Zero Hardcoded Employee Logic:** Navigation items declare `moduleCode`, `requiredPermissions`, `requiredFeatureFlags`, and `implementationStatus` (`"AVAILABLE"`, `"PLANNED"`, or `"DISABLED"`).
2. **Backend Enforcement First:** `GET /api/v1/tenant/navigation` filters the registry in PostgreSQL transaction context (`apps/api/src/modules/tenant/navigation/navigation.service.ts`) so unavailable, unlicensed, or unauthorized destinations are never returned to the client bundle as active links.
3. **Honest Future Registration:** All 18 industrial ERP sections (`HOME`, `ADMINISTRATION`, `MASTERS`, `CRM_SALES`, `PROJECTS`, `ENGINEERING`, `PURCHASE`, `INVENTORY`, `PRODUCTION`, `QUALITY`, `SCRAP_MAINTENANCE`, `DISPATCH`, `SITE_ERECTION`, `FINANCE`, `HRMS`, `DOCUMENTS`, `REPORTS`, `SETTINGS`) are cataloged cleanly with `PLANNED` status where modules belong to Phase 5+, preventing premature fake links.

## Diagram 3 — Dynamic Navigation Generation

```mermaid
flowchart TD
    Reg["WORKSPACE_NAVIGATION_REGISTRY (18 ERP Sections)"] --> Impl{"implementationStatus === AVAILABLE?"}
    Impl -->|No| Hide["Exclude from Active Sidebar (Visible Only as Informational Card in /workspace/modules)"]
    Impl -->|Yes| Lic{"Module Licensed for Tenant (platform.tenant_entitlements + plan)?"}
    Lic -->|No| Omit["Omit Item & Favorite Shortcut"]
    Lic -->|Yes| Perm{"User Holds Required Permissions?"}
    Perm -->|No| Omit
    Perm -->|Yes| Badges["Attach Live Counts (OPEN_TASKS, UNREAD_NOTIFICATIONS, UPCOMING_EVENTS)"]
    Badges --> Out["Return Filtered Sidebar Sections & Favorites"]
```

## Diagram 4 — Permission Evaluation Flow

```mermaid
flowchart LR
    Ctx["Session Context (tenantId, companyId, plantId, userId)"] --> Guard["attachTenantWorkspaceGuard()"]
    Guard --> Mode{"Tenant Access Mode Allows Action?"}
    Mode -->|No| Err403["403 SUBSCRIPTION_EXPIRED / ACCOUNT_RESTRICTED"]
    Mode -->|Yes| Eff["hasEffectivePermission() Across TENANT -> COMPANY -> PLANT Scopes"]
    Eff -->|"Denied"| Deny["403 FORBIDDEN (Zero Leakage)"]
    Eff -->|"Allowed"| Scope{"Consolidated Plant Action or Record Write?"}
    Scope -->|"Plant Restricted"| SinglePlant["Enforce session.activePlant.plantId Scope"]
    Scope -->|"Permitted"| DB["Execute withTenantTransaction + PostgreSQL FORCE RLS"]
```

## Diagram 14 — Future ERP Module Registration Architecture (Phase 5+)

```mermaid
flowchart LR
    MReg["1. Register Module in platform.modules & Seed Entitlement"] --> Nav["2. Add Navigation & Quick Action Entries (AVAILABLE)"]
    Nav --> API["3. Mount Express Router Behind attachTenantWorkspaceGuard + ModuleEntitlement"]
    API --> RLS["4. Enable FORCE RLS Policies on New Domain Schema Tables"]
    RLS --> UI["5. Ship App Router Feature Route Using @plantivo/ui DataTable & Forms"]
    UI --> Auto["Sidebar, Command Palette, Search & Launcher Activate Automatically Without Shell Edits"]
```
