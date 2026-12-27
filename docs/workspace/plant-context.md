# Authorized Plant Context Selection

Within an active legal company (`core.companies`), organizations can operate one or multiple manufacturing facilities (`core.plants`). Plantivo tracks authorized plant context directly in PostgreSQL on `identity.sessions.active_plant_id` guarded by a composite foreign key `(tenant_id, active_company_id, active_plant_id) -> core.plants(tenant_id, company_id, id)`.

## Authorization Rules

- **Multi-Plant / Consolidated Users:** Users holding `COMPANY` or `TENANT` scope permissions (such as `TenantAdmin` or Company Admin) see `"All Plants"` plus all active company plants in the header **Plant Selector** and can switch via `POST /api/v1/tenant/workspace/select-plant`.
- **Single-Plant Restricted Operators:** Users assigned exclusively at `PLANT` scope (such as seeded `operator.a1@plantivo-dev.test` under `PL-A1`) have their sole authorized plant automatically attached at session login/switch, cannot select `"All Plants"` (`403 FORBIDDEN`), and cannot switch to unowned sibling plants (`PL-A1-N` or another company's plants).

## Diagram 8 — Plant Context Selection Flow

```mermaid
flowchart TD
    Auth["Company Context Active"] --> List["Inspect User Role Assignments & Scopes"]
    List --> Consolidated{"Holds TENANT or COMPANY Scope?"}
    Consolidated -->|Yes| ShowAll["Enable Plant Selector: All Plants + Authorized Company Plants"]
    Consolidated -->|No| Count{"Number of Active Plant Assignments"}
    Count -->|"Exactly 1"| LockSingle["Auto-Select & Lock Session to Sole Authorized Plant"]
    Count -->|"2+"| ShowSubset["Show Switcher Restricted Strictly to Assigned Plants"]
    ShowAll --> Post["POST /api/v1/tenant/workspace/select-plant Validates Membership & Company Ownership"]
    ShowSubset --> Post
    LockSingle --> Filter["Workspace Queries Filter & Stamp New Items with Plant Scope"]
    Post --> Filter
```
