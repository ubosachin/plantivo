# PLANTIVO — One Platform. Every Operation.

Commercial, production-oriented, multi-tenant **Enterprise Resource Planning (ERP)** SaaS platform built with a Modular Monolith architecture on TypeScript, Next.js App Router, Express.js, PostgreSQL (with Row-Level Security), Drizzle ORM, and `pg-boss`.

> **Current Phase:** Phase 4 — Customer ERP Workspace, Dynamic Dashboard, Navigation & Enterprise Design System (Complete).  
> Read [AGENTS.md](./AGENTS.md) and [PROJECT_STATUS.md](./PROJECT_STATUS.md) before making changes.

## Workspace Architecture

| Application / Package              | Purpose                                                                                                                                              | Port / Target |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| `apps/web` (`@plantivo/web`)       | Customer ERP application (Collapsible shell, Dynamic navigation, Dashboard, Tasks/Kanban, Calendar, Notes, Favorites, Profile, Preferences, Help)    | `3000`        |
| `apps/admin` (`@plantivo/admin`)   | Plantivo Console (Isolated Platform Operator console, mandatory TOTP MFA, organization & licensing governance)                                       | `3001`        |
| `apps/api` (`@plantivo/api`)       | Central Express 5 REST `/api/v1` API (`platform/*`, `tenant/auth/*`, `tenant/{workspace,tasks,calendar,notifications,profile,preferences}`, Swagger) | `4000`        |
| `apps/worker` (`@plantivo/worker`) | Independent `pg-boss` worker processing heartbeats, platform notifications, workspace reminders & encrypted auth emails                              | Worker        |
| `packages/database`                | Drizzle ORM schemas (`platform`, `core`, `identity`, `workspace`, `audit`, `jobs`), migrations (`0000`–`0015`), RLS, seed                            | Shared        |
| `packages/tenancy`                 | Hostname/domain resolver, contrast-safe white-label branding resolver, S3/local storage adapter + magic-byte avatar validation                       | Shared        |
| `packages/entitlements`            | Module licensing engine, subscription access modes (`FULL_ACCESS`, `GRACE_READ_ONLY`, `EXPIRED_RESTRICTED`, `BLOCKED`), atomic usage quotas          | Shared        |
| `packages/authorization`           | Tenant/Company/Plant RBAC+ABAC & 5-role / 34-permission Console RBAC evaluator                                                                       | Shared        |
| `packages/contracts`               | Shared API envelopes, auth step flows, Console & Customer Workspace contracts, typed navigation & widget registries                                  | Shared        |
| `packages/validation`              | Runtime Zod schemas (passphrases, identifiers, branding, storage, workspace layout/task/calendar/note/profile/preference schemas)                    | Shared        |
| `packages/config`                  | Client/server-separated environment validation (`@plantivo/config/server`, `/client`)                                                                | Shared        |
| `packages/logger`                  | Pino structured logger with automatic secret/token/cookie redaction                                                                                  | Shared        |
| `packages/api-client`              | Typed frontend API client for Console, Auth & Customer Workspace with automatic CSRF token & rotation refresh                                        | Shared        |
| `packages/ui`                      | Shared Tailwind v4 design tokens (Light/Dark + Compact density), accessible primitives, `DataTable` & enterprise form suite                          | Shared        |

## Prerequisites

- **Node.js:** `22.22.0` LTS (`.nvmrc`)
- **pnpm:** `12.29.0`
- **PostgreSQL:** `15.x` (`psql`, `pg_dump`, `pg_restore` 15+)
- **Docker / Docker Compose** (runs full stack + `Mailpit` SMTP inbox)

## Quick Start (Mode A — Host Development)

```bash
pnpm install
pnpm setup:local
pnpm db:migrate
pnpm auth:seed:dev
pnpm tenant:verify
pnpm dev
```

Local URLs:

- Central Customer ERP: `http://app.localhost:3000/login`
- Tenant A Login (White-Label): `http://demo-manufacturing.localhost:3000/login`
- Tenant B Login (White-Label): `http://demo-industries.localhost:3000/login`
- Plantivo Console: `http://admin.localhost:3001/login`
- Express API Health: `http://localhost:4000/api/v1/health/ready`
- Swagger API Docs (non-prod): `http://localhost:4000/api/v1/docs`
- Mailpit UI (Docker Compose): `http://127.0.0.1:8025`

