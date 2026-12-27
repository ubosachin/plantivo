# Plantivo Console (`apps/admin`) Authentication Architecture

`apps/admin` (**Plantivo Console**) serves internal Plantivo platform operators (`PLATFORM_OWNER`, `PLATFORM_ADMIN`, `PLATFORM_SUPPORT`, `PLATFORM_BILLING`, `PLATFORM_AUDITOR`). Its UI uses a distinct `#0B1725` dark control-plane header (`inverted` logo contrast) so operators can immediately distinguish Console surfaces from white-labelled customer ERP portals.

## Implemented Console Routes

- **Public / Pre-Auth (`(auth)`):**
  - `/login` — Official email + passphrase sign-in only (zero tenant code fields, zero company selectors, zero public self-registration or demo credential hints)
  - `/forgot-password` — Platform operator password recovery request
  - `/reset-password` — Platform single-use token validation + passphrase update (preserves enrolled MFA)
  - `/activate-account` — Platform administrator invitation activation with mandatory TOTP enrollment
  - `/auth/mfa/setup`, `/auth/mfa/verify`, `/auth/mfa/recovery` — Mandatory TOTP QR enrollment, 6-digit verification, and 10 single-use recovery code onboarding/redemption
  - `/session-expired`, `/account-restricted`, `/403` — Session expiration, suspension, and authorization denial views
- **Protected (`(protected)`):**
  - `/dashboard` — Control-plane operator overview (`ConsoleFoundation` — Phase 3 multi-tenant tools remain cleanly deferred)
  - `/settings/security` — Passphrase change, mandatory TOTP replacement, recovery code regeneration (NO "Disable MFA" control rendered), recent platform security events
  - `/settings/sessions` — Active Console devices, revoke single/other/all sessions
  - `/settings/login-history` — Paginated UTC -> `APP_TIMEZONE` Console login attempt audit table

## Diagram 2 — Platform Console Login & Mandatory MFA Flow

```mermaid
flowchart TD
    Start["Operator opens admin.localhost:3001/login"] --> Csrf["GET /api/v1/platform/auth/csrf (plantivo_console_precsrf)"]
    Csrf --> Submit["POST /api/v1/platform/auth/login (Email + Passphrase)"]
    Submit --> LimitCheck{"Check Persistent ACCOUNT + NETWORK Restrictions"}
    LimitCheck -->|Restricted| Err429["429 AUTH_TEMPORARILY_RESTRICTED"]
    LimitCheck -->|Clear| IdentityCheck["identity.platform_lookup_auth_user + Argon2id Verify"]
    IdentityCheck -->|"Invalid Creds / Inactive / Non-Platform User"| GenericFail["Record Login Attempt + Generic 401/403 (No Enumeration)"]
    IdentityCheck -->|"Valid Active Platform Operator"| HasMfa{"Active PLATFORM TOTP Factor Exists?"}
    HasMfa -->|"No"| EnrollChal["Issue Short-Lived MFA_ENROLLMENT Challenge (5m TTL)"]
    EnrollChal --> MfaSetup["/auth/mfa/setup -> /mfa/setup & /mfa/confirm -> 10 Recovery Codes"]
    MfaSetup --> IssueSess["Create PLATFORM Session (MFA_VERIFIED) + Set Console Cookie"]
    HasMfa -->|"Yes"| VerifyChal["Issue Short-Lived MFA_LOGIN Challenge (5m TTL)"]
    VerifyChal --> MfaVerify["/auth/mfa/verify -> /mfa/verify OR /mfa/recovery/verify"]
    MfaVerify --> IssueSess
    IssueSess --> ConsoleDash["Redirect -> /dashboard (Console Control Plane)"]
```
