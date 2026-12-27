# Module Licensing, Entitlements & Subscriptions

Plantivo separates contractual plan assignment (`/subscriptions`), authoritative ERP module registration (`/modules`, `/modules/[moduleId]`), and per-tenant entitlement overrides (`/entitlements`).

## Key Capabilities

- **Module Registry (`27` Modules):** Distinguishes `CORE` (`AVAILABLE`) from unimplemented Phase 4+ domain modules (`REGISTERED` metadata only).
- **Dependency-Validated Overrides (`platform.module_dependencies`):** Disabling `CORE` is rejected (`400`). Enabling dependent modules (such as `PRODUCTION` requiring `INVENTORY` and `BOM`) enforces mandatory prerequisites unless `enableMissingDependencies: true` is passed to enable prerequisites atomically.
- **Versioned Subscriptions:** Assigns approved `platform.plan_versions` (`STARTER`, `PROFESSIONAL`, `ENTERPRISE`, `CUSTOM`) without fabrications of MRR, ARR, invoices, or payment gateway collection.

## Diagram 7 — Module Entitlement Management

```mermaid
flowchart TD
    Override["POST /tenants/:id/entitlements"] --> CoreCheck{"Target Module == CORE && DISABLE?"}
    CoreCheck -->|Yes| RejectCore["400 CORE Cannot Be Disabled"]
    CoreCheck -->|No| DepCheck{"Mandatory Dependencies Missing?"}
    DepCheck -->|No| Save["Save Entitlement + Audit Event"]
    DepCheck -->|Yes| Auto{"enableMissingDependencies == true?"}
    Auto -->|No| ErrDep["400/409 Missing Required Dependencies"]
    Auto -->|Yes| SaveAll["Atomically Enable Missing Deps + Target Module"]
```

## Diagram 8 — Subscription Assignment Flow

```mermaid
flowchart LR
    Select["Select Tenant & Approved Plan Version"] --> Reauth["Verify platform.subscriptions.assign + Reauth"]
    Reauth --> Diff["Preview Plan Module & Quota Differences"]
    Diff --> Tx["Update platform.subscriptions + Audit Reason & Dates"]
    Tx --> Reflect["Effective Entitlements Re-Evaluated on Tenant Requests"]
```
