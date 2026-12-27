# Local Development Setup (Mode A — Host Development)

## Prerequisites

- Node.js `22.22.0` (`nvm use` reads `.nvmrc`)
- pnpm `12.29.0`
- PostgreSQL `15.x` running locally on `127.0.0.1:5432`

## Step-by-Step Setup

1. Install dependencies:
   ```bash
   pnpm install
   ```
2. Bootstrap `.env`, PostgreSQL roles, and `plantivo` / `plantivo_test` databases (preserves any existing databases like `vats_erp` untouched):
   ```bash
   pnpm setup:local
   ```
3. Apply Drizzle migrations and seed synthetic Phase 1 data:
   ```bash
   pnpm db:migrate
   pnpm db:seed
   pnpm tenant:verify
   ```
4. Start all applications (`web`, `admin`, `api`, `worker`):
   ```bash
   pnpm dev
   ```
5. Verify Backup & Disposable Restoration:
   ```bash
   pnpm db:backup
   pnpm db:restore:test
   ```
   > **Disaster Recovery Note:** `pnpm db:backup` creates full database dumps (for disaster recovery and disposable verification). Tenant-specific logical export and per-tenant point-in-time restoration are NOT implemented in Phase 1 and belong to a later operational phase.
