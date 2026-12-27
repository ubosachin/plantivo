import type { ServerConfig } from "@plantivo/config/server";
import { Router } from "express";
import swaggerUi from "swagger-ui-express";

import { AppError } from "../common/errors.js";

export function buildOpenApiDocument(config: ServerConfig) {
  return {
    openapi: "3.1.0",
    info: {
      title: "Plantivo ERP Platform API",
      version: config.APP_VERSION,
      description:
        "Plantivo Multi-Tenant SaaS Foundation, Authentication Realms, Sessions, MFA & Identity API.",
    },
    servers: [
      {
        url: "/api/v1",
        description: "Plantivo REST API v1",
      },
    ],
    components: {
      securitySchemes: {
        PlatformSessionCookie: {
          type: "apiKey",
          in: "cookie",
          name: config.PLATFORM_SESSION_COOKIE_NAME,
          description: "Host-only PostgreSQL-backed Plantivo Console session cookie",
        },
        TenantSessionCookie: {
          type: "apiKey",
          in: "cookie",
          name: config.TENANT_SESSION_COOKIE_NAME,
          description: "Host-only PostgreSQL-backed Plantivo Customer ERP session cookie",
        },
        CsrfHeader: {
          type: "apiKey",
          in: "header",
          name: "X-CSRF-Token",
          description: "Synchronizer / pre-login HMAC CSRF verification token",
        },
      },
    },
    paths: {
      "/health/live": {
        get: {
          tags: ["Health"],
          summary: "Liveness probe",
          responses: { "200": { description: "API process is alive" } },
        },
      },
      "/health/ready": {
        get: {
          tags: ["Health"],
          summary: "Readiness probe (PostgreSQL, migrations, worker heartbeat)",
          responses: {
            "200": { description: "API and PostgreSQL ready" },
            "503": { description: "Database unavailable" },
          },
        },
      },
      "/version": {
        get: {
          tags: ["Health"],
          summary: "Service version metadata",
          responses: { "200": { description: "Version info" } },
        },
      },
      "/public/branding": {
        get: {
          tags: ["Branding"],
          summary: "Resolve sanitized public branding for validated request hostname",
          responses: { "200": { description: "Public branding response with Plantivo fallback" } },
        },
      },
      "/system/status": {
        get: {
          tags: ["Diagnostics"],
          summary: "Development system & tenant resolution status",
          responses: {
            "200": { description: "Telemetry status" },
            "403": { description: "Disabled in production" },
          },
        },
      },
      "/system/verification-job": {
        post: {
          tags: ["Diagnostics"],
          summary: "Enqueue an idempotent worker verification job (development only)",
          responses: {
            "202": { description: "Verification job queued" },
            "403": { description: "Disabled in production" },
          },
        },
      },
      "/platform/auth/csrf": {
        get: {
          tags: ["Platform Auth"],
          summary: "Issue pre-login or session-bound CSRF token for Plantivo Console",
          responses: { "200": { description: "CSRF token issued" } },
        },
      },
      "/platform/auth/login": {
        post: {
          tags: ["Platform Auth"],
          summary: "Sign in to Plantivo Console (returns MFA challenge)",
          security: [{ CsrfHeader: [] }],
          responses: {
            "200": { description: "MFA verification or enrollment challenge" },
            "401": { description: "Invalid credentials" },
            "429": { description: "Temporarily restricted" },
          },
        },
      },
      "/platform/auth/mfa/setup": {
        post: {
          tags: ["Platform Auth"],
          summary: "Generate mandatory TOTP enrollment secret & QR code",
          responses: { "200": { description: "QR payload and manual key" } },
        },
      },
      "/platform/auth/mfa/confirm": {
        post: {
          tags: ["Platform Auth"],
          summary: "Confirm TOTP enrollment, activate MFA and issue recovery codes",
          responses: { "200": { description: "MFA activated with recovery codes" } },
        },
      },
      "/platform/auth/mfa/verify": {
        post: {
          tags: ["Platform Auth"],
          summary: "Complete MFA login verification and mint Platform Console session",
          responses: { "200": { description: "Platform session established" } },
        },
      },
      "/platform/auth/mfa/recovery/verify": {
        post: {
          tags: ["Platform Auth"],
          summary: "Consume single-use recovery code during Platform login",
          responses: { "200": { description: "Platform session established" } },
        },
      },
      "/platform/auth/mfa/recovery/regenerate": {
        post: {
          tags: ["Platform Auth"],
          summary: "Regenerate 10 single-use recovery codes (requires recent auth)",
          security: [{ PlatformSessionCookie: [], CsrfHeader: [] }],
          responses: { "200": { description: "New recovery codes generated" } },
        },
      },
      "/platform/auth/mfa/replace": {
        post: {
          tags: ["Platform Auth"],
          summary: "Begin replacement of enrolled authenticator (requires recent auth & password)",
          security: [{ PlatformSessionCookie: [], CsrfHeader: [] }],
          responses: { "200": { description: "Pending replacement QR setup payload" } },
        },
      },
      "/platform/auth/me": {
        get: {
          tags: ["Platform Auth"],
          summary: "Return authenticated Plantivo Console operator & session details",
          security: [{ PlatformSessionCookie: [] }],
          responses: { "200": { description: "Platform session principal summary" } },
        },
      },
      "/platform/auth/logout": {
        post: {
          tags: ["Platform Auth"],
          summary: "Revoke current Plantivo Console session",
          security: [{ PlatformSessionCookie: [], CsrfHeader: [] }],
          responses: { "200": { description: "Signed out" } },
        },
      },
      "/platform/auth/logout-all": {
        post: {
          tags: ["Platform Auth"],
          summary: "Revoke all Plantivo Console sessions for authenticated user",
          security: [{ PlatformSessionCookie: [], CsrfHeader: [] }],
          responses: { "200": { description: "Signed out everywhere" } },
        },
      },
      "/platform/auth/reauthenticate": {
        post: {
          tags: ["Platform Auth"],
          summary: "Verify current password and rotate session to REAUTHENTICATED level",
          security: [{ PlatformSessionCookie: [], CsrfHeader: [] }],
          responses: { "200": { description: "Session elevated & rotated" } },
        },
      },
      "/platform/auth/forgot-password": {
        post: {
          tags: ["Platform Auth"],
          summary: "Request generic password reset instructions in PLATFORM realm",
          responses: { "200": { description: "Generic acknowledgement" } },
        },
      },
      "/platform/auth/reset-password": {
        post: {
          tags: ["Platform Auth"],
          summary: "Complete single-use password reset or required password change",
          responses: { "200": { description: "Password reset completed" } },
        },
      },
      "/platform/auth/change-password": {
        post: {
          tags: ["Platform Auth"],
          summary: "Change password for signed-in Platform staff",
          security: [{ PlatformSessionCookie: [], CsrfHeader: [] }],
          responses: { "200": { description: "Password updated and other sessions revoked" } },
        },
      },
      "/platform/auth/invitations/verify": {
        post: {
          tags: ["Platform Auth"],
          summary: "Verify Plantivo Console activation invitation token",
          responses: { "200": { description: "Invitation summary" } },
        },
      },
      "/platform/auth/invitations/accept": {
        post: {
          tags: ["Platform Auth"],
          summary: "Activate Platform membership and set initial password",
          responses: { "200": { description: "Next MFA enrollment step" } },
        },
      },
      "/platform/auth/sessions": {
        get: {
          tags: ["Platform Auth"],
          summary: "List active Plantivo Console sessions for current operator",
          security: [{ PlatformSessionCookie: [] }],
          responses: { "200": { description: "Active session list" } },
        },
      },
      "/platform/auth/sessions/{sessionId}": {
        delete: {
          tags: ["Platform Auth"],
          summary: "Revoke a specific Plantivo Console device session",
          security: [{ PlatformSessionCookie: [], CsrfHeader: [] }],
          responses: { "200": { description: "Session revoked" } },
        },
      },
      "/platform/auth/sessions/revoke-others": {
        post: {
          tags: ["Platform Auth"],
          summary: "Revoke all other Plantivo Console sessions",
          security: [{ PlatformSessionCookie: [], CsrfHeader: [] }],
          responses: { "200": { description: "Other sessions revoked" } },
        },
      },
      "/platform/auth/login-history": {
        get: {
          tags: ["Platform Auth"],
          summary: "Paginated login attempt history for Platform operator",
          security: [{ PlatformSessionCookie: [] }],
          responses: { "200": { description: "Paginated attempts" } },
        },
      },
      "/platform/auth/security-events": {
        get: {
          tags: ["Platform Auth"],
          summary: "Recent security activity for Platform operator",
          security: [{ PlatformSessionCookie: [] }],
          responses: { "200": { description: "Paginated security events" } },
        },
      },
      "/tenant/auth/csrf": {
        get: {
          tags: ["Tenant Auth"],
          summary: "Issue pre-login or session-bound CSRF token for Customer ERP",
          responses: { "200": { description: "CSRF token issued" } },
        },
      },
      "/tenant/auth/login": {
        post: {
          tags: ["Tenant Auth"],
          summary: "Authenticate customer user by email or company-scoped employee ID",
          responses: { "200": { description: "Session established or next auth step challenge" } },
        },
      },
      "/tenant/auth/logout": {
        post: {
          tags: ["Tenant Auth"],
          summary: "Sign out current ERP session",
          security: [{ TenantSessionCookie: [], CsrfHeader: [] }],
          responses: { "200": { description: "Signed out" } },
        },
      },
      "/tenant/auth/logout-all": {
        post: {
          tags: ["Tenant Auth"],
          summary: "Sign out all TENANT sessions for authenticated user",
          security: [{ TenantSessionCookie: [], CsrfHeader: [] }],
          responses: { "200": { description: "All sessions revoked" } },
        },
      },
      "/tenant/auth/me": {
        get: {
          tags: ["Tenant Auth"],
          summary: "Return authenticated user, organization, active company, modules & session",
          security: [{ TenantSessionCookie: [] }],
          responses: { "200": { description: "Tenant session summary" } },
        },
      },
      "/tenant/auth/reauthenticate": {
        post: {
          tags: ["Tenant Auth"],
          summary: "Verify password and rotate ERP session with REAUTHENTICATED level",
          security: [{ TenantSessionCookie: [], CsrfHeader: [] }],
          responses: { "200": { description: "Session elevated & rotated" } },
        },
      },
      "/tenant/auth/forgot-password": {
        post: {
          tags: ["Tenant Auth"],
          summary: "Request TENANT realm password reset instructions",
          responses: { "200": { description: "Generic reset response" } },
        },
      },
      "/tenant/auth/reset-password": {
        post: {
          tags: ["Tenant Auth"],
          summary: "Reset TENANT realm password and revoke TENANT sessions cleanly",
          responses: { "200": { description: "Password reset completed" } },
        },
      },
      "/tenant/auth/change-password": {
        post: {
          tags: ["Tenant Auth"],
          summary: "Change TENANT password for authenticated user",
          security: [{ TenantSessionCookie: [], CsrfHeader: [] }],
          responses: { "200": { description: "Password changed" } },
        },
      },
      "/tenant/auth/invitations/verify": {
        post: {
          tags: ["Tenant Auth"],
          summary: "Verify tenant/company activation invitation",
          responses: { "200": { description: "Invitation details" } },
        },
      },
      "/tenant/auth/invitations/accept": {
        post: {
          tags: ["Tenant Auth"],
          summary: "Accept workspace invitation & activate membership",
          responses: { "200": { description: "Activation completed or MFA enrollment required" } },
        },
      },
      "/tenant/auth/mfa/setup": {
        post: {
          tags: ["Tenant Auth"],
          summary: "Start TOTP enrollment for Customer ERP account",
          responses: { "200": { description: "QR payload & manual setup key" } },
        },
      },
      "/tenant/auth/mfa/confirm": {
        post: {
          tags: ["Tenant Auth"],
          summary: "Confirm TOTP enrollment and issue 10 single-use recovery codes",
          responses: { "200": { description: "MFA confirmed" } },
        },
      },
      "/tenant/auth/mfa/verify": {
        post: {
          tags: ["Tenant Auth"],
          summary: "Verify TOTP authenticator challenge",
          responses: { "200": { description: "Next auth step or authenticated session" } },
        },
      },
      "/tenant/auth/mfa/recovery/verify": {
        post: {
          tags: ["Tenant Auth"],
          summary: "Verify single-use recovery code during Tenant login",
          responses: { "200": { description: "Next auth step or authenticated session" } },
        },
      },
      "/tenant/auth/mfa/recovery/regenerate": {
        post: {
          tags: ["Tenant Auth"],
          summary: "Regenerate Tenant MFA recovery codes",
          security: [{ TenantSessionCookie: [], CsrfHeader: [] }],
          responses: { "200": { description: "New recovery codes" } },
        },
      },
      "/tenant/auth/mfa/replace": {
        post: {
          tags: ["Tenant Auth"],
          summary: "Replace enrolled Tenant TOTP authenticator",
          security: [{ TenantSessionCookie: [], CsrfHeader: [] }],
          responses: { "200": { description: "Pending new QR setup" } },
        },
      },
      "/tenant/auth/mfa/disable": {
        post: {
          tags: ["Tenant Auth"],
          summary: "Disable Tenant MFA when permitted by policy",
          security: [{ TenantSessionCookie: [], CsrfHeader: [] }],
          responses: {
            "200": { description: "MFA disabled" },
            "403": { description: "Mandatory MFA policy prevents disabling" },
          },
        },
      },
      "/tenant/auth/organizations": {
        get: {
          tags: ["Tenant Auth"],
          summary: "List eligible tenant organizations for challenge or authenticated user",
          responses: { "200": { description: "Authorized tenant options" } },
        },
      },
      "/tenant/auth/select-organization": {
        post: {
          tags: ["Tenant Auth"],
          summary: "Select tenant during multi-organization login flow",
          responses: { "200": { description: "Next auth step or cross-host handoff" } },
        },
      },
      "/tenant/auth/switch-organization": {
        post: {
          tags: ["Tenant Auth"],
          summary: "Switch active tenant organization cleanly",
          security: [{ TenantSessionCookie: [], CsrfHeader: [] }],
          responses: { "200": { description: "Switched organization or cross-host handoff" } },
        },
      },
      "/tenant/auth/companies": {
        get: {
          tags: ["Tenant Auth"],
          summary: "List authorized legal companies within tenant",
          responses: { "200": { description: "Company list" } },
        },
      },
      "/tenant/auth/select-company": {
        post: {
          tags: ["Tenant Auth"],
          summary: "Select company during multi-company login flow",
          responses: { "200": { description: "Authenticated session created" } },
        },
      },
      "/tenant/auth/switch-company": {
        post: {
          tags: ["Tenant Auth"],
          summary: "Switch active company and rotate session",
          security: [{ TenantSessionCookie: [], CsrfHeader: [] }],
          responses: { "200": { description: "Company switched and session rotated" } },
        },
      },
      "/tenant/auth/handoff/exchange": {
        post: {
          tags: ["Tenant Auth"],
          summary: "Exchange one-time cross-host handoff token for host-bound cookie",
          responses: { "200": { description: "Host-bound session cookie issued" } },
        },
      },
      "/tenant/auth/sessions": {
        get: {
          tags: ["Tenant Auth"],
          summary: "List active sessions in current tenant workspace",
          security: [{ TenantSessionCookie: [] }],
          responses: { "200": { description: "Active sessions" } },
        },
      },
      "/tenant/auth/sessions/{sessionId}": {
        delete: {
          tags: ["Tenant Auth"],
          summary: "Revoke individual ERP device session",
          security: [{ TenantSessionCookie: [], CsrfHeader: [] }],
          responses: { "200": { description: "Session revoked" } },
        },
      },
      "/tenant/auth/sessions/revoke-others": {
        post: {
          tags: ["Tenant Auth"],
          summary: "Revoke all other ERP sessions",
          security: [{ TenantSessionCookie: [], CsrfHeader: [] }],
          responses: { "200": { description: "Other sessions revoked" } },
        },
      },
      "/tenant/auth/login-history": {
        get: {
          tags: ["Tenant Auth"],
          summary: "Paginated ERP login history",
          security: [{ TenantSessionCookie: [] }],
          responses: { "200": { description: "Paginated login history" } },
        },
      },
      "/tenant/auth/security-events": {
        get: {
          tags: ["Tenant Auth"],
          summary: "Recent TENANT realm security activity",
          security: [{ TenantSessionCookie: [] }],
          responses: { "200": { description: "Paginated security events" } },
        },
      },
      "/tenant/context": {
        get: {
          tags: ["Tenant Foundation"],
          summary: "Return authenticated tenant/company principal context",
          security: [{ TenantSessionCookie: [] }],
          responses: {
            "200": { description: "Authenticated tenant context" },
            "401": { description: "Unauthenticated" },
          },
        },
      },
      "/tenant/entitlements": {
        get: {
          tags: ["Tenant Foundation"],
          summary: "Evaluate tenant module entitlements",
          security: [{ TenantSessionCookie: [] }],
          responses: {
            "200": { description: "Tenant module entitlements" },
            "401": { description: "Unauthenticated" },
          },
        },
      },
      "/tenant/usage": {
        get: {
          tags: ["Tenant Foundation"],
          summary: "Evaluate tenant usage and resource limits",
          security: [{ TenantSessionCookie: [] }],
          responses: {
            "200": { description: "Tenant usage limits summary" },
            "401": { description: "Unauthenticated" },
          },
        },
      },
    },
  };
}

export function createDocsRouter(config: ServerConfig): Router {
  const router = Router();
  const isProd = config.NODE_ENV === "production" || config.APP_ENV === "production";
  const spec = buildOpenApiDocument(config);

  router.use((_req, _res, next) => {
    if (isProd) {
      next(
        new AppError({
          statusCode: 403,
          code: "ENDPOINT_DISABLED",
          message: "API documentation is disabled in production.",
        }),
      );
      return;
    }
    next();
  });

  router.get("/openapi.json", (_req, res) => {
    res.json(spec);
  });

  router.use("/docs", swaggerUi.serve, swaggerUi.setup(spec));
  return router;
}
