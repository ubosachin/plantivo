# Docker Compose & Nginx Deployment Architecture

Plantivo runs a full multi-container stack via `docker-compose.yml` with multi-stage non-root Node `22.22.0` Alpine images, private bridge networking (`plantivo_internal`), PostgreSQL 15, Mailpit SMTP sink, and Nginx host-based routing.

## Services in `docker-compose.yml`

- `postgres` (`postgres:15-alpine`): Initializes roles cleanly via `infrastructure/postgres/init-roles.sql` and persists DB data in `plantivo_pg_data` (port configurable via `DOCKER_POSTGRES_PORT`, default `5432`).
- `mailpit` (`axllent/mailpit:v1.24`): Local/Compose SMTP server (`:1025` internal SMTP, `127.0.0.1:8025` web inbox UI & API).
- `migrator`: Applies all Drizzle migrations (`0000`–`0008`) cleanly and exits `0` before API/Worker start.
- `api`: Express 5 backend (`:4000`), dual pools (`DATABASE_URL` for `plantivo_api`, `PLATFORM_DATABASE_URL` for `plantivo_platform_api`).
- `worker`: Independent `pg-boss` background processor handling `system-heartbeat`, `tenant-verification`, and `send-auth-email` (SMTP via `mailpit:1025` or persistent mailbox volume `plantivo_mailbox_data`).
- `web`: Next.js Customer ERP application (`:3000`, standalone build).
- `admin`: Next.js Plantivo Console application (`:3001`, standalone build).
- `nginx` (`nginx:1.27-alpine`): Routes `admin.*` -> `admin`, customer/tenant hostnames -> `web`, and `/api/v1/*` -> `api` on `:8080`.

## Worker & Container Topology (Phase 1 & 2)

```mermaid
flowchart TB
    Host["Host Machine (:8080 Nginx, :8025 Mailpit, :3000 Web, :3001 Admin, :4000 API)"] --> Nginx["nginx (1.27-alpine)"]
    subgraph plantivo_internal ["Private Bridge Network: plantivo_internal"]
      Nginx --> Web["web (:3000)"]
      Nginx --> Admin["admin (:3001)"]
      Nginx --> Api["api (:4000)"]
      Worker["worker (pg-boss)"] --> Postgres["postgres:15-alpine"]
      Worker -->|"SMTP :1025"| Mailpit["axllent/mailpit:v1.24"]
      Migrator["migrator (exits 0)"] --> Postgres
      Api --> Postgres
      Web --> Api
      Admin --> Api
      Postgres --> Volume["Named Volume: plantivo_pg_data"]
      Worker --> MailboxVol["Named Volume: plantivo_mailbox_data"]
    end
```

## Commands

```bash
pnpm docker:up     # Build and start postgres -> mailpit -> migrator -> api/worker -> web/admin -> nginx
pnpm docker:logs   # Stream container logs
pnpm docker:down   # Stop containers (preserves persistent PostgreSQL & mailbox volumes)
```