## Key Scripts

- `pnpm verify` — format check, ESLint, TypeScript strict check, unit & integration tests, production build
- `pnpm test` / `pnpm test:unit` / `pnpm test:integration` / `pnpm test:e2e`
- `pnpm auth:bootstrap-platform-owner` / `pnpm auth:provision-tenant-admin` / `pnpm auth:seed:dev`
- `pnpm db:migrate` / `pnpm db:status` / `pnpm db:seed` / `pnpm db:backup` / `pnpm db:restore:test`
- `pnpm docker:up` / `pnpm docker:down` / `pnpm docker:logs`

## Documentation Index

- **Architecture:** [Overview](./docs/architecture/overview.md) · [Auth Realm Separation](./docs/architecture/auth-realm-separation.md) · [Plantivo Console (`apps/admin`)](./docs/architecture/apps-admin-console.md) · [Customer ERP (`apps/web`) Auth Flows](./docs/architecture/apps-web-auth-flows.md) · [Module Boundaries](./docs/architecture/module-boundaries.md) · [Decision Records](./docs/architecture/decision-records.md)
- **Database:** [Schema & Ownership](./docs/database/schema.md) · [Phase 2 Auth Schema & RLS](./docs/database/auth-schema-and-rls.md) · [Database Roles](./docs/database/database-roles.md) · [Migrations](./docs/database/migrations.md)
- **Multi-Tenancy:** [Tenant Model](./docs/multi-tenancy/tenant-model.md) · [Tenant & Company Isolation](./docs/multi-tenancy/tenant-isolation.md) · [Multi-Tenant Login Flow](./docs/multi-tenancy/multi-tenant-login-flow.md) · [Company Selection & Switching](./docs/multi-tenancy/company-selection-and-switching.md) · [Domain Resolution](./docs/multi-tenancy/domain-resolution.md) · [Subscriptions](./docs/multi-tenancy/subscriptions.md) · [Entitlements](./docs/multi-tenancy/entitlements.md) · [Usage Limits](./docs/multi-tenancy/usage-limits.md) · [White-Labelling](./docs/multi-tenancy/white-labelling.md)
- **Security:** [Authentication & Activation](./docs/security/authentication.md) · [MFA & Recovery Codes](./docs/security/mfa-and-recovery.md) · [Session Management](./docs/security/session-management.md) · [CSRF & Cookie Security](./docs/security/csrf-and-cookie-security.md) · [Password & Rate-Limit Policy](./docs/security/password-and-rate-limit-policy.md) · [Security Foundation](./docs/security/security-foundation.md) · [Authorization](./docs/security/authorization.md) · [Audit Logging](./docs/security/audit-logging.md) · [Workspace Isolation](./docs/security/workspace-isolation.md)
- **Customer Workspace & Design System:** [Application Shell](./docs/workspace/application-shell.md) · [Navigation Registry](./docs/workspace/navigation-registry.md) · [Dashboard Widgets](./docs/workspace/dashboard-widgets.md) · [Company Context](./docs/workspace/company-context.md) · [Plant Context](./docs/workspace/plant-context.md) · [User Preferences](./docs/workspace/user-preferences.md) · [Tasks](./docs/workspace/tasks.md) · [Calendar](./docs/workspace/calendar.md) · [Notifications](./docs/workspace/notifications.md) · [Global Search](./docs/workspace/search.md) · [Components](./docs/design-system/components.md) · [Tables](./docs/design-system/tables.md) · [Forms](./docs/design-system/forms.md)
- **Development & Operations:** [Local Setup](./docs/development/local-setup.md) · [Bootstrap & Dev Fixtures](./docs/development/bootstrap-and-dev-fixtures.md) · [Testing Guide](./docs/development/testing.md) · [Docker & Nginx](./docs/deployment/docker.md) · [Email & SMTP Dispatch](./docs/deployment/email-and-smtp.md)
- **Phases:** [Phase 1 Report](./docs/phases/phase-01.md) · [Phase 2 Report](./docs/phases/phase-02.md) · [Phase 3 Report](./docs/phases/phase-03.md) · [Phase 4 Tracker](./docs/phases/phase-04.md) · [Platform Console Docs](./docs/platform/console-overview.md)
