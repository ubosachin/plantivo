# Tenant Lifecycle Management

Tenant workspace status transitions are executed non-destructively via `platform.transition_tenant_lifecycle(...)` with optimistic locking (`platform.tenants.version`) and mandatory administrative reasoning.

## Supported States & Rules

- **`PROVISIONING -> TRIAL | ACTIVE`**: Initial onboarding states.
- **`TRIAL -> ACTIVE`**: Commercial activation (`platform.tenants.update`).
- **`TRIAL | ACTIVE -> SUSPENDED`**: Requires `platform.tenants.suspend`, recent password reauthentication, typed confirmation matching the exact organization display name, and a mandatory reason. Terminates `TENANT` sessions **only** for the target `tenant_id` (`TENANT_SUSPENDED`) without modifying sibling tenant memberships.
- **`SUSPENDED -> TRIAL | ACTIVE`**: Reactivation (`platform.tenants.reactivate` + recent reauthentication + reason) restores non-suspended workspace eligibility under active subscription constraints.
- **`TRIAL | ACTIVE | SUSPENDED -> ARCHIVED`**: Reserved exclusively for `PLATFORM_OWNER` (`platform.tenants.archive` + recent reauthentication + org name confirmation + reason). Blocks future sign-ins while retaining records and audit history indefinitely.

## Diagram 5 — Organization Lifecycle State Transitions

```mermaid
stateDiagram-v2
    [*] --> PROVISIONING
    PROVISIONING --> TRIAL
    PROVISIONING --> ACTIVE
    TRIAL --> ACTIVE
    TRIAL --> SUSPENDED: Suspend (Org Confirm + Reason + Reauth)
    ACTIVE --> SUSPENDED: Suspend (Org Confirm + Reason + Reauth)
    SUSPENDED --> ACTIVE: Reactivate (Reason + Reauth)
    SUSPENDED --> TRIAL: Reactivate Prior Trial (Reason + Reauth)
    TRIAL --> ARCHIVED: Owner Archive
    ACTIVE --> ARCHIVED: Owner Archive
    SUSPENDED --> ARCHIVED: Owner Archive
```
