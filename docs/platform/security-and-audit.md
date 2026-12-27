# Platform Security Centre, Reauthentication & Audit Governance

Every Console action is governed by defense-in-depth enforcement across browser UI, Express API middleware, PostgreSQL role isolation, and append-only audit logs.

## Control-Plane Security Controls

- **Mandatory MFA:** `PLATFORM` realm operators must verify a TOTP factor at sign-in (`mfaEnabled === true`). Phase 2's restriction against disabling MFA in Console Security Settings remains strictly intact.
- **Recent Password Reauthentication (`ReauthModal`):** 21 privileged write endpoints—tenant provisioning, suspend, reactivate, archive, subscription assignment, entitlement mutations, quota overrides, custom domain management, client/platform staff invitations, status changes, role updates, remote session revocation, and global settings updates—verify `hasRecentPlatformReauthentication(principal, policy.reauthMinutes)` and return HTTP `403 REAUTHENTICATION_REQUIRED` when stale.
- **Cross-Operator Remote Session Revocation (`/security`):** Operators with `platform.sessions.revoke` (`PLATFORM_OWNER`) + recent reauthentication can terminate another operator's active `PLATFORM` session via `platform.revoke_platform_session_admin(uuid)` and audit log `PLATFORM_SESSION_REVOKED`.
- **Safe Audit Trail & CSV Export (`/audit-logs`):**
  - Reads append-only `audit.platform_audit_logs` filtered by tenant, actor, action, outcome, date range, and `request_id`.
  - Metadata passes through `sanitizeAuditMetadata()` to redact secrets, tokens, hashes, TOTP seeds, and recovery codes.
  - CSV exports sanitize spreadsheet formula-injection characters (`=`, `+`, `-`, `@`, tab, CR).
- **Security Summary Isolation (`0013`):** Console security aggregates (including active temporary `identity.login_restrictions` counts) execute via `platform.get_platform_security_summary()` (`SECURITY DEFINER`) rather than granting broad table reads on `identity.login_restrictions`.

## Diagram 11 — Recent Password Reauthentication Sequence

```mermaid
sequenceDiagram
    participant Op as Console Operator
    participant UI as "Console UI (ReauthProvider)"
    participant API as Express Console API
    participant AuthApi as "/api/v1/platform/auth/reauthenticate"

    Op->>UI: Click Sensitive Action (e.g., Suspend Organization)
    UI->>API: POST /api/v1/platform/tenants/:id/suspend
    API-->>UI: 403 REAUTHENTICATION_REQUIRED
    UI->>Op: Open ReauthModal (Enter Current Passphrase)
    Op->>UI: Submit Passphrase
    UI->>AuthApi: POST Reauthenticate (Argon2id Verify)
    AuthApi-->>UI: 200 Fresh last_reauthenticated_at Timestamp
    UI->>API: Retry POST /api/v1/platform/tenants/:id/suspend
    API-->>UI: 200 Organization Suspended + Audit Event Recorded
```

## Diagram 12 — Platform Security Isolation vs Customer Business Data

```mermaid
flowchart LR
    PlatformApi["plantivo_platform_api Role"] --> Allowed["Allowed: platform.*, audit.platform_audit_logs, Security Procs, Scoped Invite Outbox"]
    PlatformApi -.->|"Blocked by Role & RLS"| Denied["Denied: core.companies/plants/warehouses Direct Scans, Customer Ledgers, Passwords, MFA Secrets"]
    AdminUI["apps/admin Console UI"] -.->|"Strictly Prohibited"| NoImp["Zero Customer Impersonation Routes"]
```
