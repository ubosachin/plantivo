# Organization Provisioning Workflow

Platform operators with `platform.tenants.create` and recent password reauthentication can onboard new customer workspaces via the 5-step wizard at `/organizations/new` or `POST /api/v1/platform/tenants/provision`.

## 5-Step Wizard Inputs

1. **Step 1 — Organization Details:** Display name, optional legal name, unique `tenantCode`, normalized `slug`, industry vertical, country, timezone, currency, preferred language, administrative contact email & phone.
2. **Step 2 — Workspace Configuration:** Live subdomain availability check (`GET /api/v1/platform/tenants/check-availability`), initial legal company (`companyName`, `companyCode`), initial status (`TRIAL` or `ACTIVE`). Custom domains are never auto-activated.
3. **Step 3 — Subscription Configuration:** Active plan & immutable plan version (`platform.plan_versions`), subscription start date, optional trial end date or period end date, read-only preview of included plan modules & usage limits (zero hardcoded prices or payment gateway collection).
4. **Step 4 — Initial Administrator:** Full name, official email, company-scoped employee identifier (`EMP-*`), and initial tenant role (`ADMIN` or `OWNER` where authorized); creates an encrypted `TENANT_INVITATION` rather than setting a permanent password.
5. **Step 5 — Review & Confirm:** Summary verification plus `ReauthModal` prompt when `REAUTHENTICATION_REQUIRED` is returned.

## Atomic Provisioning & Idempotency

- `ProvisioningService` generates or accepts a deterministic `idempotencyKey`, hashes the normalized request payload (`requestFingerprint`), and records `platform.provisioning_operations`.
- Retrying an identical request returns the existing `COMPLETED` provisioning summary without creating duplicate tenants, companies, or invitations. Submitting a different payload under a used key fails with `409 CONFLICT`.
- Inside PostgreSQL, `platform.provision_tenant_workspace(...)` atomically inserts `platform.tenants`, `core.companies`, `platform.tenant_domains`, `platform.tenant_branding`, `platform.subscriptions`, baseline `platform.usage_limits`, `identity.users` (or reuses existing email), `identity.tenant_memberships`, `identity.company_memberships`, `identity.employee_identifiers`, `identity.account_invitations`, `platform.tenant_status_history`, and `audit.platform_audit_logs`.
- After commit, `TENANT_INVITATION` email delivery is enqueued into `jobs.email_deliveries` and `pg-boss` `send-auth-email`. If email enqueueing fails post-commit, the organization stays provisioned and surfaces a resend action under `/client-administrators`.

## Diagram 6 — Idempotent Multi-Tenant Provisioning Sequence

```mermaid
sequenceDiagram
    participant Op as Platform Operator
    participant UI as Provisioning Wizard
    participant API as Express Console API
    participant DB as "PostgreSQL (provision_tenant_workspace)"
    participant Worker as "pg-boss send-auth-email"

    Op->>UI: Complete Steps 1-5 + Enter Idempotency Key
    UI->>API: POST /api/v1/platform/tenants/provision
    API->>API: Verify platform.tenants.create + Recent Reauth + CSRF
    API->>DB: Lock/Check platform.provisioning_operations
    alt Replay with Matching Fingerprint & COMPLETED
        DB-->>API: Existing Organization Summary
        API-->>UI: 200/201 Cached Provisioning Result
    else New Provisioning Key
        DB->>DB: Create Tenant, Company, Domain, Subscription, Usage Limits, Admin Invite
        DB->>DB: Insert tenant_status_history + platform_audit_logs + COMMIT
        API->>Worker: Enqueue Encrypted TENANT_INVITATION Outbox Job
        API-->>UI: 201 Created -> Navigate to /organizations/[tenantId]
    end
```
