# Organization Management & Client Directory

Platform operators search, inspect, edit, and administrate customer organizations through `/organizations`, `/organizations/[tenantId]`, `/organizations/[tenantId]/edit`, and `/client-administrators`.

## Implemented Capabilities

- **Server-Side Paginated Directory (`/organizations`):** Filters by organization status, subscription status, plan, industry, usage threshold, sort order, debounced search, column visibility toggle, CSV export, and non-destructive safeguards (bulk suspension is disabled).
- **10-Tab Organization Detail (`/organizations/[tenantId]`):** Overview, Companies (counts-only via `platform.get_tenant_company_metadata`), Administrators, Subscription, Modules, Usage & Limits, Domains, Branding, Security Summary (masked counts via `platform.get_tenant_security_summary`), and Activity History (`audit.platform_audit_logs`).
- **Metadata Edits (`/organizations/[tenantId]/edit`):** Protected by optimistic concurrency (`version`), updating display/legal names, industry, country, timezone, currency, language, and support contact info.
- **Client Administrators (`/client-administrators`):** Invite (`TENANT_INVITATION`), resend, revoke pending invitations, or suspend/reactivate individual tenant memberships without accessing customer passwords or MFA secrets.

## Diagram 6 — Client Administrator Invitation Flow

```mermaid
sequenceDiagram
    participant Console as Platform Operator
    participant API as Console API
    participant DB as "PostgreSQL (invite_tenant_administrator)"
    participant Worker as "pg-boss send-auth-email"
    participant ERP as "apps/web Activate Account"

    Console->>API: POST /tenants/:id/administrators/invite
    API->>DB: Verify Role/Tenant/Company + Create INVITED Membership & Token Digest
    DB-->>API: Encrypted Payload Row in jobs.email_deliveries
    API->>Worker: Enqueue send-auth-email Job
    Worker-->>ERP: Deliver Activation Link (/activate-account?token=...)
    ERP->>ERP: Client Sets Passphrase + Enrolls MFA -> ACTIVE Membership
```
