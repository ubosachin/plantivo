# Architecture Decision Records

## ADR-001: Modular Monolith in Single pnpm Workspace (Phase 1)

- **Decision:** Keep `apps/web`, `apps/admin`, `apps/api`, `apps/worker`, and shared `@plantivo/*` packages in one pnpm workspace.
- **Rationale:** Guarantees shared TypeScript contracts, atomic schema/API evolution, and low operational overhead while preserving independent process deployment boundaries.

## ADR-002: Shared PostgreSQL Database with Schema Separation and Forced RLS (Phase 1)

- **Decision:** Use a single PostgreSQL 15 instance with schemas (`platform`, `core`, `identity`, `audit`, `jobs`) and `ENABLE` + `FORCE ROW LEVEL SECURITY` rather than per-tenant databases.
- **Rationale:** Eliminates migration fan-out complexity across hundreds of tenants while providing defense-in-depth database isolation enforced on `plantivo_api` and `plantivo_worker`.

## ADR-003: Least-Privilege PostgreSQL Roles & Pre-Initialized pg-boss Schema (Phase 1)

- **Decision:** Provision `plantivo_owner` (`NOLOGIN`), `plantivo_migrator`, `plantivo_api`, `plantivo_worker`, and `plantivo_platform_api`. Initialize `pgboss` tables and queues inside Drizzle SQL migrations owned by `plantivo_owner`.
- **Rationale:** Neither `apps/api` nor `apps/worker` requires DDL or schema-creation privileges at runtime.

## ADR-004: Fail-Closed Host Resolution via Narrow `SECURITY DEFINER` Functions (Phase 1)

- **Decision:** Keep RLS forced on `platform.tenant_domains` and `platform.tenant_branding`, exposing only `platform.resolve_tenant_by_hostname(text)` and `platform.get_domain_registration_state(text)` for pre-auth hostname lookup, followed by an RLS-scoped transaction to fetch sanitized branding.
- **Rationale:** Prevents `plantivo_api` from scanning across all tenants' domains or branding records.

## ADR-005: Non-Destructive Preservation of Legacy `vats_erp` Database (Phase 1)

- **Decision:** Provision dedicated `plantivo` and `plantivo_test` databases and provide an explicit dry-run + expand/backfill/validate/enforce migration tool (`scripts/migration/vats-to-plantivo.mjs`) rather than modifying or dropping `vats_erp` automatically.
- **Rationale:** Protects pre-existing records and enforces explicit tenant ownership mapping before any backfill.

## ADR-006: PostgreSQL-Backed Opaque Server-Side Sessions Over Stateless JWTs (Phase 2)

- **Decision:** Issue 256-bit CSPRNG opaque tokens stored solely as SHA-256 digests in `identity.sessions` with host-only `HttpOnly` cookies (`__Host-plantivo-console` / `__Host-plantivo-erp` in production), rejecting stateless JWTs or browser token storage.
- **Rationale:** Enables instant single-device/all-device revocation, session rotation on privilege or company changes, idle/absolute timeouts, and cross-tab session invalidation without extra Redis infrastructure.

## ADR-007: Strict `PLATFORM` vs `TENANT` Realm Separation & Zero Customer Impersonation (Phase 2)

- **Decision:** Partition credentials, TOTP factors, recovery codes, invitations, reset tokens, sessions, CSRF cookies, and API pools strictly by `authentication_realm` (`PLATFORM` on `plantivo_platform_api` vs `TENANT` on `plantivo_api`), and omit any customer impersonation feature.
- **Rationale:** Ensures platform administrator compromise or overlap in email addresses never grants unconsented cross-realm access, while tenant boundaries remain legally auditable.

## ADR-008: Narrow Realm-Checked `SECURITY DEFINER` Bootstrap Lookups (Phase 2)

- **Decision:** Enforce `FORCE ROW LEVEL SECURITY` on Phase 2 identity tables and perform pre-session authentication lookups exclusively through PostgreSQL `SECURITY DEFINER` functions guarded by `identity._assert_realm_caller()` verifying `session_user` matches the calling role.
- **Rationale:** Avoids granting global `SELECT` table scans on `identity.users`, `identity.user_credentials`, or `identity.sessions` to runtime API roles.

