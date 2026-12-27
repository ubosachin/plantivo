# Authentication Database Schema & Bootstrap RLS Architecture

Phase 2 extends the `identity` and `jobs` schemas via additive Drizzle SQL migrations `0004`–`0008` without altering migrations `0000`–`0003`.

## Phase 2 Tables & Isolation Policy

| Table                                | Classification                    | Realm Isolation & Constraints                                                                                                                                                           |
| ------------------------------------ | --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `identity.user_credentials`          | Global Identity + Realm Scoped    | Unique `(user_id, authentication_realm)`, `credential_version >= 1`, encrypted/hashed server-side only                                                                                  |
| `identity.employee_identifiers`      | Company-Scoped (RLS)              | Composite FKs to `(tenant_id, company_id)` & `company_memberships`; unique `(company_id, normalized_employee_code)`                                                                     |
| `identity.sessions`                  | User + Realm Scoped               | `chk_identity_sessions_realm_scope` enforces Platform (`tenant_id IS NULL`) vs Tenant (`tenant_id NOT NULL`); unique `session_token_hash`                                               |
| `identity.authentication_challenges` | Pre-Auth Scoped                   | Short-lived challenges (`MFA_LOGIN`, `MFA_ENROLLMENT`, `TENANT_SELECTION`, `COMPANY_SELECTION`, `REAUTHENTICATION`, `ACCOUNT_ACTIVATION`, `PASSWORD_CHANGE_REQUIRED`, `TENANT_HANDOFF`) |
| `identity.login_attempts`            | Audit / Security                  | Append-style login history (`success`, `failure`, `restricted`) with masked network reference; cleanup via `jobs.cleanup_expired_auth_artifacts()`                                      |
| `identity.login_restrictions`        | Operational Security              | Persistent failure counters keyed by HMAC `scope_key_hash` across `ACCOUNT`, `MFA`, `PASSWORD_RESET`, `INVITATION`, `REAUTHENTICATION`, `NETWORK`                                       |
| `identity.password_reset_tokens`     | Realm Scoped Recovery             | Unique `token_hash`, single-use `consumed_at`, realm constraint                                                                                                                         |
| `identity.account_invitations`       | Realm / Membership Scoped         | `chk_identity_invitations_realm_binding` enforces exact binding to Platform or Tenant/Company membership                                                                                |
| `identity.mfa_factors`               | User + Realm Scoped               | Partial unique index (`status = 'ACTIVE'`), encrypted secret + `encryption_key_version`, `last_accepted_time_step`                                                                      |
| `identity.mfa_recovery_codes`        | User + Realm Scoped               | Single-use `consumed_at` timestamp, SHA-256 hashed codes                                                                                                                                |
| `identity.security_events`           | User + Realm Scoped (RLS)         | Auth lifecycle audit trail; RLS scopes reads to `app.current_user_id` or `app.current_tenant_id`                                                                                        |
| `identity.authentication_policies`   | Platform + Tenant Policy          | Partial unique indexes for `PLATFORM` baseline (`tenant_id IS NULL`) and per-tenant overrides                                                                                           |
| `jobs.email_deliveries`              | Operational Worker + RLS (`0007`) | AES-256-GCM `encrypted_payload` cleared after send; `p_email_deliveries_api_select` RLS policy on `plantivo_api`                                                                        |

## Restricted Authentication Bootstrap Helpers (`0005` & `0008`)

Before `app.current_tenant_id` or `app.current_user_id` is established, `plantivo_api` and `plantivo_platform_api` lack global table scans on `identity.users` or `identity.sessions`. Instead, narrow `SECURITY DEFINER` helpers (guarded by `identity._assert_realm_caller(expected_realm)` verifying `session_user`) perform exact hashed lookups only:

- **Platform (`plantivo_platform_api`):** `platform_lookup_auth_user`, `platform_lookup_session`, `platform_lookup_challenge`, `platform_consume_challenge`, `platform_create_reset_token`, `platform_lookup_reset_token`, `platform_consume_reset_token`, `platform_lookup_invitation`, `platform_accept_invitation`.
- **Tenant (`plantivo_api`):** `tenant_resolve_org_by_code`, `tenant_lookup_user_by_email`, `tenant_lookup_employee`, `tenant_list_user_memberships`, `tenant_list_user_companies`, `tenant_lookup_session`, `tenant_lookup_challenge`, `tenant_consume_challenge`, `tenant_create_reset_token`, `tenant_lookup_reset_token`, `tenant_consume_reset_token`, `tenant_lookup_invitation`, `tenant_accept_invitation`.
- **Shared Security Controls:** `revoke_sessions_in_realm`, `check_login_restriction`, `record_login_failure`, `clear_login_restriction`, `increment_challenge_attempt`, and `jobs.cleanup_expired_auth_artifacts`.
- Once verified, queries run under `withTenantTransaction` (`TENANT`) or `withUserTransaction` (`PLATFORM` / user-scoped queries using `app.current_user_id`).

## Diagram 13 — Phase 2 Database ER Diagram

```mermaid
erDiagram
    USERS ||--o{ USER_CREDENTIALS : "realm_password"
    USERS ||--o{ SESSIONS : "realm_sessions"
    USERS ||--o{ AUTHENTICATION_CHALLENGES : "pre_auth"
    USERS ||--o{ MFA_FACTORS : "encrypted_totp"
    USERS ||--o{ MFA_RECOVERY_CODES : "backup_codes"
    USERS ||--o{ PASSWORD_RESET_TOKENS : "reset"
    USERS ||--o{ ACCOUNT_INVITATIONS : "invited"
    USERS ||--o{ SECURITY_EVENTS : "events"
    USERS ||--o{ LOGIN_ATTEMPTS : "history"
    TENANTS ||--o{ SESSIONS : "tenant_bound"
    TENANTS ||--o| AUTHENTICATION_POLICIES : "mfa_and_timeouts"
    COMPANIES ||--o{ SESSIONS : "active_company"
    COMPANY_MEMBERSHIPS ||--|| EMPLOYEE_IDENTIFIERS : "company_emp_code"
    PLATFORM_MEMBERSHIPS ||--o{ SESSIONS : "console_scope"
    TENANTS ||--o{ EMAIL_DELIVERIES : "encrypted_outbox"
```
