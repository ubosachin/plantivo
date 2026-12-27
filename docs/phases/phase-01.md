# Phase 1 — Multi-Tenant SaaS Foundation & Architecture

## Scope Delivered

Phase 1 establishes the multi-tenant SaaS foundation for Plantivo without implementing Phase 2+ authentication UI or Phase 4+ ERP business modules:

- Modular Monolith `pnpm` workspace (`apps/web`, `apps/admin`, `apps/api`, `apps/worker`, and 10 `@plantivo/*` packages)
- PostgreSQL schema foundation (`platform`, `core`, `identity`, `audit`, `jobs`, plus reserved schemas and pre-initialized `pgboss`)
- Least-privilege database roles (`plantivo_owner`, `plantivo_migrator`, `plantivo_api`, `plantivo_worker`, `plantivo_platform_api`)
- Fail-closed Tenant, Company, and Plant Row-Level Security (`FORCE ROW LEVEL SECURITY`)
- Tenant Host/Domain Resolution Engine & Sanitized White-Label Branding Resolver
- Module Registry, Versioned Subscriptions, Entitlement Decision Engine & Atomic Usage Quotas
- Tenant-Scoped Storage Adapter (Local Dev & AWS S3)
- PostgreSQL `pg-boss` Background Worker with Heartbeats, Retries & Idempotency
- Express.js REST `/api/v1` API with Helmet, CORS, Rate Limiting, Pino Redaction & Swagger/OpenAPI
- Next.js `apps/web` Phase 1 Telemetry Dashboard & `apps/admin` Plantivo Console Shell
- Non-destructive backup, disposable restore verification, and `vats_erp` migration tooling
- Automated unit, PostgreSQL integration, and Playwright E2E test suites

## Intentionally Deferred to Later Phases

- **Phase 2:** End-user & platform authentication, sessions, MFA, password reset, login UI.
- **Phase 3:** Plantivo Console full tenant provisioning, subscription billing UI, custom domain automation.
- **Phase 4+:** CRM, Estimation, Quotations, Sales, Engineering, BOM/BOQ, MRP, Procurement, Inventory, Production, Quality, Logistics, Finance, HRMS, Payroll, Portals, AI Assistant.
