# Module Licensing & Entitlement Engine

Module licensing and user permissions are evaluated **independently**. Both checks must pass before a module operation executes.

## Diagram 7 — Subscription Entitlement Workflow

```mermaid
flowchart TD
    Check["requireModule(tenantId, moduleCode, principal, permission, scope)"] --> TenantStatus{"Tenant ACTIVE or TRIAL?"}
    TenantStatus -->|No| DenyTenant["Deny: TENANT_INACTIVE"]
    TenantStatus -->|Yes| SubMode{"Subscription Mode Eligible?"}
    SubMode -->|BLOCKED / EXPIRED non-core| DenySub["Deny: SUBSCRIPTION_BLOCKED"]
    SubMode -->|Eligible| FlagCheck{"Feature Flag Explicitly False?"}
    FlagCheck -->|Yes| DenyFlag["Deny: FEATURE_FLAG_DISABLED"]
    FlagCheck -->|No| Override{"Active tenant_entitlements Override?"}
    Override -->|DISABLE| DenyOverride["Deny: TENANT_OVERRIDE_DISABLE"]
    Override -->|ENABLE| AuthCheck
    Override -->|None| PlanCheck{"CORE or In plan_modules?"}
    PlanCheck -->|No| DenyPlan["Deny: MODULE_NOT_IN_PLAN"]
    PlanCheck -->|Yes| AuthCheck{"User Has Active Membership + Scoped Permission?"}
    AuthCheck -->|No| DenyAuth["Deny: UNAUTHORIZED (403)"]
    AuthCheck -->|Yes| Allow["Allow Execution"]
```
