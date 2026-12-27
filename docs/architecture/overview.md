# Plantivo System Architecture Overview

Plantivo is structured as a **Modular Monolith** inside a single `pnpm` workspace, separating customer ERP delivery (`apps/web`), platform administration (`apps/admin`), core REST API services (`apps/api`), and PostgreSQL-backed asynchronous job processing (`apps/worker`).

## Diagram 1 — Complete SaaS System Architecture

```mermaid
flowchart LR
    CustomerBrowser["Customer Browser (*.plantivo.com / Custom Domain)"] --> Nginx["Nginx Reverse Proxy (:8080)"]
    AdminBrowser["Platform Admin Browser (admin.plantivo.com)"] --> Nginx

    Nginx -->|"Customer Hosts"| WebApp["apps/web (Next.js App Router :3000)"]
    Nginx -->|"Admin Host"| AdminApp["apps/admin (Plantivo Console :3001)"]
    Nginx -->|"/api/v1/*"| ApiServer["apps/api (Express.js REST API :4000)"]

    WebApp -->|"/api/v1 rewrite"| ApiServer
    AdminApp -->|"/api/v1 rewrite"| ApiServer

    ApiServer -->|"plantivo_api (RLS Enforced)"| Postgres["PostgreSQL 15 (Shared DB, Logical Schemas)"]
    ApiServer -->|"Enqueue pg-boss Jobs"| Postgres
    Worker["apps/worker (pg-boss : Background Processor)"] -->|"plantivo_worker (RLS Enforced)"| Postgres

    ApiServer --> Storage["Tenant Storage Adapter (Local Dev / AWS S3)"]
```

## Core Design Principles

1. **Logical Multi-Tenancy:** Shared PostgreSQL database using logical schemas (`platform`, `core`, `identity`, `audit`, `jobs`) and fail-closed Row-Level Security (`FORCE ROW LEVEL SECURITY`).
2. **Customer Independence:** Platform logic never embeds customer-specific rules; tenant customization flows through `platform.tenant_branding`, `platform.subscriptions`, `platform.tenant_entitlements`, and `core.system_settings`.
3. **Zero Frontend Privilege Leakage:** Next.js apps act strictly as UI shells communicating through `/api/v1` REST contracts (`@plantivo/contracts` and `@plantivo/api-client`).
