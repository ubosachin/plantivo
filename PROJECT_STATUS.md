# Plantivo Project Status

> **Current Phase:** Phase 4 — Customer ERP Workspace, Dynamic Dashboard, Navigation & Enterprise Design System (In Progress)  
> **Last Updated:** 2026-12-28

## Phase Roadmap

- **Phase 1 (Complete):** Multi-Tenant SaaS Foundation, PostgreSQL RLS (`FORCE ROW LEVEL SECURITY`), Least-Privilege Roles, Tenancy & Branding Resolution, Versioned Subscriptions, Entitlements, Atomic Usage Quotas, Storage Isolation, `pg-boss` Worker, Express API, Next.js Web & Console Shells, Docker/Nginx, Backup/Restore, Legacy Migration Tooling.
- **Phase 2 (Complete):** Dual-Realm Authentication (`PLATFORM` vs `TENANT`), PostgreSQL Opaque Sessions, CSRF Synchronizer & Origin Verification, Argon2id (`19 MiB+`) + 15-Char Passphrase Policy, TOTP MFA & Single-Use Recovery Codes, Persistent Login Restrictions, White-Label & Central Multi-Tenant Login, Cross-Host Handoff, Session-Rotating Company Switching, Invitations & Activation, Encrypted Email Outbox (`pg-boss` + Nodemailer/Mailpit/Local Mailbox), CLI Bootstrap & Provisioning, Security/Devices/Login-History UIs.
- **Phase 3 (Complete):** Plantivo Console Platform Super Admin Panel (`apps/admin`), 5-Role / 34-Permission RBAC Matrix with Mandatory MFA & Reauthentication Guard, Idempotent Tenant Provisioning, Optimistic-Locked Tenant Lifecycle, Dependency-Checked Module Entitlements, Usage Monitoring, Formula-Safe Operational Reports, Platform Notification Sweep, and System Monitoring.
- **Phase 4 (In Progress):** Customer ERP Workspace (`apps/web`), Persistent Enterprise Shell, Dynamic Navigation & Widget Registry, Company & Plant Context Integration, Personal Tasks & Kanban, Personal Calendar & Worker Reminders, Notifications, Personal Notes, Favorites, Global Search, User Profile & Photo Storage, Preferences, Light/Dark Themes & Compact Density, Help Centre, and Shared `@plantivo/ui` Tables/Forms.
- **Phase 5+:** Core Industrial ERP Business Modules (CRM, Estimation, Quotations, Sales, Projects, Engineering, Manufacturing, Procurement, Inventory, Finance, HRMS, Customer & Vendor Portals).

## Workspace & Data Preservation Baseline

- Workspace `/Users/sachin/Desktop/Plantivo` contains Phase 1 and Phase 2 foundations cleanly integrated in one pnpm Modular Monolith (`4` apps, `11` workspace packages under `@plantivo/*`).
- Pre-existing local PostgreSQL databases (`vats_erp`, `vats_erp_test`) and legacy roles (`vats_*`) remain 100% untouched and preserved; dedicated `plantivo` and `plantivo_test` databases run migrations `0000`–`0008` (`43` tables, `9` migrations, `35` RLS-enabled tables, `99` policies, `79` foreign keys, `203` runtime grants).

## Phase 2 Acceptance Checklist

- [x] Strict `PLATFORM` (`apps/admin`, `plantivo_platform_api`) vs `TENANT` (`apps/web`, `plantivo_api`) realm separation enforced across APIs, DB constraints, cookies, CSRF contexts, and UI routes
- [x] Additive Drizzle migrations `0004`–`0008` applied cleanly without altering `0000`–`0003`
- [x] Narrow `SECURITY DEFINER` bootstrap helpers guarded by `_assert_realm_caller()` plus `withUserTransaction` & `withTenantTransaction`
- [x] Argon2id (`19456` KiB, 2 iterations, 1 parallelism) and 15+ char passphrase policy with local compromised-list check
- [x] Server-side opaque PostgreSQL sessions, automatic rotation, device revocation, logout-all, and cross-tab `BroadcastChannel` sync
- [x] Pre-login & session-bound HMAC CSRF tokens + realm origin allowlist verification
- [x] TOTP authenticator enrollment (`otpauth` + local `qrcode`), AES-256-GCM secret key rotation support, replay guard, and 10 single-use recovery codes
- [x] Mandatory Platform Console MFA (`mfa/disable` omitted) and policy/role-configurable Tenant MFA
- [x] White-label subdomain login, Employee ID disambiguation, central `app.localhost` multi-tenant selection, `#handoff` transfer, and company switching
- [x] Persistent PostgreSQL rate limiting (`identity.login_restrictions`), non-consuming GET reset/invitation verification, and encrypted async email outbox (`pg-boss` `send-auth-email`, Mailpit SMTP + Local Mailbox)
- [x] CLI provisioning tools (`pnpm auth:bootstrap-platform-owner`, `pnpm auth:provision-tenant-admin`, `pnpm auth:seed:dev`)
- [x] Protected UI routes, `/settings/security`, `/settings/sessions`, `/settings/login-history`, and subscription/session error screens in both `apps/web` and `apps/admin`
- [x] Docker Compose full-stack build (`postgres`, `mailpit`, `migrator`, `api`, `worker`, `web`, `admin`, `nginx`) verified with live SMTP delivery and session persistence across `api` container restart
- [x] Documentation updated across `README.md`, `AGENTS.md`, `PROJECT_STATUS.md`, and `docs/` with 14 Phase 2 Mermaid diagrams

## Phase 3: Platform Super Admin Panel (`Plantivo Console`)

- **Status:** Complete
- **Runtime:** Node.js `v22.22.0` LTS
- **Phase 2 Cleanup Resolved:** Fixed CI workflow `actions/setup-node@v4`, eliminated all ESLint/React Compiler warnings (`"use no memo";` in `@plantivo/ui` `DataTable`), optimized `.dockerignore` nested exclusions, and added permanent logout-all / suspension / restricted-route / expired-subscription regression tests.
- **Database Foundation:** Added additive Drizzle migrations `0009`–`0013` (52 total tables, 44 RLS-protected tables, 123 RLS policies, 95 foreign keys, 62 stored functions including `SECURITY DEFINER` Console boundary procedures guarded by `platform._assert_console_caller()`).
- **Platform Console API & Worker:** 78 Console REST endpoints mounted under `/api/v1/platform`, 5-role / 34-permission RBAC matrix with mandatory MFA and `REAUTHENTICATION_REQUIRED` enforcement, idempotent tenant provisioning, optimistic-locked lifecycle state machine, dependency-aware module entitlements, quota snapshots, formula-safe CSV/XLSX reports, and `pg-boss` `platform-notifications` sweep.
- **Console UI (`apps/admin`):** Enterprise collapsible sidebar shell (`#0C302C` / `#14B88A` light and `#0B1518` / `#20C69A` dark), `Cmd/Ctrl+K` Global Search, Notification Centre, and 25 functional Console routes verified across desktop, tablet, and mobile viewports.
