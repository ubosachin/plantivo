# Phase 2 — Authentication, Identity Management, Multi-Tenant Login & Account Security

## Summary & Scope Delivered

Phase 2 builds a dual-realm, enterprise-grade authentication and identity security layer on top of Plantivo's Phase 1 multi-tenant SaaS foundation:

1. **Separated `PLATFORM` and `TENANT` Realms (`apps/admin` vs `apps/web`):**
   - `PLATFORM` (`/api/v1/platform/auth/*`, `plantivo_platform_api`, `__Host-plantivo-console` / `plantivo_console_sid` dev) isolates internal Plantivo Console staff (`PLATFORM_OWNER`, `PLATFORM_ADMIN`, `PLATFORM_SUPPORT`, `PLATFORM_BILLING`, `PLATFORM_AUDITOR`). Zero tenant/company UI, zero public registration, zero customer impersonation.
   - `TENANT` (`/api/v1/tenant/auth/*`, `plantivo_api`, `__Host-plantivo-erp` / `plantivo_erp_sid` dev) isolates customer workspaces across white-label tenant subdomains/custom domains (`{tenant}.localhost`) and central organization login (`app.localhost`), including company-scoped employee identifiers (`identity.employee_identifiers`), cross-host `TENANT_HANDOFF` exchange, session-rotating multi-company switching, and subscription access enforcement.

2. **Database Schema Expansion & Bootstrap RLS (`0004`–`0008`):**
   - Additive Drizzle migrations `0004` through `0008` extend the PostgreSQL foundation cleanly to **43 tables**, **9 applied migrations**, **35 RLS-enabled tables**, **99 RLS policies**, **79 foreign keys**, and **203 runtime grants** while preserving migrations `0000`–`0003` and legacy `vats_*` databases untouched.
   - Pre-auth identity resolution runs exclusively through narrow `SECURITY DEFINER` PostgreSQL helpers guarded by `identity._assert_realm_caller()` rather than global user directory grants.

3. **Cryptography, Session, CSRF, MFA & Abuse Controls:**
   - **Argon2id Passphrases:** Minimum `19456` KiB memory (`19 MiB`), `2` iterations, `1` parallelism; `15`–`128` character passphrases supporting Unicode/spaces and password managers while locally filtering commonly compromised passphrases.
   - **Server-Side Sessions:** 256-bit CSPRNG opaque tokens stored as SHA-256 digests (`identity.sessions`), automatic rotation on MFA/reauth/password-change/company-switch, single-device and all-device revocation, cross-tab `BroadcastChannel` synchronization, and host-only cookies.
   - **Synchronizer CSRF & Origin Enforcement:** Realm-isolated pre-login (`plantivo_*_precsrf`) and session-bound HMAC CSRF tokens paired with explicit origin allowlists.
   - **TOTP MFA & Single-Use Recovery Codes:** Local QR code generation (`qrcode` + `otpauth`, AES-256-GCM encrypted secrets with `MFA_PREVIOUS_ENCRYPTION_KEYS` key rotation support, TOTP time-step replay guard), `10` single-use `XXXXX-XXXXX` recovery codes, mandatory Platform Console MFA, and configurable Tenant policy/role MFA.
   - **Persistent Rate Limiting & Outbox Dispatch:** PostgreSQL-backed restriction counters (`identity.login_restrictions`), non-consuming GET links for password recovery/invitations, encrypted `jobs.email_deliveries` cleared upon `pg-boss` `send-auth-email` worker delivery (Local JSON mailbox in host dev, Nodemailer SMTP / Mailpit in Docker & production).

4. **CLI Provisioning & UI Implementation:**
   - Restricted provisioning commands: `pnpm auth:bootstrap-platform-owner`, `pnpm auth:provision-tenant-admin`, and non-production `pnpm auth:seed:dev`.
   - Complete customer & console frontend routes across `apps/web` (`20/20` App Router build routes) and `apps/admin` (`16/16` App Router build routes), including `/login`, `/forgot-password`, `/reset-password`, `/activate-account`, `/auth/mfa/{setup,verify,recovery}`, `/select-organization`, `/select-company`, `/auth/handoff`, `/dashboard`, `/settings/{security,sessions,login-history}`, `/session-expired`, `/subscription-expired`, `/account-restricted`, and `/403`.

## Architecture & Flow Diagrams Index (14 Diagrams)

1. Diagram 1 — Auth Realm Separation ([auth-realm-separation.md](../architecture/auth-realm-separation.md))
2. Diagram 2 — Platform Console Login & Mandatory MFA ([apps-admin-console.md](../architecture/apps-admin-console.md))
3. Diagram 3 — Customer ERP Tenant-Specific Login ([multi-tenant-login-flow.md](../multi-tenancy/multi-tenant-login-flow.md))
4. Diagram 4 — Central Multi-Tenant Login & Organization Selection ([multi-tenant-login-flow.md](../multi-tenancy/multi-tenant-login-flow.md))
5. Diagram 5 — Multi-Company Selection & Session-Rotating Switch ([company-selection-and-switching.md](../multi-tenancy/company-selection-and-switching.md))
6. Diagram 6 — Cross-Host Navigation Handoff Protocol ([multi-tenant-login-flow.md](../multi-tenancy/multi-tenant-login-flow.md))
7. Diagram 7 — Password Reset Non-Consumption & Atomic Consume ([authentication.md](../security/authentication.md))
8. Diagram 8 — Account Invitation & First-Time Activation ([authentication.md](../security/authentication.md))
9. Diagram 9 — TOTP MFA Enrollment & Recovery Codes ([mfa-and-recovery.md](../security/mfa-and-recovery.md))
10. Diagram 10 — Server-Side Session Lifecycle & Rotation ([session-management.md](../security/session-management.md))
11. Diagram 11 — Synchronizer CSRF & Host-Only Cookie Security ([csrf-and-cookie-security.md](../security/csrf-and-cookie-security.md))
12. Diagram 12 — Subscription-Aware Security Screen Routing ([apps-web-auth-flows.md](../architecture/apps-web-auth-flows.md))
13. Diagram 13 — Phase 2 Database ER Diagram ([auth-schema-and-rls.md](../database/auth-schema-and-rls.md))
14. Diagram 14 — Asynchronous Email Dispatch (`pg-boss` + SMTP/Mailpit) ([email-and-smtp.md](../deployment/email-and-smtp.md))

## Intentionally Deferred to Phase 3 & Beyond

- **Phase 3:** Full Plantivo Console tenant onboarding wizard, subscription plan & billing administration, custom domain verification/TLS workflows, and authentication policy management UI.
- **Phase 4+:** Industrial ERP modules (CRM, Estimation, Quotations, Sales, Projects, Engineering/BOM/BOQ, MRP, Procurement, Inventory, Production, Quality, Dispatch/Erection, Finance, HRMS/Payroll, Customer/Vendor Portals).
