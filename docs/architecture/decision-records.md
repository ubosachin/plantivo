# Architecture Decision Records (Phase 1)

## ADR-001: Modular Monolith in Single pnpm Workspace

- **Decision:** Keep `apps/web`, `apps/admin`, `apps/api`, `apps/worker`, and shared `@plantivo/*` packages in one pnpm workspace.
- **Rationale:** Guarantees shared TypeScript contracts, atomic schema/API evolution, and low operational overhead while preserving independent process deployment boundaries.

## ADR-002: Shared PostgreSQL Database with Schema Separation and Forced RLS

- **Decision:** Use a single PostgreSQL 15 instance with schemas (`platform`, `core`, `identity`, `audit`, `jobs`) and `ENABLE` + `FORCE ROW LEVEL SECURITY` rather than per-tenant databases.
- **Rationale:** Eliminates migration fan-out complexity across hundreds of tenants while providing defense-in-depth database isolation enforced on `plantivo_api` and `plantivo_worker`.

## ADR-003: Least-Privilege PostgreSQL Roles & Pre-Initialized pg-boss Schema

- **Decision:** Provision `plantivo_owner` (`NOLOGIN`), `plantivo_migrator`, `plantivo_api`, `plantivo_worker`, and `plantivo_platform_api`. Initialize `pgboss` tables and Phase 1 queues inside Drizzle SQL migration `0003` owned by `plantivo_owner`.
- **Rationale:** Neither `apps/api` nor `apps/worker` requires DDL or schema-creation privileges at runtime.

## ADR-004: Fail-Closed Host Resolution via Narrow `SECURITY DEFINER` Functions

- **Decision:** Keep RLS forced on `platform.tenant_domains` and `platform.tenant_branding`, exposing only `platform.resolve_tenant_by_hostname(text)` and `platform.get_domain_registration_state(text)` for pre-auth hostname lookup, followed by an RLS-scoped transaction to fetch sanitized branding.
- **Rationale:** Prevents `plantivo_api` from scanning across all tenants' domains or branding records.

## ADR-005: Non-Destructive Preservation of Legacy `vats_erp` Database

- **Decision:** Provision dedicated `plantivo` and `plantivo_test` databases and provide an explicit dry-run + expand/backfill/validate/enforce migration tool (`scripts/migration/vats-to-plantivo.mjs`) rather than modifying or dropping `vats_erp` automatically.
- **Rationale:** Protects pre-existing records and enforces explicit tenant ownership mapping before any backfill.
