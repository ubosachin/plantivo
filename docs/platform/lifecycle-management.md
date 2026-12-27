# Organization Lifecycle Management

Plantivo supports 5 deterministic tenant lifecycle states (`PROVISIONING`, `TRIAL`, `ACTIVE`, `SUSPENDED`, `ARCHIVED`) guarded by optimistic locking (`platform.tenants.version`) inside `platform.transition_tenant_lifecycle(...)` (`0010`). Permanent tenant deletion is deliberately prohibited.

## Valid State Transitions & Authorizations

- **`TRIAL -> ACTIVE`**: Activation upon commercial onboarding (`platform.tenants.update`, reason required).
- **`TRIAL | ACTIVE -> SUSPENDED`**: Administrative hold (`platform.tenants.suspend` + recent password reauthentication + exact organization display name typed confirmation + mandatory reason + optional reference code).
  - Revokes active `TENANT` sessions belonging strictly to the suspended tenant (`revocation_reason = 'TENANT_SUSPENDED'`) while leaving sessions and memberships in sibling tenants intact.
  - Preserves all tenant business records, subscription history, and usage logs.
  - Disallows normal customer workspace logins while restricting sessions to suspended workspace handling.
- **`SUSPENDED -> ACTIVE | TRIAL`**: Reactivation (`platform.tenants.reactivate` + recent reauth + mandatory reason). Restores prior eligible non-suspended status and re-evaluates current subscription access mode.
- **`TRIAL | ACTIVE | SUSPENDED -> ARCHIVED`**: Permanent read-only archival (`platform.tenants.archive` — **exclusively `PLATFORM_OWNER`** + recent reauth + exact organization display name confirmation + reason). Terminates tenant workspace access while retaining historical audit trails.

## Diagram 7 — Tenant Lifecycle State Machine

```mermaid
stateDiagram-v2
    [*] --> PROVISIONING: Wizard Starts
    PROVISIONING --> TRIAL: Provisioned on Trial
    PROVISIONING --> ACTIVE: Provisioned Active
    TRIAL --> ACTIVE: Promote to Active
    TRIAL --> SUSPENDED: Suspend (Reauth + Org Confirm + Reason)
    ACTIVE --> SUSPENDED: Suspend (Reauth + Org Confirm + Reason)
    SUSPENDED --> ACTIVE: Reactivate (Reauth + Reason)
    SUSPENDED --> TRIAL: Reactivate Prior Trial (Reauth + Reason)
    TRIAL --> ARCHIVED: Owner Archive
    ACTIVE --> ARCHIVED: Owner Archive
    SUSPENDED --> ARCHIVED: Owner Archive
```

## Diagram 8 — Optimistic Concurrency & Cross-Tenant Non-Destructive Suspension

```mermaid
flowchart TD
    Req["POST /api/v1/platform/tenants/:tenantId/suspend"] --> Lock["SELECT FOR UPDATE platform.tenants WHERE id = tenantId"]
    Lock --> VerMatch{"t.version == expectedVersion?"}
    VerMatch -->|No| R409["409 OPTIMISTIC_LOCK_CONFLICT"]
    VerMatch -->|Yes| UpdateTenant["SET status='SUSPENDED', version=version+1, suspended_by, suspension_reason"]
    UpdateTenant --> RevokeSess["Revoke TENANT Sessions WHERE tenant_id = tenantId ONLY"]
    RevokeSess --> SiblingSafe["Sibling Tenant Memberships & Sessions Untouched"]
    SiblingSafe --> Hist["Append tenant_status_history + platform_audit_logs"]
```
