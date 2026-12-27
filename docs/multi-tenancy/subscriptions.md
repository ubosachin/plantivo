# Subscription Architecture

Subscriptions connect a **Tenant** to a specific immutable **Plan Version** (`platform.plan_versions`), preserving contractual entitlements for existing subscribers when plan templates evolve.

## Supported Subscription Statuses & Access Modes

| Subscription Status         | Tenant Status            | Access Mode          | Behavior                                                                                 |
| --------------------------- | ------------------------ | -------------------- | ---------------------------------------------------------------------------------------- |
| `ACTIVE` (within period)    | `ACTIVE`                 | `FULL`               | All licensed plan modules + enabled add-ons available subject to user RBAC.              |
| `TRIALING` (within trial)   | `TRIAL` / `ACTIVE`       | `TRIAL`              | Trial plan modules enabled.                                                              |
| `GRACE_PERIOD` / `PAST_DUE` | `ACTIVE`                 | `GRACE_READ_ONLY`    | Configurable grace policy; customer data remains intact.                                 |
| `EXPIRED`                   | `ACTIVE`                 | `EXPIRED_RESTRICTED` | Non-core business modules blocked; `CORE` remains accessible for controlled read/export. |
| `SUSPENDED` / `CANCELLED`   | `SUSPENDED` / `ARCHIVED` | `BLOCKED`            | Normal business operations blocked; zero automatic data deletion.                        |
