# Multi-Tenant Customer Login & Organization Selection Flows

Plantivo supports both **Experience A (Tenant-Specific Subdomain / Custom Domain Login)** and **Experience B (Central App Multi-Tenant Login)** without ever exposing tenant membership rosters prior to identity verification.

## Experience A — Tenant-Specific Login (`{tenant}.localhost` / Custom Domain)

1. The server resolves `req.effectiveHost` using `resolveTenantFromHost()`. Unknown, unverified, or inactive hostnames return an explicit unknown/unavailable domain error without falling back to any default tenant.
2. Verified public branding (`platform.tenant_branding`) is applied via validated CSS variables (`--plantivo-primary`, `--plantivo-secondary`, `--plantivo-accent`), never injecting untrusted HTML/JS.
3. Users can sign in using their **Verified Email** or **Company Employee ID** (the organization code input is hidden when already resolved from hostname). If an Employee ID collides across multiple companies inside the same tenant, `companyCode` disambiguates the target company.

## Diagram 3 — Customer ERP Tenant-Specific Login Flow

```mermaid
sequenceDiagram
    participant Browser as Browser (demo-manufacturing.localhost)
    participant API as Express API (/api/v1/tenant/auth)
    participant DB as PostgreSQL (plantivo_api)

    Browser->>API: GET /api/v1/public/branding
    API-->>Browser: Sanitized Tenant A Branding (Primary/Secondary/Accent Colors)
    Browser->>API: GET /api/v1/tenant/auth/csrf
    API-->>Browser: Pre-Login CSRF Token + plantivo_erp_precsrf
    Browser->>API: POST /login (email OR employeeCode + password)
    API->>DB: Resolve Identity inside Resolved Tenant + Check Restrictions
    API->>API: Argon2id Verify + Subscription/Membership/Status Checks
    alt MFA Required (Policy / Privileged Role / Enrolled)
        API-->>Browser: Step MFA_VERIFY / MFA_ENROLL (Short-Lived Challenge)
        Browser->>API: POST /mfa/verify or /mfa/confirm
    end
    alt Multiple Eligible Companies in Tenant
        API-->>Browser: Step SELECT_COMPANY (Challenge Token)
        Browser->>API: POST /select-company
    end
    API->>DB: Create Bound TENANT Session (tenant_id + active_company_id)
    API-->>Browser: Set plantivo_erp_sid + Redirect /dashboard
```

## Experience B — Central Login (`app.localhost`) & Cross-Host Transfer

On `app.localhost:3000/login`, users may sign in with either **Official Email + Password** or **Organization Code + Company Code + Employee ID + Password**. Multi-tenant identities first verify credentials before any eligible organizations are listed.

## Diagram 4 — Central App Login & Multi-Tenant Organization Selection Flow

```mermaid
flowchart TD
    CentralLogin["app.localhost:3000/login"] --> Method{"Login Method"}
    Method -->|"Verified Email + Password"| EmailLookup["Resolve Active Tenant Memberships Matching Credential"]
    Method -->|"Org + Company + Employee ID + Password"| EmpLookup["Resolve Exact Company-Scoped Employee Candidate"]
    EmailLookup --> MultiCheck{"More Than 1 Active Organization?"}
    EmpLookup --> SingleOrg["1 Eligible Tenant Resolved"]
    MultiCheck -->|"Yes"| OrgChal["Issue TENANT_SELECTION Challenge -> /select-organization"]
    MultiCheck -->|"No (1 Org)"| SingleOrg
    OrgChal --> SelectOrg["POST /select-organization (Re-evaluate Target Tenant Policy & MFA)"]
    SelectOrg --> NeedsHandoff{"Target Host Differs From app.localhost?"}
    SingleOrg --> NeedsHandoff
    NeedsHandoff -->|"Yes"| IssueHandoff["Create 60s Single-Use TENANT_HANDOFF Challenge"]
    NeedsHandoff -->|"No (Same Origin)"| IssueSession["Issue TENANT Session Cookie -> /dashboard"]
```

## Diagram 6 — Cross-Host Navigation Handoff Protocol

To preserve host-only cookie isolation (`no Domain attribute`, `__Host-` ready), selecting `demo-manufacturing.localhost` from `app.localhost` **never** writes a session token in query strings or copies session cookies across subdomains.

```mermaid
sequenceDiagram
    participant AppOrigin as app.localhost:3000
    participant API as Express API (/api/v1/tenant/auth)
    participant TargetOrigin as demo-manufacturing.localhost:3000/auth/handoff

    AppOrigin->>API: POST /select-organization or /select-company
    API-->>AppOrigin: AuthStep (redirectHostUrl, handoffToken)
    AppOrigin->>TargetOrigin: Full Navigation (#handoff=TOKEN in URL Fragment)
    Note over TargetOrigin: Fragment strips via history.replaceState before API call
    TargetOrigin->>API: GET /csrf (Issues target-host plantivo_erp_precsrf)
    TargetOrigin->>API: POST /handoff/exchange (handoffToken)
    API->>API: Verify target hostname == challenge.tenant_id host & Consume atomically
    API-->>TargetOrigin: Set Target Host Session Cookie + Redirect /dashboard
```
