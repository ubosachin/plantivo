import type { ModuleCode } from "./entitlements.js";

export type PlatformRole =
  | "PLATFORM_OWNER"
  | "PLATFORM_ADMIN"
  | "PLATFORM_SUPPORT"
  | "PLATFORM_BILLING"
  | "PLATFORM_AUDITOR";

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
