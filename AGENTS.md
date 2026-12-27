# Plantivo Engineering & AI Agent Rules (`AGENTS.md`)

> **MANDATORY PRE-FLIGHT REQUIREMENT:** Every future developer and AI agent MUST read `AGENTS.md` and `PROJECT_STATUS.md` before modifying any file in this repository.

## Product Identity

- **Product Name:** Plantivo (`PLANTIVO`)
- **Tagline:** _One Platform. Every Operation._
- **Category:** Commercial Multi-Tenant Industrial ERP & Business Management SaaS Platform
- **Customer Boundary:** VATS Group is the first intended commercial customer of Plantivo. Never hardcode customer-specific business rules, company names, pricing, or workflows into the core platform.

## Permanent Architecture & Stack Rules

1. **Technology Stack (Immutable without ADR):**
   - Frontend: Next.js App Router, React, TypeScript, Tailwind CSS, shadcn/ui-aligned primitives (`@plantivo/ui`), Lucide React, TanStack Query, TanStack Table, React Hook Form, Zod.
   - Backend: Node.js (`>=22.0.0`, standardized on `22.22.0` LTS), Express.js, TypeScript, REST `/api/v1`, OpenAPI, Swagger UI.
   - Database: PostgreSQL 15+, Drizzle ORM, Drizzle Kit, `node-postgres` (`pg`), parameterized SQL.
   - Background Worker: `pg-boss` backed by PostgreSQL (`apps/worker`).
   - Storage: Tenant-scoped object storage adapter (`STORAGE_DRIVER=local` for dev, AWS S3 for cloud).
   - Testing: Vitest (unit + real PostgreSQL integration), Supertest, Playwright E2E.
   - Prohibited Technologies: Do NOT introduce NestJS, Prisma, MongoDB, Firebase, Redis, Kubernetes, Microservices, JWT authentication, per-tenant physical databases by default, customer-specific code forks, or Next.js API routes for ERP business logic.

2. **TypeScript & Code Quality:**
   - All packages and apps enforce TypeScript strict flags (`strict`, `noImplicitAny`, `strictNullChecks`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride`, `noFallthroughCasesInSwitch`, `forceConsistentCasingInFileNames`, `useUnknownInCatchVariables`).
   - Avoid `any`. Validate external inputs at runtime with `@plantivo/validation` (Zod).
   - Respect strict package boundaries: frontend apps (`apps/web`, `apps/admin`) must NEVER import `@plantivo/database`, server-only configs, authorization/entitlement DB services, worker internals, or database drivers.

3. **Multi-Tenancy, Company Isolation & Security:**
   - Never equate `tenant_id` with `company_id`; one tenant may own multiple legal companies.
   - Preserve fail-closed PostgreSQL Row-Level Security (`core.current_tenant_id()`, `core.current_company_id()`, `core.current_user_id()`, `core.current_plant_id()`).
   - Always execute tenant-scoped SQL inside `withTenantTransaction` on a single checked-out `PoolClient`; never issue standalone pool queries inside a tenant transaction.
   - Enforce both module entitlement (`@plantivo/entitlements`) AND scoped user permission (`@plantivo/authorization`) independently. Never rely solely on frontend UI checks or hostname matches for authorization.
   - Keep platform administration (`apps/admin`, `plantivo_platform_api`, `platform.platform_memberships`, `audit.platform_audit_logs`) strictly separated from customer business records and tenant roles.
   - Maintain append-only audit history (`audit.platform_audit_logs` and `audit.tenant_audit_logs`). Never log passwords, secrets, tokens, or connection credentials.

4. **Database Migrations & Data Preservation:**
   - Never drop, reset, or rename existing physical databases or legacy `vats_*` databases/roles automatically.
   - Preserve existing migration history; introduce additive Drizzle migrations only.
   - Wrap critical multi-step business mutations and quota checks in atomic PostgreSQL transactions.

5. **Phase Discipline & Verification:**
   - Follow phase-wise development (`docs/phases/`). Do not implement unscheduled future-phase modules without explicit authorization.
   - Write automated unit, real-PostgreSQL integration (testing both authorized and unauthorized paths), and E2E tests for every new module.
   - Document any new environment variables in `.env.example` and relevant docs. Never commit real `.env` files or secrets.

6. **Authentication & Realm Separation (Phase 2):**
   - Preserve hard separation between `PLATFORM` (`apps/admin`, `/api/v1/platform/auth/*`, `plantivo_platform_api`, `__Host-plantivo-console`) and `TENANT` (`apps/web`, `/api/v1/tenant/auth/*`, `plantivo_api`, `__Host-plantivo-erp`) authentication realms.
   - Never share authentication cookies across parent domains, convert platform sessions into tenant sessions, or introduce customer impersonation.
   - Keep authentication stateful in PostgreSQL (`identity.sessions` with 256-bit CSPRNG opaque SHA-256 digests and synchronized CSRF tokens), never JWTs or browser `localStorage` tokens.
   - Never log, return, or store unencrypted passphrases, raw reset/invitation tokens, TOTP secrets, QR payloads, or recovery codes after initial creation/enrollment.
   - Deliver authentication emails asynchronously via encrypted `jobs.email_deliveries` and `pg-boss` (`send-auth-email` queue), clearing `encrypted_payload` upon dispatch.

7. **Platform Super Admin Console Boundaries (Phase 3):**
   - Enforce the 5-role, 34-permission Console RBAC matrix (`@plantivo/authorization`) alongside mandatory TOTP MFA and recent password reauthentication (`REAUTHENTICATION_REQUIRED`) on sensitive operations across `/api/v1/platform/*`.
   - Expose cross-tenant counts, company metadata summaries, tenant admin directories, security summaries (including `identity.login_restrictions`), idempotent tenant provisioning (`platform.provision_tenant_workspace`), lifecycle transitions, and `pgboss` inspection/allowlisted retries exclusively through `SECURITY DEFINER` procedures guarded by `platform._assert_console_caller()` (`plantivo_platform_api`).
   - Preserve non-destructive tenant lifecycle transitions with optimistic locking (`platform.tenants.version`), suspend only the target tenant's sessions without harming sibling tenant memberships, explicitly distinguish `CORE` implemented vs `REGISTERED` metadata-only modules, and keep zero customer impersonation or unbacked billing numbers.

8. **Customer ERP Workspace & Personal Isolation (Phase 4):**
   - Enforce 4-layer isolation (`TENANT` realm, tenant, company/plant, and personal `owner_user_id = core.current_user_id()`) across all 10 `workspace.*` tables via `FORCE ROW LEVEL SECURITY` and `attachTenantWorkspaceGuard()`, while keeping `plantivo_platform_api` completely barred from `workspace.*`.
   - Drive sidebar navigation, quick-create actions, command palette hits, and dashboard widgets exclusively from typed backend-filtered registries (`WORKSPACE_NAVIGATION_REGISTRY`, `WORKSPACE_QUICK_ACTIONS_REGISTRY`, `WORKSPACE_DASHBOARD_WIDGETS`), ensuring unimplemented Phase 5+ ERP destinations never expose active operational routes.
   - Maintain strict session-validated plant scope (`identity.sessions.active_plant_id`), validate dashboard layout JSON and profile updates strictly with Zod, validate user-uploaded avatars via magic bytes under private `tenants/{tenantId}/avatars/{userId}/` keys, and process due workspace reminders idempotently via `pg-boss` (`workspace-reminders`).
