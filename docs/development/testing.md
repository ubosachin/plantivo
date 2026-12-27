# Testing Strategy & Suites

Plantivo tests run against Vitest (unit + real PostgreSQL integration with restricted runtime roles) and Playwright (Chromium E2E).

## Test Suites

- `pnpm test:unit` (`tests/unit/`): Pure unit tests for domain normalization, reserved subdomains, authorization scope evaluation, entitlement/access-mode rules, branding sanitization, storage token signatures, and audit redaction.
- `pnpm test:integration` (`tests/integration/`): Real PostgreSQL integration tests running against `plantivo_test` using least-privilege runtime roles (`plantivo_api`, `plantivo_worker`, `plantivo_platform_api`):
  - Group A: Tenant Isolation (RLS reads/writes/updates/deletes, fail-closed context)
  - Group B: Company & Plant Isolation
  - Group C: Connection Pool & Transaction Context Safety
  - Group D: Domain Resolution & White-Label Branding Isolation
  - Group E: Subscription & Module Licensing Independence
  - Group F: Concurrent Atomic Resource Quota Enforcement
  - Group G: Platform vs Tenant Separation
  - Group H: Storage Adapter Isolation
  - Group I: `pg-boss` Worker Isolation, Idempotency & Retries
  - Group J: Express API HTTP Contracts & Fail-Closed Protected Routes
  - Group K: Non-Destructive Legacy Data Migration Dry-Run & Disposable Clone Verification
- `pnpm test:e2e` (`tests/e2e/`): Playwright tests against live `apps/web`, `apps/admin`, `apps/api`, and `apps/worker` verifying rendering, branding switching across tenant hostnames, mobile responsiveness, and error/recovery states.
