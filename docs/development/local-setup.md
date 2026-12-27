# Local Development Setup (Mode A — Host Development & Auth Fixtures)

## Prerequisites

- Node.js `22.22.0` (`nvm use` reads `.nvmrc`)
- pnpm `12.29.0`
- PostgreSQL `15.x` running locally on `127.0.0.1:5432`
- Modern Chromium resolves `*.localhost` natively to `127.0.0.1` without editing `/etc/hosts`

## Step-by-Step Setup

1. Install dependencies:
   ```bash
   pnpm install
   ```
2. Bootstrap `.env`, PostgreSQL roles, and `plantivo` / `plantivo_test` databases (preserves any existing databases like `vats_erp` untouched):
   ```bash
   pnpm setup:local
   ```
3. Apply Drizzle migrations (`0000`–`0008`), seed Phase 1 & Phase 2 synthetic development identities, and verify tenancy boundaries:
   ```bash
   pnpm db:migrate
   pnpm auth:seed:dev
   pnpm tenant:verify
   ```
4. Start all applications (`web`, `admin`, `api`, `worker`):
   ```bash
   pnpm dev
   ```
   - `apps/web` Customer ERP: `http://app.localhost:3000/login` (or `http://demo-manufacturing.localhost:3000/login`, `http://demo-industries.localhost:3000/login`)
   - `apps/admin` Plantivo Console: `http://admin.localhost:3001/login`
   - Local email inspection (`EMAIL_DRIVER=local`): inspect structured JSON messages generated inside `./storage/mailbox/` (or inspect `http://127.0.0.1:8025` when running `pnpm docker:up` with `EMAIL_DRIVER=smtp` and Mailpit).
5. Verify Backup & Disposable Restoration:
   ```bash
   pnpm db:backup
   pnpm db:restore:test
   ```
   > **Disaster Recovery Note:** `pnpm db:backup` creates full database dumps (for disaster recovery and disposable verification). Per-tenant logical export and point-in-time restoration belong to a later operational phase.
