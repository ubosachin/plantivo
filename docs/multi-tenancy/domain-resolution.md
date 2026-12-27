# Tenant Domain Resolution

Host-based tenant resolution maps incoming HTTP hostnames to verified tenants while safeguarding platform hostnames and preventing subdomain squatting or spoofing.

## Diagram 5 — Tenant Resolution Workflow

```mermaid
flowchart TD
    Req["Incoming HTTP Request"] --> TrustCheck{"Remote IP in TRUSTED_PROXY_CIDRS?"}
    TrustCheck -->|Yes| FwdHost["Read X-Forwarded-Host or Host"]
    TrustCheck -->|No| DirectHost["Read Host Only"]
    FwdHost --> Normalize["Normalize & Strip Port"]
    DirectHost --> Normalize
    Normalize --> Classify{"Classify Hostname"}
    Classify -->|"admin.* / api.* / app.* / reserved"| Platform["Platform Host (No Tenant)"]
    Classify -->|"Tenant Subdomain / Custom Domain"| DbResolve["platform.resolve_tenant_by_hostname()"]
    DbResolve --> Verified{"Verified Domain & Non-Archived Tenant?"}
    Verified -->|No| Unknown["Reject / Fallback (UNKNOWN_HOST / UNVERIFIED_DOMAIN)"]
    Verified -->|Yes| ActiveCheck{"Tenant ACTIVE or TRIAL?"}
    ActiveCheck -->|No| Blocked["INACTIVE_TENANT"]
    ActiveCheck -->|Yes| Resolved["Resolved TenantContext"]
```

## Reserved Subdomains

`admin`, `api`, `app`, `www`, `mail`, `support`, `billing`, `status`, `docs`, `assets`, `cdn`, `auth`.
