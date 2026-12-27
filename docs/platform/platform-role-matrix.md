# Platform Role Matrix & Authorization Model

Plantivo Console enforces a fixed 5-role, 34-permission matrix (`PLATFORM_ROLE_PERMISSIONS` in [packages/authorization/src/index.ts](file:///Users/sachin/Desktop/Plantivo/packages/authorization/src/index.ts) and [authorization.ts](file:///Users/sachin/Desktop/Plantivo/packages/contracts/src/authorization.ts)) with mandatory TOTP MFA (`mfaEnabled === true`), deny-by-default route guards (`requireConsolePermission`), and recent password reauthentication (`REAUTHENTICATION_REQUIRED`) on 21 sensitive operations.

## Diagram 2 — Platform Role Hierarchy

```mermaid
flowchart TD
    Owner["PLATFORM_OWNER (All 34 Permissions)"] --> Admin["PLATFORM_ADMIN (29 Permissions: Org Ops, Modules, Usage, Domains, Job Retry)"]
    Owner --> Billing["PLATFORM_BILLING (11 Permissions: Subscriptions, Plan Assignment, Usage, Reports Export)"]
    Owner --> Support["PLATFORM_SUPPORT (11 Permissions: Read Orgs/Domains/Health, Resend Invites)"]
    Owner --> Auditor["PLATFORM_AUDITOR (16 Read-Only Permissions: Audit, Security, Health, Reports Preview)"]
```

## Diagram 3 — Platform Authorization Flow

```mermaid
flowchart TD
    Req["Request to /api/v1/platform/*"] --> Auth["Verify PLATFORM Cookie + Active Membership"]
    Auth --> MFA{"mfaEnabled === true?"}
    MFA -->|No| RejectMfa["403 PLATFORM_MFA_REQUIRED"]
    MFA -->|Yes| Perm{"Permission In Caller Role?"}
    Perm -->|No| RejectPerm["403 FORBIDDEN"]
    Perm -->|Yes| Sensitive{"requireReauth Route?"}
    Sensitive -->|No| Run["Execute Query + Audit Log"]
    Sensitive -->|Yes| Fresh{"hasRecentPlatformReauthentication?"}
    Fresh -->|No| RejectReauth["403 REAUTHENTICATION_REQUIRED"]
    Fresh -->|Yes| Run
```

See [rbac-matrix.md](file:///Users/sachin/Desktop/Plantivo/docs/platform/rbac-matrix.md) for the complete 34-permission breakdown.
