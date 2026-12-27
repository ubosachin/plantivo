import type { ModuleCode } from "./entitlements.js";

export type PlatformRole =
  | "PLATFORM_OWNER"
  | "PLATFORM_ADMIN"
  | "PLATFORM_SUPPORT"
  | "PLATFORM_BILLING"
  | "PLATFORM_AUDITOR";

export const ALL_PLATFORM_PERMISSION_CODES = [
  "platform.dashboard.read",
  "platform.tenants.read",
  "platform.tenants.create",
  "platform.tenants.update",
  "platform.tenants.suspend",
  "platform.tenants.reactivate",
  "platform.tenants.archive",
  "platform.tenant_admins.read",
  "platform.tenant_admins.invite",
  "platform.tenant_admins.resend",
  "platform.tenant_admins.revoke",
  "platform.modules.read",
  "platform.entitlements.manage",
  "platform.subscriptions.read",
  "platform.subscriptions.assign",
  "platform.usage.read",
  "platform.usage.manage",
  "platform.domains.read",
  "platform.domains.manage",
  "platform.branding.read",
  "platform.team.read",
  "platform.team.manage",
  "platform.security.read",
  "platform.sessions.revoke",
  "platform.audit.read",
  "platform.reports.read",
  "platform.reports.export",
  "platform.system.read",
  "platform.jobs.retry",
  "platform.notifications.read",
  "platform.notifications.manage",
  "platform.settings.read",
  "platform.settings.update",
  "platform.search.read",
] as const;

export type PlatformPermissionCode = (typeof ALL_PLATFORM_PERMISSION_CODES)[number];

export type ResourceScopeType =
  "TENANT" | "COMPANY" | "BRANCH" | "PLANT" | "WAREHOUSE" | "DEPARTMENT" | "PROJECT";

export interface ResourceScope {
  scopeType: ResourceScopeType;
  tenantId: string;
  companyId?: string;
  branchId?: string;
  plantId?: string;
  warehouseId?: string;
  departmentId?: string;
  projectId?: string;
}

export interface Permission {
  permissionCode: string;
  module: ModuleCode;
  action: string;
}

export interface MembershipContext {
  tenantMembershipId: string;
  tenantId: string;
  membershipType: "MEMBER" | "ADMIN" | "OWNER";
  status: "active" | "inactive" | "suspended";
  companyMemberships: Array<{
    companyMembershipId: string;
    companyId: string;
    status: "active" | "inactive" | "suspended";
  }>;
  roleAssignments: Array<{
    roleId: string;
    roleCode: string;
    scopeType: ResourceScopeType;
    companyId: string | null;
    plantId: string | null;
    permissions: string[];
  }>;
}

export type AuthenticationRealm = "PLATFORM" | "TENANT";

export type AuthenticationLevel = "PASSWORD_ONLY" | "MFA_VERIFIED" | "REAUTHENTICATED";

export interface AuthenticatedPrincipal {
  principalType: "TENANT_USER";
  userId: string;
  normalizedEmail: string;
  displayName: string;
  activeTenantId: string;
  activeCompanyId: string | null;
  activePlantId: string | null;
  membership: MembershipContext;
  sessionId?: string | undefined;
  authenticationLevel?: AuthenticationLevel | undefined;
  authenticatedAt?: string | undefined;
  lastReauthenticatedAt?: string | null | undefined;
  employeeCode?: string | null | undefined;
  mfaEnabled?: boolean | undefined;
  mfaRequiredByPolicy?: boolean | undefined;
}

export interface PlatformPrincipal {
  principalType: "PLATFORM_ADMIN";
  userId: string;
  normalizedEmail: string;
  displayName: string;
  platformRole: PlatformRole;
  status: "invited" | "active" | "inactive" | "suspended" | "disabled";
  platformMembershipId?: string | undefined;
  sessionId?: string | undefined;
  authenticationLevel?: AuthenticationLevel | undefined;
  authenticatedAt?: string | undefined;
  lastReauthenticatedAt?: string | null | undefined;
  mfaEnabled?: boolean | undefined;
}

export interface AuthorizationDecision {
  allowed: boolean;
  reason: string;
  evaluatedPermission: string;
  evaluatedScope: ResourceScope;
  matchedRoleCodes: string[];
}
