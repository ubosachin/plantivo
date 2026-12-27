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
      "/platform/dashboard/summary": {
        get: {
          tags: ["Platform Console"],
          summary: "Platform KPI cards, operational feeds and date range window",
          security: [{ PlatformSessionCookie: [] }],
          responses: { "200": { description: "Dashboard summary metrics" } },
        },
      },
      "/platform/dashboard/trends": {
        get: {
          tags: ["Platform Console"],
          summary: "Time-series trends, expiration buckets, and industry breakdown",
          security: [{ PlatformSessionCookie: [] }],
          responses: { "200": { description: "Dashboard trend series" } },
        },
      },
      "/platform/dashboard/plan-distribution": {
        get: {
          tags: ["Platform Console"],
          summary: "Subscription plan distribution counts",
          security: [{ PlatformSessionCookie: [] }],
          responses: { "200": { description: "Plan distribution list" } },
        },
      },
      "/platform/dashboard/module-adoption": {
        get: {
          tags: ["Platform Console"],
          summary: "Module registry adoption and active override breakdown",
          security: [{ PlatformSessionCookie: [] }],
          responses: { "200": { description: "Module adoption list" } },
        },
      },
      "/platform/tenants": {
        get: {
          tags: ["Platform Organizations"],
          summary: "Paginated, filterable organization directory",
          security: [{ PlatformSessionCookie: [] }],
          responses: { "200": { description: "Paginated organization list" } },
        },
      },
      "/platform/tenants/check-availability": {
        get: {
          tags: ["Platform Organizations"],
          summary: "Validate slug, tenant code, and subdomain availability",
          security: [{ PlatformSessionCookie: [] }],
          responses: { "200": { description: "Availability flags" } },
        },
      },
      "/platform/tenants/provision": {
        post: {
          tags: ["Platform Organizations"],
          summary: "Atomically provision tenant workspace, company, domain, plan, and admin invite",
          security: [{ PlatformSessionCookie: [], CsrfHeader: [] }],
          responses: {
            "201": { description: "Provisioned summary" },
            "200": { description: "Idempotent replay" },
          },
        },
      },
      "/platform/tenants/{tenantId}": {
        get: {
          tags: ["Platform Organizations"],
          summary: "Detailed 10-tab organization administrative profile",
          security: [{ PlatformSessionCookie: [] }],
          responses: { "200": { description: "Organization detail view" } },
        },
        patch: {
          tags: ["Platform Organizations"],
          summary: "Update organization metadata with optimistic concurrency control",
          security: [{ PlatformSessionCookie: [], CsrfHeader: [] }],
          responses: { "200": { description: "Updated organization metadata" } },
        },
      },
      "/platform/tenants/{tenantId}/suspend": {
        post: {
          tags: ["Platform Organizations"],
          summary: "Suspend organization and revoke active tenant sessions (requires reauth)",
          security: [{ PlatformSessionCookie: [], CsrfHeader: [] }],
          responses: { "200": { description: "Organization suspended" } },
        },
      },
      "/platform/tenants/{tenantId}/reactivate": {
        post: {
          tags: ["Platform Organizations"],
          summary: "Reactivate suspended organization (requires reauth)",
          security: [{ PlatformSessionCookie: [], CsrfHeader: [] }],
          responses: { "200": { description: "Organization reactivated" } },
        },
      },
      "/platform/tenants/{tenantId}/archive": {
        post: {
          tags: ["Platform Organizations"],
          summary: "Archive organization (Platform Owner + reauth required)",
          security: [{ PlatformSessionCookie: [], CsrfHeader: [] }],
          responses: { "200": { description: "Organization archived" } },
        },
      },
      "/platform/client-administrators": {
        get: {
          tags: ["Client Administrators"],
          summary: "Cross-tenant directory of client owners and administrators",
          security: [{ PlatformSessionCookie: [] }],
          responses: { "200": { description: "Paginated administrator directory" } },
        },
      },
      "/platform/tenants/{tenantId}/administrators/invite": {
        post: {
          tags: ["Client Administrators"],
          summary: "Invite client administrator to existing tenant organization",
          security: [{ PlatformSessionCookie: [], CsrfHeader: [] }],
          responses: { "201": { description: "Administrator invitation created" } },
        },
      },
      "/platform/invitations/{invitationId}/resend": {
        post: {
          tags: ["Client Administrators"],
          summary: "Resend activation invitation with newly rotated token digest",
          security: [{ PlatformSessionCookie: [], CsrfHeader: [] }],
          responses: { "200": { description: "Invitation resent" } },
        },
      },
      "/platform/invitations/{invitationId}/revoke": {
        post: {
          tags: ["Client Administrators"],
          summary: "Revoke pending client administrator invitation",
          security: [{ PlatformSessionCookie: [], CsrfHeader: [] }],
          responses: { "200": { description: "Invitation revoked" } },
        },
      },
      "/platform/subscriptions": {
        get: {
          tags: ["Commercial & Licensing"],
          summary: "Subscription overview across customer organizations",
          security: [{ PlatformSessionCookie: [] }],
          responses: { "200": { description: "Paginated subscriptions" } },
        },
      },
      "/platform/plans": {
        get: {
          tags: ["Commercial & Licensing"],
          summary: "Versioned platform subscription plans catalog",
          security: [{ PlatformSessionCookie: [] }],
          responses: { "200": { description: "Plans and active versions" } },
        },
      },
      "/platform/tenants/{tenantId}/subscription/assign": {
        post: {
          tags: ["Commercial & Licensing"],
          summary: "Assign or upgrade tenant subscription plan version",
          security: [{ PlatformSessionCookie: [], CsrfHeader: [] }],
          responses: { "201": { description: "Subscription assigned" } },
        },
      },
      "/platform/modules": {
        get: {
          tags: ["Commercial & Licensing"],
          summary: "Extensible ERP module registry with implementation status",
          security: [{ PlatformSessionCookie: [] }],
          responses: { "200": { description: "Module catalog" } },
        },
      },
      "/platform/entitlements": {
        get: {
          tags: ["Commercial & Licensing"],
          summary: "Active tenant-specific module overrides",
          security: [{ PlatformSessionCookie: [] }],
          responses: { "200": { description: "Tenant entitlement overrides" } },
        },
      },
      "/platform/tenants/{tenantId}/entitlements": {
        post: {
          tags: ["Commercial & Licensing"],
          summary: "Create or update tenant module override with dependency validation",
          security: [{ PlatformSessionCookie: [], CsrfHeader: [] }],
          responses: { "201": { description: "Entitlement updated" } },
        },
      },
      "/platform/usage": {
        get: {
          tags: ["Commercial & Licensing"],
          summary: "Tenant quota usage overview and threshold evaluation",
          security: [{ PlatformSessionCookie: [] }],
          responses: { "200": { description: "Usage metrics and limits" } },
        },
      },
      "/platform/tenants/{tenantId}/usage-limits/{resourceType}": {
        put: {
          tags: ["Commercial & Licensing"],
          summary: "Set custom finite or unlimited resource limit override",
          security: [{ PlatformSessionCookie: [], CsrfHeader: [] }],
          responses: { "200": { description: "Limit override saved" } },
        },
      },
      "/platform/domains": {
        get: {
          tags: ["Domains & Branding"],
          summary: "Platform workspace domain registry",
          security: [{ PlatformSessionCookie: [] }],
          responses: { "200": { description: "Domain records" } },
        },
      },
      "/platform/branding": {
        get: {
          tags: ["Domains & Branding"],
          summary: "Read-only tenant white-label branding overview",
          security: [{ PlatformSessionCookie: [] }],
          responses: { "200": { description: "Branding completeness list" } },
        },
      },
      "/platform/team": {
        get: {
          tags: ["Platform Team"],
          summary: "Plantivo Console staff directory",
          security: [{ PlatformSessionCookie: [] }],
          responses: { "200": { description: "Platform team members" } },
        },
      },
      "/platform/team/invite": {
        post: {
          tags: ["Platform Team"],
          summary: "Invite internal Plantivo Console staff member",
          security: [{ PlatformSessionCookie: [], CsrfHeader: [] }],
          responses: { "201": { description: "Platform staff invited" } },
        },
      },
      "/platform/notifications": {
        get: {
          tags: ["Platform Operations"],
          summary: "Role-targeted operational alerts and read states",
          security: [{ PlatformSessionCookie: [] }],
          responses: { "200": { description: "Paginated notifications" } },
        },
      },
      "/platform/search": {
        get: {
          tags: ["Platform Operations"],
          summary: "Permission-aware command palette global search",
          security: [{ PlatformSessionCookie: [] }],
          responses: { "200": { description: "Grouped search results" } },
        },
      },
      "/platform/security/summary": {
        get: {
          tags: ["Platform Security"],
          summary: "Platform realm security overview counters",
          security: [{ PlatformSessionCookie: [] }],
          responses: { "200": { description: "Security summary" } },
        },
      },
      "/platform/security/sessions": {
        get: {
          tags: ["Platform Security"],
          summary: "Active platform console sessions directory",
          security: [{ PlatformSessionCookie: [] }],
          responses: { "200": { description: "Active sessions list" } },
        },
      },
      "/platform/audit-logs": {
        get: {
          tags: ["Platform Security"],
          summary: "Append-only platform administrative audit trail",
          security: [{ PlatformSessionCookie: [] }],
          responses: { "200": { description: "Paginated audit logs" } },
        },
      },
      "/platform/system/health": {
        get: {
          tags: ["System Operations"],
          summary: "Live DB, migration, worker heartbeat, queue, and adapter diagnostics",
          security: [{ PlatformSessionCookie: [] }],
          responses: { "200": { description: "System health snapshot" } },
        },
      },
      "/platform/system/jobs/{jobId}/retry": {
        post: {
          tags: ["System Operations"],
          summary: "Retry allowlisted failed pg-boss job",
          security: [{ PlatformSessionCookie: [], CsrfHeader: [] }],
          responses: { "200": { description: "Job retried" } },
        },
      },
      "/platform/settings": {
        get: {
          tags: ["System Operations"],
          summary: "Global Plantivo defaults and platform security policy summary",
          security: [{ PlatformSessionCookie: [] }],
          responses: { "200": { description: "Settings payload" } },
        },
        patch: {
          tags: ["System Operations"],
          summary: "Update platform settings sections with history audit",
          security: [{ PlatformSessionCookie: [], CsrfHeader: [] }],
          responses: { "200": { description: "Updated settings state" } },
        },
      },
      "/platform/reports": {
        get: {
          tags: ["Operational Reports"],
          summary: "Permission-filtered operational reports catalog",
          security: [{ PlatformSessionCookie: [] }],
          responses: { "200": { description: "Catalog list" } },
        },
      },
      "/platform/reports/{reportCode}/export": {
        post: {
          tags: ["Operational Reports"],
          summary: "Generate formula-safe CSV or XLSX export artifact",
          security: [{ PlatformSessionCookie: [], CsrfHeader: [] }],
          responses: { "201": { description: "Export artifact metadata and download path" } },
        },
      },
      "/tenant/workspace": {
        get: {
          tags: ["Customer Workspace"],
          summary: "Load combined customer productivity workspace overview",
          security: [{ TenantSessionCookie: [] }],
          responses: { "200": { description: "Workspace overview payload" } },
        },
      },
      "/tenant/workspace/navigation": {
        get: {
          tags: ["Customer Workspace"],
          summary:
            "Evaluate dynamic sidebar navigation, quick actions, favorites, recent pages & live badges",
          security: [{ TenantSessionCookie: [] }],
          responses: { "200": { description: "Filtered navigation state" } },
        },
      },
      "/tenant/workspace/modules": {
        get: {
          tags: ["Customer Workspace"],
          summary:
            "Module launcher directory gated by subscription, permissions & implementation state",
          security: [{ TenantSessionCookie: [] }],
          responses: { "200": { description: "Authorized modules overview" } },
        },
      },
      "/tenant/workspace/plants": {
        get: {
          tags: ["Customer Workspace"],
          summary: "List authorized plants within active company context",
          security: [{ TenantSessionCookie: [] }],
          responses: { "200": { description: "Plant context payload" } },
        },
      },
      "/tenant/workspace/select-plant": {
        post: {
          tags: ["Customer Workspace"],
          summary: "Select active session plant (or consolidated view when permitted)",
          security: [{ TenantSessionCookie: [], CsrfHeader: [] }],
          responses: { "200": { description: "Updated active plant context" } },
        },
      },
      "/tenant/dashboard/summary": {
        get: {
          tags: ["Customer Dashboard"],
          summary:
            "Load real-time dashboard KPIs, tasks, schedule, security & subscription notices",
          security: [{ TenantSessionCookie: [] }],
          responses: { "200": { description: "Dashboard KPI summary" } },
        },
      },
      "/tenant/dashboard/layout": {
        get: {
          tags: ["Customer Dashboard"],
          summary: "Load persisted personal dashboard layout & authorized widgets",
          security: [{ TenantSessionCookie: [] }],
          responses: { "200": { description: "Dashboard layout" } },
        },
        put: {
          tags: ["Customer Dashboard"],
          summary: "Persist personal dashboard widget layout configuration",
          security: [{ TenantSessionCookie: [], CsrfHeader: [] }],
          responses: { "200": { description: "Saved layout" } },
        },
      },
      "/tenant/dashboard/task-analytics": {
        get: {
          tags: ["Customer Dashboard"],
          summary: "Real personal task status/priority breakdown and completion trend",
          security: [{ TenantSessionCookie: [] }],
          responses: { "200": { description: "Task analytics series" } },
        },
      },
      "/tenant/tasks": {
        get: {
          tags: ["Personal Tasks"],
          summary: "List paginated personal tasks scoped to active tenant, company & plant",
          security: [{ TenantSessionCookie: [] }],
          responses: { "200": { description: "Paginated tasks" } },
        },
        post: {
          tags: ["Personal Tasks"],
          summary: "Create personal task with optional deadline & reminder schedule",
          security: [{ TenantSessionCookie: [], CsrfHeader: [] }],
          responses: { "201": { description: "Task created" } },
        },
      },
      "/tenant/tasks/{taskId}": {
        get: {
          tags: ["Personal Tasks"],
          summary: "Fetch single owned personal task details",
          security: [{ TenantSessionCookie: [] }],
          responses: { "200": { description: "Task item" } },
        },
        patch: {
          tags: ["Personal Tasks"],
          summary: "Update personal task with optimistic version check",
          security: [{ TenantSessionCookie: [], CsrfHeader: [] }],
          responses: { "200": { description: "Updated task item" } },
        },
      },
      "/tenant/calendar/events": {
        get: {
          tags: ["Personal Calendar"],
          summary: "List owned calendar events (UTC timestamps & date-only all-day semantics)",
          security: [{ TenantSessionCookie: [] }],
          responses: { "200": { description: "Calendar events" } },
        },
        post: {
          tags: ["Personal Calendar"],
          summary: "Create personal calendar event with validated reminder schedule",
          security: [{ TenantSessionCookie: [], CsrfHeader: [] }],
          responses: { "201": { description: "Event created" } },
        },
      },
      "/tenant/workspace/notes": {
        get: {
          tags: ["Personal Notes"],
          summary: "List private personal notes scoped by tenant, company & owner",
          security: [{ TenantSessionCookie: [] }],
          responses: { "200": { description: "Personal notes" } },
        },
        post: {
          tags: ["Personal Notes"],
          summary: "Create personal note",
          security: [{ TenantSessionCookie: [], CsrfHeader: [] }],
          responses: { "201": { description: "Note created" } },
        },
      },
      "/tenant/workspace/favorites": {
        get: {
          tags: ["Workspace Utilities"],
          summary: "List authorized workspace favorites",
          security: [{ TenantSessionCookie: [] }],
          responses: { "200": { description: "Favorites list" } },
        },
        post: {
          tags: ["Workspace Utilities"],
          summary: "Add authorized workspace destination to favorites",
          security: [{ TenantSessionCookie: [], CsrfHeader: [] }],
          responses: { "201": { description: "Favorite added" } },
        },
      },
      "/tenant/notifications": {
        get: {
          tags: ["Customer Notifications"],
          summary: "List filtered customer workspace notifications",
          security: [{ TenantSessionCookie: [] }],
          responses: { "200": { description: "Notifications list" } },
        },
      },
      "/tenant/workspace/search": {
        get: {
          tags: ["Workspace Utilities"],
          summary:
            "Scoped global search across authorized pages, modules, tasks, events, notes & help",
          security: [{ TenantSessionCookie: [] }],
          responses: { "200": { description: "Grouped search results" } },
        },
      },
      "/tenant/profile": {
        get: {
          tags: ["User Profile & Preferences"],
          summary: "Fetch read-only employee identity/org metadata & permitted editable fields",
          security: [{ TenantSessionCookie: [] }],
          responses: { "200": { description: "Profile payload" } },
        },
        patch: {
          tags: ["User Profile & Preferences"],
          summary: "Update permitted profile display name",
          security: [{ TenantSessionCookie: [], CsrfHeader: [] }],
          responses: { "200": { description: "Updated profile" } },
        },
      },
      "/tenant/profile/photo": {
        post: {
          tags: ["User Profile & Preferences"],
          summary: "Upload validated profile photograph into private tenant-user storage",
          security: [{ TenantSessionCookie: [], CsrfHeader: [] }],
          responses: { "200": { description: "Photo saved" } },
        },
        delete: {
          tags: ["User Profile & Preferences"],
          summary: "Remove user profile photograph",
          security: [{ TenantSessionCookie: [], CsrfHeader: [] }],
          responses: { "200": { description: "Photo deleted" } },
        },
      },
      "/tenant/preferences": {
        get: {
          tags: ["User Profile & Preferences"],
          summary: "Load personal workspace preferences (theme, density, localization, defaults)",
          security: [{ TenantSessionCookie: [] }],
          responses: { "200": { description: "Preferences state" } },
        },
        put: {
          tags: ["User Profile & Preferences"],
          summary: "Persist validated personal workspace preferences",
          security: [{ TenantSessionCookie: [], CsrfHeader: [] }],
          responses: { "200": { description: "Preferences updated" } },
        },
      },
      "/tenant/activity": {
        get: {
          tags: ["Workspace Utilities"],
          summary: "Paginated personal workspace activity timeline",
          security: [{ TenantSessionCookie: [] }],
          responses: { "200": { description: "Personal activity items" } },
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
