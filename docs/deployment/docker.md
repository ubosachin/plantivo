# Docker Compose & Nginx Deployment Architecture

Plantivo supports containerized execution via `docker-compose.yml` with multi-stage non-root builds and private bridge networking.

## Diagram 9 — Worker Processing Architecture

```mermaid
flowchart LR
    API["apps/api"] -->|"boss.send('tenant-verification')"| PGBoss["PostgreSQL pgboss Schema"]
    Worker["apps/worker"] -->|"Poll / Listen"| PGBoss
    Worker -->|"Reconstruct Tenant Context"| Tx["withTenantTransaction(tenantId)"]
    Tx -->|"Idempotent Record"| ExecTable["jobs.verification_executions"]
    Worker -->|"Periodic Tick"| HB["jobs.worker_heartbeats"]
    Tx -->|"On Error (Retry Policy)"| AuditFail["audit.tenant_audit_logs / platform_audit_logs"]
```

## Diagram 10 — Docker Network Architecture

```mermaid
flowchart TB
    Host["Host Machine (:8080 Nginx, :3000 Web, :3001 Admin, :4000 API)"] --> Nginx["nginx (1.27-alpine)"]
    subgraph plantivo_internal ["Private Bridge Network: plantivo_internal"]
      Nginx --> Web["web (:3000)"]
      Nginx --> Admin["admin (:3001)"]
      Nginx --> Api["api (:4000)"]
      Worker["worker (pg-boss)"] --> Postgres["postgres:15-alpine"]
      Migrator["migrator (exits 0)"] --> Postgres
      Api --> Postgres
      Web --> Api
      Admin --> Api
      Postgres --> Volume["Named Volume: plantivo_pg_data"]
    end
```

## Commands

```bash
pnpm docker:up     # Build and start postgres -> migrator -> api/worker -> web/admin -> nginx
pnpm docker:logs   # Stream container logs
pnpm docker:down   # Stop containers (preserves persistent PostgreSQL volume)
```
