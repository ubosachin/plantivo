# PLANTIVO — One Platform. Every Operation.

Commercial, production-oriented, multi-tenant **Enterprise Resource Planning (ERP)** SaaS platform built with a Modular Monolith architecture on TypeScript, Next.js App Router, Express.js, PostgreSQL (with Row-Level Security), Drizzle ORM, and `pg-boss`.

> **Phase 1 Status:** Multi-Tenant SaaS Foundation & Architecture.  
> Read [AGENTS.md](./AGENTS.md) and [PROJECT_STATUS.md](./PROJECT_STATUS.md) before making changes.

## Workspace Architecture

| Application / Package              | Purpose                                                                               | Port / Target |
| ---------------------------------- | ------------------------------------------------------------------------------------- | ------------- |
| `apps/web` (`@plantivo/web`)       | Customer-facing ERP application shell & Phase 1 telemetry                             | `3000`        |
| `apps/admin` (`@plantivo/admin`)   | Plantivo Console — Platform Administration shell                                      | `3001`        |
| `apps/api` (`@plantivo/api`)       | Central Express.js REST `/api/v1` API & Swagger docs                                  | `4000`        |
| `apps/worker` (`@plantivo/worker`) | Independent `pg-boss` PostgreSQL background job processor                             | Worker        |
| `packages/database`                | Drizzle ORM schemas, SQL migrations, RLS transaction helpers, seed                    | Shared        |
| `packages/tenancy`                 | Hostname/domain resolver, white-label branding resolver, S3/local storage             | Shared        |
| `packages/entitlements`            | Module licensing engine, subscription access modes, atomic usage quotas               | Shared        |
| `packages/authorization`           | Tenant/Company/Plant RBAC+ABAC & platform separation evaluator                        | Shared        |
| `packages/contracts`               | Shared API envelopes, tenancy, authorization, entitlement, audit types                | Shared        |
| `packages/validation`              | Runtime Zod schemas for hostnames, branding, storage, and API inputs                  | Shared        |
| `packages/config`                  | Client/server-separated environment validation (`@plantivo/config/server`, `/client`) | Shared        |
| `packages/logger`                  | Pino structured logger with credential & secret redaction                             | Shared        |
| `packages/api-client`              | Typed frontend-safe API client for `apps/web` and `apps/admin`                        | Shared        |
| `packages/ui`                      | Shared Tailwind v4 design tokens & accessible UI primitives                           | Shared        |

## Prerequisites

- **Node.js:** `22.22.0` LTS (`.nvmrc`)
- **pnpm:** `12.29.0`
- **PostgreSQL:** `15.x` (`psql`, `pg_dump`, `pg_restore` 15+)
- **Docker / Docker Compose** (optional for containerized mode)

## Quick Start (Mode A — Host Development)

```bash
pnpm install
pnpm setup:local
pnpm db:migrate
pnpm db:seed
pnpm tenant:verify
pnpm dev
```

Local URLs:

- Customer Web: `http://localhost:3000`
- Tenant A Branding Preview: `http://demo-manufacturing.localhost:3000`
- Tenant B Branding Preview: `http://demo-industries.localhost:3000`
- Platform Console: `http://localhost:3001`
- Express API Health: `http://localhost:4000/api/v1/health/ready`
- Swagger API Docs (non-prod): `http://localhost:4000/api/v1/docs`

## Key Scripts

- `pnpm verify` — format check, ESLint, TypeScript strict check, unit & integration tests, production build
- `pnpm test` / `pnpm test:unit` / `pnpm test:integration` / `pnpm test:e2e`
- `pnpm db:migrate` / `pnpm db:status` / `pnpm db:seed` / `pnpm db:backup` / `pnpm db:restore:test`
- `pnpm docker:up` / `pnpm docker:down` / `pnpm docker:logs`

## Documentation Index

- [Architecture Overview](./docs/architecture/overview.md)
- [Module Boundaries](./docs/architecture/module-boundaries.md)
- [Architecture Decision Records](./docs/architecture/decision-records.md)
- [Database Schema & Classification](./docs/database/schema.md)
- [Database Roles & Least Privilege](./docs/database/database-roles.md)
- [Migrations & Legacy VATS Plan](./docs/database/migrations.md)
- [Tenant Model](./docs/multi-tenancy/tenant-model.md)
- [Tenant & Company Isolation (RLS)](./docs/multi-tenancy/tenant-isolation.md)
- [Domain Resolution](./docs/multi-tenancy/domain-resolution.md)
- [Subscriptions](./docs/multi-tenancy/subscriptions.md)
- [Entitlements](./docs/multi-tenancy/entitlements.md)
- [Usage Limits & Quotas](./docs/multi-tenancy/usage-limits.md)
- [White-Labelling](./docs/multi-tenancy/white-labelling.md)
- [Security Foundation](./docs/security/security-foundation.md)
- [Authorization](./docs/security/authorization.md)
- [Audit Logging](./docs/security/audit-logging.md)
- [Local Setup Guide](./docs/development/local-setup.md)
- [Testing Guide](./docs/development/testing.md)
- [Docker & Nginx Deployment](./docs/deployment/docker.md)
- [Phase 1 Report](./docs/phases/phase-01.md)
