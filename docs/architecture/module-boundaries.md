# Module & Package Boundaries

Plantivo enforces acyclic package dependencies and strict client/server boundaries via TypeScript project structure, package `exports`, and ESLint `no-restricted-imports` rules.

## Layering & Allowed Dependencies

1. **Client-Safe Contracts & UI Layer:**
   - `@plantivo/contracts`: Pure TypeScript types, envelopes, error codes.
   - `@plantivo/validation`: Runtime Zod schemas safe for browser and backend.
   - `@plantivo/api-client`: Typed REST client using `fetch`.
   - `@plantivo/ui`: Tailwind v4 design tokens and accessible components.
   - `@plantivo/config/client`: Public `NEXT_PUBLIC_*` configuration only.

2. **Server-Only Infrastructure & Domain Layer:**
   - `@plantivo/config/server`: Full server configuration including DB URLs and signing secrets.
   - `@plantivo/logger`: Pino logger with sensitive field redaction.
   - `@plantivo/database`: Drizzle ORM schemas, `pg.Pool`, `withTenantTransaction`, audit helpers.
   - `@plantivo/authorization`: RBAC/ABAC evaluation across tenant, company, plant, and platform scopes.
   - `@plantivo/entitlements`: Subscription resolution, module access evaluation, atomic usage limits.
   - `@plantivo/tenancy`: Hostname resolver, branding resolver, S3/local storage adapter.

3. **ESLint Frontend Boundary Enforcement:**
   - `apps/web` and `apps/admin` are forbidden by ESLint from importing `@plantivo/database`, `@plantivo/authorization`, `@plantivo/entitlements`, `@plantivo/tenancy`, `@plantivo/worker`, `@plantivo/api`, `@plantivo/config/server`, `pg`, `pg-boss`, `drizzle-orm`, or `@aws-sdk/*`.
