# Tenant & Company Isolation (PostgreSQL Row-Level Security)

Tenant and company boundaries are enforced inside PostgreSQL using `ENABLE ROW LEVEL SECURITY` + `FORCE ROW LEVEL SECURITY` on runtime connections (`plantivo_api`, `plantivo_worker`).

## Diagram 8 — Database RLS Architecture

```mermaid
flowchart LR
    Request["API / Worker Operation"] --> Tx["withTenantTransaction(pool, context)"]
    Tx --> Checkout["Checkout Single PoolClient + BEGIN"]
    Checkout --> SetConfig["SELECT set_config('app.current_tenant_id', $1, true) ..."]
    SetConfig --> Policy{"PostgreSQL RLS Policy"}
    Policy -->|"tenant_id = core.current_tenant_id()"| Rows["Authorized Tenant / Company Rows"]
    Policy -->|"Missing or Mismatched Context"| FailClosed["Fail Closed (0 Rows / Error 42501)"]
    Tx --> Reset["COMMIT / ROLLBACK + Reset GUCs + Release Client"]
```

## Connection Pooling Safety

1. Every query inside a tenant-scoped operation runs on the **exact same `PoolClient`**.
2. Context GUCs use `is_local = true` (`SET LOCAL`) and are explicitly cleared in `finally` before returning the client to `pg.Pool`.
3. Missing or malformed UUID values cause `core.current_tenant_id()` to return `NULL`, failing closed on every `SELECT`, `INSERT`, `UPDATE`, and `DELETE`.
