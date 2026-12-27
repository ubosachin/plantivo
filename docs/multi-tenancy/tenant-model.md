# Plantivo Multi-Tenant Hierarchy Model

Plantivo separates the **Platform Owner**, **Tenant (SaaS Customer Organization)**, **Legal Company**, and operational entities (**Branch**, **Plant**, **Warehouse**, **Department**), plus **Global Users** connected through explicit memberships.

## Diagram 2 — Tenant Hierarchy

```mermaid
flowchart TD
    Platform["PLANTIVO PLATFORM"] --> TenantA["Tenant A (e.g., Customer Organization)"]
    Platform --> TenantB["Tenant B (Independent Organization)"]
    TenantA --> Sub["Subscription & Entitlements"]
    TenantA --> Brand["Branding & Verified Domains"]
    TenantA --> Comp1["Legal Company A1"]
    TenantA --> Comp2["Legal Company A2"]
    Comp1 --> Br1["Branches"]
    Comp1 --> Pl1["Manufacturing Plants"]
    Comp1 --> Wh1["Warehouses"]
    Comp1 --> Dept1["Departments"]
    Comp1 --> Emp1["Employees & Scoped Assignments"]
```
