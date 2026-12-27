# Database Migrations & Existing VATS Data Migration Strategy

## Drizzle Migration Sequence

1. `0000_plantivo_foundation.sql`: Creates active schemas (`platform`, `core`, `identity`, `audit`, `jobs`) and all 30 Phase 1 tables, composite foreign keys, unique constraints, and check constraints.
2. `0001_rls_functions_policies_grants.sql`: Installs `core.current_*()` helpers, `platform.resolve_tenant_by_hostname()`, enables & forces RLS on tenant/company/audit tables, and applies least-privilege grants.
3. `0002_owner_rls_policies.sql`: Attaches explicit owner policies for `plantivo_owner` (`NOLOGIN`) on RLS-forced tables so migrations and seeds work cleanly.
4. `0003_pgboss_setup.sql`: Initializes `pgboss` v49 schema, pre-creates `tenant-verification` and `system-heartbeat` queues, and grants runtime DML privileges to `plantivo_worker` and `plantivo_api`.

## Existing Company-Based Data Migration (`scripts/migration/vats-to-plantivo.mjs`)

Any existing company-centric PostgreSQL database (such as `vats_erp`) is NEVER modified in place automatically, NEVER merged into a single default tenant, and NEVER assumed to belong to VATS Group.

## Diagram 12 — Existing Project Migration Strategy

```mermaid
flowchart TD
    Inspect["1. Inspect Source Tables & Counts"] --> DryRun["2. Run Mapping Dry-Run (--dry-run)"]
    DryRun --> Ambiguous{"Explicit Mapping Valid for All Companies?"}
    Ambiguous -->|No| Halt["Stop & Report Ambiguity (Zero DB Mutations)"]
    Ambiguous -->|Yes| Expand["3. Expand: Add Nullable tenant_id & platform.tenants"]
    Expand --> Backfill["4. Backfill: Map Verified Companies to Respective Tenants"]
    Backfill --> Validate["5. Validate: Counts, FKs, Memberships, Zero Orphans"]
    Validate --> Enforce["6. Enforce: SET NOT NULL, Composite FKs & RLS Policies"]
```
