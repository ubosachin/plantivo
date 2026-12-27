# Security Foundation & Storage Isolation

Plantivo applies defense-in-depth controls across transport, API middleware, authorization, storage, and PostgreSQL roles.

## Controls Implemented in Phase 1

- **HTTP Hardening:** Helmet CSP/headers, strict CORS allowlist, 1 MiB JSON body limit, `express-rate-limit`, `X-Request-Id` correlation, trusted-proxy CIDR filtering.
- **Secret Hygiene:** Zod environment validation failing startup in production on missing/default secrets; Pino logger automatic redaction of passwords, tokens, and DB connection strings.
- **Platform vs Tenant Separation:** Separate UI (`apps/admin` vs `apps/web`), separate DB roles (`plantivo_platform_api` vs `plantivo_api`), separate memberships (`platform.platform_memberships` vs `identity.tenant_memberships`), separate audit logs.

## Diagram 4 — Platform vs Tenant Administration

```mermaid
flowchart LR
    PlatformOp["Platform Operator (apps/admin)"] -->|"plantivo_platform_api"| PlatformTables["platform.* & audit.platform_audit_logs"]
    PlatformOp -.->|"Blocked by Grants & Authorization"| BusinessTables["core.* / identity.company_memberships / audit.tenant_audit_logs"]
    TenantUser["Customer User (apps/web)"] -->|"plantivo_api (RLS)"| BusinessTables
    TenantUser -.->|"Blocked by Role & Principal Type"| PlatformTables
```

## Diagram 11 — File Storage Isolation

```mermaid
flowchart TD
    Upload["Storage Upload Request"] --> Validate["Validate MIME, Size, TenantId, CompanyId"]
    Validate --> KeyBuild["Generate Path: tenants/{tenantId}/companies/{companyId}/{category}/{uuid}-{name}"]
    KeyBuild --> Driver{"STORAGE_DRIVER"}
    Driver -->|local| LocalDisk["LocalTenantStorageAdapter (Path Containment + Mode 0600)"]
    Driver -->|s3| S3Bucket["S3TenantStorageAdapter (Private Bucket + Presigned URL)"]
    Download["Download Request"] --> Verify["Verify Ownership + HMAC Token / S3 Presign"]
    Verify -->|"Cross-Tenant or Tampered"| Deny["403 STORAGE_ACCESS_DENIED"]
    Verify -->|"Valid Ownership"| Stream["Short-Lived Authorized Download"]
```
