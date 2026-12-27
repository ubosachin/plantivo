# Server-Side PostgreSQL Session Management

Plantivo deliberately rejects stateless JWT authentication in favor of PostgreSQL-backed opaque server-side sessions (`identity.sessions`), guaranteeing instant server-side revocation, concurrent device visibility, and deterministic idle/absolute timeout enforcement.

## Session Configuration Defaults

| Setting              | `PLATFORM` Realm                                        | `TENANT` Realm                                          | Env Var Overrides                                                  |
| -------------------- | ------------------------------------------------------- | ------------------------------------------------------- | ------------------------------------------------------------------ |
| **Token Entropy**    | 256-bit CSPRNG opaque (`sha256Hex` digest stored in DB) | 256-bit CSPRNG opaque (`sha256Hex` digest stored in DB) | Fixed cryptographic baseline                                       |
| **Idle Timeout**     | `15` minutes (sliding on active requests)               | `30` minutes (sliding on active requests)               | `PLATFORM_SESSION_IDLE_MINUTES`, `TENANT_SESSION_IDLE_MINUTES`     |
| **Absolute Timeout** | `8` hours                                               | `12` hours                                              | `PLATFORM_SESSION_ABSOLUTE_HOURS`, `TENANT_SESSION_ABSOLUTE_HOURS` |
| **Reauth Window**    | `5` minutes                                             | `10` minutes                                            | `PLATFORM_REAUTH_MINUTES`, `TENANT_REAUTH_MINUTES`                 |
| **Challenge TTL**    | `5` minutes                                             | `5` minutes (`60s` for `TENANT_HANDOFF`)                | `AUTH_CHALLENGE_TTL_MINUTES`                                       |

## Session Rotation & Revocation Triggers

- **Rotated (`rotateSessionInTx`):** MFA completion, sensitive reauthentication (`POST /reauthenticate`), authenticated password changes (`POST /change-password`), MFA replacement, and tenant company switches (`POST /switch-company`).
- **Revoked Immediately:** Single device revocation (`DELETE /sessions/:sessionId`), other-device logout (`POST /sessions/revoke-others`), logout (`POST /logout`), all-device logout (`POST /logout-all`), password reset completion (`PASSWORD_RESET`), and account/membership suspension.
- **Cross-Tab Synchronization:** Both `apps/web` (`plantivo-erp-auth-sync`) and `apps/admin` (`plantivo-console-auth-sync`) broadcast login, logout, session revocation, and company switches via `BroadcastChannel` to clear React Query caches across open browser tabs.

## Diagram 10 — Server-Side Session Lifecycle, Rotation & Revocation

```mermaid
flowchart TD
    AuthSuccess["Primary Auth + Required MFA / Selection Complete"] --> Create["createSessionInTx: 256-bit CSPRNG -> SHA-256 hash in identity.sessions"]
    Create --> Active["Active Session (SET HttpOnly Cookie)"]
    Active --> Req["Authenticated Request"]
    Req --> Lookup["Lookup sha256(cookie) via Realm Lookup Function"]
    Lookup --> CheckRev{"revoked_at IS NULL AND cred_ver Match AND Not Expired?"}
    CheckRev -->|No| ForceEnd["401 SESSION_REVOKED / SESSION_EXPIRED + Clear Cookie"]
    CheckRev -->|Yes| SlideIdle["Slide idle_expires_at (Capped by absolute_expires_at)"]
    SlideIdle --> Sensitive{"Company Switch / Password Change / MFA Replace / Reauth?"}
    Sensitive -->|Yes| Rotate["rotateSessionInTx -> Revoke Old ID + Issue New Token + Rotate CSRF"]
    Sensitive -->|No| Respond["Proceed Inside Scoped RLS Transaction"]
    Rotate --> Respond
```
