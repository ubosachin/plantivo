# Licensing, Modules, Dependencies & Quotas

Plantivo separates contractual plan licensing (`platform.plans` / `platform.plan_versions` / `platform.plan_modules`), per-tenant subscriptions (`platform.subscriptions`), per-tenant module overrides (`platform.tenant_entitlements`), module prerequisites (`platform.module_dependencies`), and quota enforcement (`platform.usage_limits` + `platform.usage_snapshots`).

## Subscription & Entitlement Governance

- **Plans & Immutable Versions:** Plans (`STARTER`, `PROFESSIONAL`, `ENTERPRISE`, `CUSTOM`) publish immutable `plan_versions`. Updating a plan catalog configuration later creates a new version without silently changing active contractual entitlements on existing customers.
- **Assigning Plans (`POST /api/v1/platform/tenants/:tenantId/subscription/assign`):** Authorized for `PLATFORM_OWNER` and `PLATFORM_BILLING` with recent password reauthentication. Validates valid date windows (`startsAt`, `trialEndsAt`, `currentPeriodStart`, `currentPeriodEnd`), appends a subscription assignment audit record, and updates `platform.subscriptions` without collecting payment details or fabricating pricing.
- **Module Catalog (`CORE` vs Registered Future Metadata):**
  - Core platform foundation (`CORE`) runs in production (`implementationState: AVAILABLE`).
  - Future modules (`CRM`, `ESTIMATION`, `QUOTATIONS`, `SALES`, `PROJECTS`, `ENGINEERING`, `BOM`, `BOQ`, `MRP`, `PROCUREMENT`, `INVENTORY`, `PRODUCTION`, `QUALITY`, `MAINTENANCE`, `DISPATCH`, `ERECTION`, `CONTRACTORS`, `FINANCE`, `HRMS`, `PAYROLL`, `DOCUMENTS`, `REPORTS`, `CUSTOMER_PORTAL`, `VENDOR_PORTAL`, `AUTOMATION`, `AI_ASSISTANT`) remain explicitly flagged as `REGISTERED` metadata in Phase 3 without claiming ERP domain UI completion.
- **Dependency-Aware Overrides (`platform.module_dependencies`):** Enabling a module such as `PRODUCTION` checks mandatory prerequisites (`INVENTORY`, `BOM`). If any mandatory prerequisite lacks effective tenant access, `409 MISSING_MODULE_DEPENDENCIES` returns the missing modules unless `enableMissingDependencies: true` is submitted—in which case the backend atomically enables mandatory dependencies and returns `enabledDependencies` for transparency.

## Usage Limits & Daily Snapshots

- Configurable resource dimensions (`UsageResourceType`): `MAX_USERS`, `MAX_COMPANIES`, `MAX_PLANTS`, `MAX_WAREHOUSES`, `STORAGE_BYTES`, `MONTHLY_API_CALLS`, `MONTHLY_EXPORTS`.
- Explicit `isUnlimited: true` stores sentinel `-1` (`null` UI numeric override) consistently with Phase 1 semantics.
- Overrides (`PUT /api/v1/platform/tenants/:tenantId/usage-limits/:resourceType`) require `platform.usage.manage`, recent reauthentication, non-negative limit validation, and a mandatory reason.
- Daily `platform.usage_snapshots` preserve historical utilization measurements so `/analytics` charts display recorded metrics instead of synthesized series.

## Diagram 9 — Effective Module Resolution & Dependency Check

```mermaid
flowchart TD
    PlanMod["Plan Version Modules (platform.plan_modules)"] --> Merge["Evaluate Tenant Entitlements Override (ENABLE / DISABLE, Valid Window)"]
    Override["platform.tenant_entitlements"] --> Merge
    Merge --> CheckReq{"Enabling Module with Mandatory Dependencies?"}
    CheckReq -->|No| Commit["Persist Entitlement Override + Audit Event"]
    CheckReq -->|Yes| HasDeps{"All Mandatory Deps Effective?"}
    HasDeps -->|Yes| Commit
    HasDeps -->|No| AutoFlag{"enableMissingDependencies == true?"}
    AutoFlag -->|No| Err409["409 MISSING_MODULE_DEPENDENCIES"]
    AutoFlag -->|Yes| EnableDeps["Enable Missing Mandatory Deps + Target Module Atomically"]
```

## Diagram 10 — Plan Versioning & Usage Quota Governance

```mermaid
flowchart LR
    Plan["Plan Catalog (Starter / Pro / Enterprise)"] --> Ver["Immutable Plan Version"]
    Ver --> Sub["Tenant Subscription Assignment"]
    Ver --> Defaults["Default Resource Limits"]
    Defaults --> Override["Tenant Usage Override (Or Unlimited = -1)"]
    Override --> Measure["Current Counts + usage_records"]
    Measure --> Threshold{"Utilization >= Configured Warning %?"}
    Threshold -->|Yes| Alert["pg-boss Sweep Creates Deduped QUOTA_ALERT"]
```
