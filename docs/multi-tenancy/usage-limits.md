# Usage Limits & Resource Quotas

## Supported Quotas (`platform.usage_limits` & `platform.usage_records`)

- `MAX_USERS` (`COUNT`)
- `MAX_COMPANIES` (`COUNT`)
- `MAX_PLANTS` (`COUNT`)
- `MAX_WAREHOUSES` (`COUNT`)
- `STORAGE_BYTES` (`BYTES`)
- `MONTHLY_API_CALLS` (`REQUESTS`)
- `MONTHLY_EXPORTS` (`EXPORTS`)

## Unlimited Value Semantics

- A limit row with `is_unlimited = true` and `limit_value IS NULL` permits unrestricted growth.
- Tenant-specific rows in `platform.usage_limits` override `plan_version_id` defaults.

## Concurrency & Plan Changes

- **Concurrency Safety:** `consumeUsageQuotaAtomic` acquires a PostgreSQL transaction-scoped advisory lock (`pg_advisory_xact_lock`) keyed by `(tenantId, resourceType, measurementPeriod)` plus `FOR UPDATE` row locking so parallel requests cannot exceed a quota.
- **Upgrades:** Higher limits take effect immediately upon plan version switch or tenant override update.
- **Downgrades:** Existing usage exceeding a newly reduced limit is NEVER auto-deleted; new creations above the reduced limit are blocked until usage drops or the limit increases.