## ADR-009: Single-Use `TENANT_HANDOFF` Fragment Exchange Over Parent-Domain Cookies (Phase 2)

- **Decision:** Transfer multi-tenant users selecting an organization from `app.localhost` onto `{tenant}.localhost` via a 60-second single-use `TENANT_HANDOFF` token in the URL hash fragment exchanged over `POST /api/v1/tenant/auth/handoff/exchange`, rather than setting wildcard parent-domain cookies.
- **Rationale:** Keeps authentication cookies host-only (`__Host-` compliant) so compromised or sibling tenant hosts never receive ambient credentials from sibling subdomains.

## ADR-010: Encrypted Asynchronous Authentication Outbox (`pg-boss` + Nodemailer/Local Mailbox) (Phase 2)

- **Decision:** Encrypt sensitive recipient/action-link email payloads with AES-256-GCM inside `jobs.email_deliveries` (clearing `encrypted_payload` after dispatch) and deliver asynchronously via `pg-boss` `send-auth-email` queue in `apps/worker` (`EMAIL_DRIVER=local` JSON mailbox or `EMAIL_DRIVER=smtp` / Mailpit).
- **Rationale:** Decouples HTTP login/reset latency from external SMTP reliability while preventing long-lived plaintext tokens in database tables or logs.

## ADR-011: Narrow `SECURITY DEFINER` Console Boundary Procedures Over Broad `core.*` Grants (Phase 3)

- **Decision:** Expose cross-tenant counts, company metadata summaries, tenant admin directories, security summaries (including `identity.login_restrictions`), transactional provisioning (`platform.provision_tenant_workspace`), lifecycle transitions, and `pgboss` job inspection/allowlisted retries via `SECURITY DEFINER` PostgreSQL functions guarded by `platform._assert_console_caller()`.
- **Rationale:** Keeps `plantivo_platform_api` strictly barred from raw `SELECT` scans across `core.companies`, `core.plants`, `core.warehouses`, and `identity.login_restrictions`, enforcing least-privilege isolation even if an API route regresses.

## ADR-012: 5-Role, 34-Permission Deny-by-Default Console RBAC with Recent Reauthentication (Phase 3)

- **Decision:** Enforce a fixed Phase 3 RBAC matrix (`PLATFORM_OWNER`, `PLATFORM_ADMIN`, `PLATFORM_SUPPORT`, `PLATFORM_BILLING`, `PLATFORM_AUDITOR`) across 34 granular permission codes in `@plantivo/authorization` and `@plantivo/contracts`, backed by mandatory MFA (`mfaEnabled === true`) and `REAUTHENTICATION_REQUIRED` enforcement (`ReauthModal`) on 21 sensitive mutations.
- **Rationale:** Separates billing, read-only audit, support diagnostics, day-to-day administration, and destructive owner privileges while protecting high-impact operations against unlocked console terminals.

## ADR-013: Atomic Idempotent Provisioning & Optimistic-Locked Non-Destructive Lifecycle (Phase 3)

- **Decision:** Track tenant creation requests in `platform.provisioning_operations` with unique `idempotency_reference` and request payload fingerprints, enforce optimistic concurrency (`platform.tenants.version`) on tenant edits/suspensions/reactivations/archivals, and revoke only the suspended tenant's `TENANT` sessions.
- **Rationale:** Prevents duplicate workspace provisioning on network retries, blocks stale-state overwrite races, preserves sibling tenant access for multi-tenant users, and guarantees zero permanent customer data deletion.

## ADR-014: Dependency-Aware Module Overrides Without Fabricated Commercial Revenue (Phase 3)

- **Decision:** Record module prerequisites in `platform.module_dependencies` (`409 MISSING_MODULE_DEPENDENCIES` unless `enableMissingDependencies: true` atomically enables prerequisites), mark unbuilt ERP domains explicitly as `REGISTERED` metadata, and defer financial/MRR/invoice ledgers until Phase 4.
- **Rationale:** Avoids broken dependency activations or synthetic billing metrics in the Console control plane.

