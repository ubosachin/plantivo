# Authentication Workflows: Recovery & Account Activation

Plantivo prohibits unrestricted public self-registration across both realms. Every identity enters through explicit CLI bootstrap, administrator provisioning, or verified single-use invitations.

## Password Recovery (`PLATFORM` & `TENANT` Realms)

- **Generic Forgot Response:** `POST /forgot-password` always returns `"If an eligible account exists, password reset instructions will be sent to the registered email address."` after rate-limit checks — never revealing whether an email is registered or in which realm it resides.
- **No Unauthenticated Host-Header Spoofing:** Reset links are constructed solely from configured origins (`PLATFORM_ADMIN_URL`, `TENANT_APP_URL`, or DB-verified tenant hostnames), never arbitrary `Host` headers.
- **Token Hygiene:** Tokens are 256-bit CSPRNG opaque values; only SHA-256 hashes live in `identity.password_reset_tokens` with a `15m` default TTL (`PASSWORD_RESET_TTL_MINUTES`), and requesting a new token invalidates prior unused tokens in the same realm.
- **Preservation of MFA:** Completing a password reset revokes all active sessions and pending challenges in that realm while strictly preserving enrolled TOTP factors (`identity.mfa_factors`).

## Diagram 7 — Password Reset Non-Consumption on GET + Atomic Consumption

```mermaid
sequenceDiagram
    participant User as User Browser
    participant API as Express API (/forgot-password & /reset-password)
    participant Worker as pg-boss Mailer Worker
    participant DB as PostgreSQL (identity.password_reset_tokens)

    User->>API: POST /forgot-password (email + CSRF)
    API->>DB: Invalidate prior tokens + Insert hashed 15m token
    API->>Worker: Enqueue PASSWORD_RESET email job
    API-->>User: 200 Generic Confirmation
    Worker-->>User: Email with /reset-password?token=...
    User->>API: GET /reset-password?token=... (Page Load / Reload / Scanner Prefetch)
    Note over User,API: Token is NEVER consumed on GET requests
    User->>API: POST /reset-password (token + new 15+ char passphrase + CSRF)
    API->>DB: Atomic UPDATE ... WHERE consumed_at IS NULL AND expires_at > now()
    API->>DB: Update user_credentials (+credential_version) & Revoke Realm Sessions (Preserve MFA)
    API->>Worker: Enqueue PASSWORD_CHANGED security notice
    API-->>User: 200 Password Reset Complete -> Redirect /login
```

## Account Invitation & Activation

## Diagram 8 — Account Invitation & First-Time Activation Sequence

```mermaid
sequenceDiagram
    participant Admin as Administrator / CLI Provisioner
    participant DB as PostgreSQL (identity.account_invitations)
    participant Worker as pg-boss Mailer Worker
    participant Invitee as Invited User (/activate-account)
    participant API as POST /invitations/verify & /invitations/accept

    Admin->>DB: Create Pending Membership + Realm-Bound 24h Invitation Hash
    Admin->>Worker: Queue PLATFORM_INVITATION or TENANT_INVITATION
    Worker-->>Invitee: Deliver /activate-account?token=...
    Invitee->>API: POST /invitations/verify (Inspect Safe Context Without Consuming)
    API-->>Invitee: Target Realm, Org/Company Summary, hasExistingCredential, requiresMfa
    Invitee->>API: POST /invitations/accept (Set New Passphrase OR Verify Existing Credentials)
    API->>DB: Atomic Activate User + Membership + Credential + Mark Invitation Accepted
    alt MFA Mandatory (Platform Realm or Privileged Tenant Role)
        API-->>Invitee: Step MFA_ENROLL (Short-Lived Challenge -> /auth/mfa/setup)
    else Standard Tenant User
        API-->>Invitee: Step AUTHENTICATED or Redirect /login
    end
```
