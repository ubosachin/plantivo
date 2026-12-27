# Resource Usage & Quota Limit Monitoring

Plantivo monitors customer quota consumption (`MAX_USERS`, `MAX_COMPANIES`, `MAX_PLANTS`, `MAX_WAREHOUSES`, `STORAGE_BYTES`, `MONTHLY_API_CALLS`, `MONTHLY_EXPORTS`) under `/usage` and enforces limits atomically inside tenant creation/modification services.

## Non-Destructive Quota Overrides & Daily Snapshots

- **Override Control (`PUT /api/v1/platform/tenants/:tenantId/usage-limits/:resourceType`):** Requires `platform.usage.manage`, recent reauthentication, non-negative limit validation, and a mandatory reason. Setting `isUnlimited: true` stores sentinel `-1` consistently with Phase 1 quota resolution.
- **Over-Limit Preservation:** Setting a finite quota lower than current consumption never deletes customer companies, users, or files; instead status transitions to `OVER_LIMIT` (`LIMIT REACHED`), blocking only new resource additions above limit.
- **Historical Snapshots (`platform.usage_snapshots`):** Records daily consumption totals per tenant and resource so `/analytics` charts display verified database measurements.

## Diagram 9 — Usage Limit Enforcement & Alert Thresholds

```mermaid
flowchart TD
    LimitCalc["Combine Plan Version Limits + Tenant usage_limits Overrides"] --> CheckUnlim{"limit_value == -1?"}
    CheckUnlim -->|Yes| StatusUnlim["Status: UNLIMITED"]
    CheckUnlim -->|No| Compare["Compare Current Count/Usage Against Limit"]
    Compare -->|"< 80%"| Normal["Status: NORMAL"]
    Compare -->|">= Warning %"| Warn["Status: APPROACHING_LIMIT -> Deduped QUOTA_ALERT"]
    Compare -->|">= 100%"| Over["Status: LIMIT_REACHED / OVER_LIMIT (Block New Additions Non-Destructively)"]
```
