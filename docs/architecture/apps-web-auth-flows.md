# Customer ERP (`apps/web`) Authentication & Security UI Flows

`apps/web` implements the multi-tenant Customer ERP login, onboarding, organization/company selection, account security, session management, and subscription-gated error screens.

## Route Inventory

- **Pre-Auth & Recovery (`(auth)`):**
  - `/login` — White-label subdomain/custom-domain mode OR central `app.localhost` dual-tab mode (`Official Email` / `Org Code + Company Code + Employee ID`)
  - `/forgot-password`, `/reset-password` — Generic reset request + safe non-consuming GET link screen
  - `/activate-account` — Invitation verification, initial passphrase creation (or existing-account verification), optional/mandatory MFA enrollment
  - `/auth/mfa/setup`, `/auth/mfa/verify`, `/auth/mfa/recovery` — TOTP enrollment, 6-digit paste-enabled verification, and recovery code redemption
  - `/select-organization`, `/select-company` — Authenticated post-login organization/company selection
  - `/auth/handoff` — Cross-host single-use fragment token exchange (`POST /api/v1/tenant/auth/handoff/exchange`)
  - `/session-expired`, `/subscription-expired`, `/account-restricted`, `/403` — Dedicated security & licensing state views
- **Protected Workspace (`(protected)` wrapped by `CustomerProtectedShell`):**
  - `/dashboard` — Workspace overview showing active tenant, legal company, role badges, authentication assurance level, and licensed modules
  - `/settings/security` — Passphrase change, TOTP setup/replacement/conditional disable, recovery codes, recent security events
  - `/settings/sessions` — Device list with current badge, recent-auth ReauthModal prompt, single/other/all sign-out
  - `/settings/login-history` — TanStack Table view of sign-in attempts localized to tenant `defaultTimezone`

## Diagram 12 — Subscription-Aware Access & Security Screen Routing

```mermaid
flowchart TD
    AuthOk["Authenticated TENANT Session (GET /api/v1/tenant/auth/me)"] --> SubMode{"Evaluate Subscription Access Mode"}
    SubMode -->|"FULL (ACTIVE Subscription)"| FullUI["Render Dashboard + Licensed ERP Modules + Company Switcher"]
    SubMode -->|"TRIAL (TRIALING Subscription)"| TrialUI["Render Dashboard + Trial Badge + Trial Modules"]
    SubMode -->|"GRACE_READ_ONLY (GRACE_PERIOD)"| GraceUI["Render Dashboard + Grace Banner + Mutations Gated by Entitlements"]
    SubMode -->|"EXPIRED_RESTRICTED (EXPIRED)"| ExpiredGate["Redirect / Guard -> /subscription-expired (Data Preserved, Account Security Open)"]
    SubMode -->|"BLOCKED / SUSPENDED / ARCHIVED"| BlockedUI["403 TENANT_SUSPENDED / SUBSCRIPTION_SUSPENDED -> /account-restricted"]
    AuthOk -->|"SESSION_EXPIRED / SESSION_REVOKED (401)"| SessExp["Redirect -> /session-expired + Clear Query Cache"]
    AuthOk -->|"403 AUTHORIZATION_DENIED"| ForbiddenUI["Redirect -> /403"]
```