## ADR-015: Real Time-Series Snapshots, Worker Notification Deduplication & Formula-Safe Reports (Phase 3)

- **Decision:** Persist daily tenant consumption in `platform.usage_snapshots`, sweep expiring trials/subscriptions/high-utilization alerts idempotently via `pgboss` `platform-notifications` queue (`uq_platform_notifications_dedup`), and export real CSV (with formula-injection escaping) and OpenXML `.xlsx` workbooks through `@plantivo/tenancy` scoped storage.
- **Rationale:** Ensures every chart, alert badge, and operational report reflects verifiable PostgreSQL state without external runtime dependencies or spreadsheet CSV injection risk.

## ADR-016: Session-Bound Authorized Plant Context Over Client-Only Filters (Phase 4)

- **Decision:** Store `active_plant_id` directly on `identity.sessions` with composite FK enforcement (`tenant_id`, `active_company_id`, `active_plant_id`), validate selections via `POST /api/v1/tenant/context/plant`, and auto-lock single-plant operators (`operatorA1`) to their sole assigned facility while clearing incompatible plant contexts on company switch.
- **Rationale:** Prevents client header spoofing or stale local state from exposing sibling manufacturing plant records across companies or roles.

## ADR-017: Typed Server-Filtered Navigation & Widget Registries (Phase 4)

- **Decision:** Maintain canonical `WORKSPACE_NAVIGATION_REGISTRY`, `WORKSPACE_QUICK_ACTIONS_REGISTRY`, and `WORKSPACE_DASHBOARD_WIDGETS` definitions in `@plantivo/contracts`, filtering against `implementationStatus`, tenant module entitlements, subscription `accessMode`, and RBAC permissions on the Express backend before sending navigation trees to `apps/web`.
- **Rationale:** Guarantees Phase 5–10 industrial ERP sections are structurally registered for future rollout without exposing dead links, fake analytics, or unauthorized UI actions.

## ADR-018: Personal Workspace User-Level RLS + Contrast-Safe Branding (Phase 4)

- **Decision:** Partition all 10 `workspace.*` tables by `tenant_id`, `company_id`/`plant_id` where applicable, and `user_id`/`owner_user_id` under PostgreSQL `FORCE ROW LEVEL SECURITY` while denying `plantivo_platform_api` schema access; validate tenant theme brand colors dynamically through WCAG contrast thresholds (`resolveSafeTenantCssVariables`).
- **Rationale:** Guarantees sibling employees inside the same company cannot query each other's personal notes, tasks, events, notifications, or private profile photos, while tenant branding can never render unreadable UI controls.

## ADR-019: Date-Only Calendar Semantics vs Timezone-Aware Instants (Phase 4)

- **Decision:** Represent all-day calendar events (`all_day = true`) strictly using calendar-only `YYYY-MM-DD` bounds (`start_date`, `end_date`), while timed events (`all_day = false`) persist UTC instants (`starts_at`, `ends_at`) alongside IANA `timezone` and compute reminders monotonically relative to event start.
- **Rationale:** Prevents timezone-crossing off-by-one shifts on all-day company holidays/schedules while maintaining accurate instant reminders in the user's configured timezone.

## ADR-020: Deduplicated Worker Workspace Reminders & Private Object Ownership (Phase 4)

- **Decision:** Sweep due `workspace.reminders` entries inside `workspace.process_due_workspace_reminders_sweep()` via `pg-boss` `workspace-reminders`, suppress pending reminders atomically upon task completion/cancellation/archival, deduplicate `workspace.notifications` per `(tenant_id, user_id, deduplication_key)`, and isolate profile photos under `tenants/{tenantId}/avatars/{userId}/` with magic-byte validation.
- **Rationale:** Ensures worker restarts never duplicate user alerts, cancelled tasks never fire stale notifications, and user-uploaded avatar binaries remain inaccessible across tenant and user boundaries.
