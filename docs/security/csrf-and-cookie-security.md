# CSRF Protection & Host-Only Cookie Security

Plantivo combines strict **Origin/Referer verification**, **pre-login HMAC CSRF cookies**, **session-bound synchronizer CSRF tokens**, and **host-only `HttpOnly` cookies** across isolated `PLATFORM` and `TENANT` contexts.

## Cookie Isolation Model

| Environment                                                   | Platform Console Cookie    | Customer ERP Cookie    | Attributes                                                            |
| ------------------------------------------------------------- | -------------------------- | ---------------------- | --------------------------------------------------------------------- |
| **Production (`NODE_ENV=production` / `APP_ENV=production`)** | `__Host-plantivo-console`  | `__Host-plantivo-erp`  | `HttpOnly`, `Secure: true`, `SameSite=Lax`, `Path=/`, **no `Domain`** |
| **Local Development (`http://*.localhost`)**                  | `plantivo_console_sid`     | `plantivo_erp_sid`     | `HttpOnly`, `SameSite=Lax`, `Path=/`, **no `Domain`**                 |
| **Pre-Login CSRF Cookies**                                    | `plantivo_console_precsrf` | `plantivo_erp_precsrf` | `HttpOnly`, `SameSite=Lax`, `Path=/`, 1h TTL                          |

Production startup fails closed in `loadServerConfig()` if `AUTH_COOKIE_SECURE` is `false` or either production session cookie lacks the `__Host-` prefix. Session cookies never carry a `Domain` attribute so `demo-manufacturing.localhost` cannot transmit cookies to `demo-industries.localhost` or `admin.localhost`.

## Diagram 11 — Synchronizer CSRF & Host-Only Cookie Security Architecture

```mermaid
sequenceDiagram
    participant Client as Next.js Browser Client
    participant ClientPkg as PlantivoApiClient (@plantivo/api-client)
    participant API as Express Controller (csrf.service.ts)

    ClientPkg->>API: GET /api/v1/{realm}/auth/csrf
    alt Authenticated Session Active
        API-->>ClientPkg: Return HMAC("session:" + realm + ":" + sessionId + ":" + csrfTokenHash)
    else Anonymous Pre-Login Context
        API-->>ClientPkg: Set HttpOnly pre-CSRF Cookie + Return HMAC("pre:" + realm + ":" + preNonce)
    end
    Client->>ClientPkg: Trigger Mutating Request (POST / DELETE)
    ClientPkg->>API: Send X-CSRF-Token + Cookie + Origin Header
    API->>API: assertAllowedRealmOrigin() -> Validate Origin against Realm Allowlist
    API->>API: validateCsrfTokenForRequest() -> timingSafeHexEquals()
    alt Stale Pre-Rotation Token (403 CSRF_TOKEN_INVALID)
        API-->>ClientPkg: 403 CSRF_TOKEN_INVALID
        ClientPkg->>API: Refresh CSRF once via GET /csrf & retry mutating call
    else Valid Token & Origin
        API-->>ClientPkg: 200 OK (+ Updated CSRF after Session Rotation)
    end
```
