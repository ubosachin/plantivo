# Plantivo Console Overview

Plantivo Console (`apps/admin`, `http://admin.localhost:3001`) is the internal multi-tenant SaaS operations panel operated exclusively by authorized Plantivo personnel (`PLATFORM_OWNER`, `PLATFORM_ADMIN`, `PLATFORM_SUPPORT`, `PLATFORM_BILLING`, `PLATFORM_AUDITOR`).

## Architecture & Visual Design

- **Application Shell (`apps/admin/src/components/layout/console-shell.tsx`):** Collapsible forest-green sidebar (`248px` expanded / `72px` collapsed with tooltips), sticky header, non-routable segment-safe breadcrumbs, `Cmd/Ctrl+K` Command Palette (`CommandPalette`), Notification Centre (`NotificationDropdown`), Light/Dark theme switcher (`#0C302C` / `#14B88A` and `#0B1518` / `#20C69A`), mobile drawer (`390px`–`1920px`), and global `ReauthProvider` (`ReauthModal`).
- **25 Functional Console Routes:** `/dashboard`, `/analytics`, `/organizations`, `/organizations/new`, `/organizations/[tenantId]`, `/organizations/[tenantId]/edit`, `/client-administrators`, `/domains`, `/branding`, `/subscriptions`, `/modules`, `/modules/[moduleId]`, `/entitlements`, `/usage`, `/team`, `/team/invitations`, `/team/[membershipId]`, `/notifications`, `/reports`, `/security`, `/audit-logs`, `/system/health`, `/system/jobs`, `/settings/platform`, `/profile` (plus Phase 2 `/settings/security`, `/settings/sessions`, `/settings/login-history`).

## Diagram 1 — Platform Console Architecture

```mermaid
flowchart LR
    AdminUser["Internal Console Operator"] --> AdminApp["apps/admin (Next.js App Router)"]
    AdminApp -->|"/api/v1/platform/*"| Proxy["Same-Origin Reverse Proxy (Next / Nginx)"]
    Proxy --> ApiApp["apps/api (Express 5 + Console Middleware)"]
    ApiApp --> PlatformPool["plantivo_platform_api Least-Privilege Pool"]
    PlatformPool --> ConsoleProcs["SECURITY DEFINER Boundary Procedures & Platform Tables"]
    WorkerApp["apps/worker (pg-boss v12)"] -->|"platform-notifications + send-auth-email"| ConsoleProcs
```

## Diagram 14 — Platform and Tenant Data Boundaries

```mermaid
flowchart LR
    PlatformRole["plantivo_platform_api (PLATFORM Realm)"] --> AllowedData["Allowed: platform.*, audit.platform_audit_logs, Aggregate Procs, Scoped TENANT_INVITATION Outbox"]
    PlatformRole -.->|"Blocked by Role & Force-RLS"| BlockedData["Blocked: core.* Raw Business Tables, Customer Ledgers, Passwords, TOTP Secrets"]
    AdminUI["apps/admin Console UI"] -.->|"Strictly Prohibited"| NoImpersonation["Zero Login-as-Customer / Impersonation"]
```
