import {
  ALL_PLATFORM_PERMISSION_CODES,
  type AuthenticatedPrincipal,
  type AuthorizationDecision,
  type PlatformPermissionCode,
  type PlatformPrincipal,
  type PlatformRole,
  type ResourceScope,
} from "@plantivo/contracts";

function deny(
  permission: string,
  scope: ResourceScope,
  reason: string,
  matchedRoleCodes: string[] = [],
): AuthorizationDecision {
  return {
    allowed: false,
    reason,
    evaluatedPermission: permission,
    evaluatedScope: scope,
    matchedRoleCodes,
  };
}

function scopeMatchesAssignment(
  assignment: AuthenticatedPrincipal["membership"]["roleAssignments"][number],
  target: ResourceScope,
): boolean {
  if (assignment.scopeType === "TENANT") {
    return true;
  }

  if (assignment.scopeType === "COMPANY") {
    if (!target.companyId || assignment.companyId !== target.companyId) {
      return false;
    }
    return (
      target.scopeType === "COMPANY" ||
      target.scopeType === "BRANCH" ||
      target.scopeType === "PLANT" ||
      target.scopeType === "WAREHOUSE" ||
      target.scopeType === "DEPARTMENT"
    );
  }

  if (assignment.scopeType === "PLANT") {
    return (
      target.scopeType === "PLANT" &&
      Boolean(target.companyId) &&
      assignment.companyId === target.companyId &&
      Boolean(target.plantId) &&
      assignment.plantId === target.plantId
    );
  }

  return false;
}

/**
 * Evaluates whether a tenant-scoped principal has the requested permission
 * within the exact target tenant/company/plant scope.
 * Never grants platform roles automatic access to tenant business operations.
 */
export function evaluateTenantAuthorization(
  principal: AuthenticatedPrincipal | PlatformPrincipal | null | undefined,
  requiredPermission: string,
  targetScope: ResourceScope,
): AuthorizationDecision {
  if (!principal) {
    return deny(requiredPermission, targetScope, "Authentication is required.");
  }

  if (principal.principalType !== "TENANT_USER") {
    return deny(
      requiredPermission,
      targetScope,
      "Platform principals cannot access tenant business resources without an explicit tenant membership.",
    );
  }

  if (principal.activeTenantId !== targetScope.tenantId) {
    return deny(
      requiredPermission,
      targetScope,
      "Principal active tenant does not match target tenant scope.",
    );
  }

  if (principal.membership.tenantId !== targetScope.tenantId) {
    return deny(
      requiredPermission,
      targetScope,
      "Membership tenant does not match target tenant scope.",
    );
  }

  if (principal.membership.status !== "active") {
    return deny(requiredPermission, targetScope, "Tenant membership is not active.");
  }

  if (targetScope.companyId) {
    const hasActiveCompanyMembership = principal.membership.companyMemberships.some(
      (cm) => cm.companyId === targetScope.companyId && cm.status === "active",
    );
    const hasTenantWideRole = principal.membership.roleAssignments.some(
      (ra) => ra.scopeType === "TENANT" && ra.permissions.includes(requiredPermission),
    );

    if (!hasActiveCompanyMembership && !hasTenantWideRole) {
      return deny(
        requiredPermission,
        targetScope,
        "Principal lacks active company membership or tenant-wide authorization for target company.",
      );
    }
  }

  const matchingRoles = principal.membership.roleAssignments.filter(
    (ra) => ra.permissions.includes(requiredPermission) && scopeMatchesAssignment(ra, targetScope),
  );

  if (matchingRoles.length === 0) {
    return deny(
      requiredPermission,
      targetScope,
      `Missing required permission '${requiredPermission}' at scope '${targetScope.scopeType}'.`,
    );
  }

  return {
    allowed: true,
    reason: "Authorized by explicit active membership and scoped role assignment.",
    evaluatedPermission: requiredPermission,
    evaluatedScope: targetScope,
    matchedRoleCodes: matchingRoles.map((r) => r.roleCode),
  };
}

export const PLATFORM_ROLE_PERMISSIONS: Readonly<
  Record<PlatformRole, readonly PlatformPermissionCode[]>
> = {
  PLATFORM_OWNER: [...ALL_PLATFORM_PERMISSION_CODES],
  PLATFORM_ADMIN: [
    "platform.dashboard.read",
    "platform.tenants.read",
    "platform.tenants.create",
    "platform.tenants.update",
    "platform.tenants.suspend",
    "platform.tenants.reactivate",
    "platform.tenant_admins.read",
    "platform.tenant_admins.invite",
    "platform.tenant_admins.resend",
    "platform.tenant_admins.revoke",
    "platform.modules.read",
    "platform.entitlements.manage",
    "platform.subscriptions.read",
    "platform.usage.read",
    "platform.usage.manage",
    "platform.domains.read",
    "platform.domains.manage",
    "platform.branding.read",
    "platform.team.read",
    "platform.security.read",
    "platform.audit.read",
    "platform.reports.read",
    "platform.reports.export",
    "platform.system.read",
    "platform.jobs.retry",
    "platform.notifications.read",
    "platform.notifications.manage",
    "platform.settings.read",
    "platform.search.read",
  ],
  PLATFORM_SUPPORT: [
    "platform.dashboard.read",
    "platform.tenants.read",
    "platform.tenant_admins.read",
    "platform.tenant_admins.resend",
    "platform.modules.read",
    "platform.domains.read",
    "platform.branding.read",
    "platform.system.read",
    "platform.notifications.read",
    "platform.notifications.manage",
    "platform.search.read",
  ],
  PLATFORM_BILLING: [
    "platform.dashboard.read",
    "platform.tenants.read",
    "platform.subscriptions.read",
    "platform.subscriptions.assign",
    "platform.modules.read",
    "platform.usage.read",
    "platform.reports.read",
    "platform.reports.export",
    "platform.notifications.read",
    "platform.notifications.manage",
    "platform.search.read",
  ],
  PLATFORM_AUDITOR: [
    "platform.dashboard.read",
    "platform.tenants.read",
    "platform.tenant_admins.read",
    "platform.modules.read",
    "platform.subscriptions.read",
    "platform.usage.read",
    "platform.domains.read",
    "platform.branding.read",
    "platform.team.read",
    "platform.security.read",
    "platform.audit.read",
    "platform.reports.read",
    "platform.system.read",
    "platform.notifications.read",
    "platform.settings.read",
    "platform.search.read",
  ],
};

export function getPlatformRolePermissions(role: PlatformRole): PlatformPermissionCode[] {
  return [...PLATFORM_ROLE_PERMISSIONS[role]];
}

export function evaluatePlatformAuthorization(
  principal: AuthenticatedPrincipal | PlatformPrincipal | null | undefined,
  allowedRoles: readonly PlatformRole[],
  actionLabel: string,
): { allowed: boolean; reason: string } {
  if (!principal) {
    return { allowed: false, reason: "Platform authentication is required." };
  }

  if (principal.principalType !== "PLATFORM_ADMIN") {
    return {
      allowed: false,
      reason: `Tenant users cannot execute platform administration operation '${actionLabel}'.`,
    };
  }

  if (principal.status !== "active") {
    return { allowed: false, reason: "Platform membership is not active." };
  }

  if (!allowedRoles.includes(principal.platformRole)) {
    return {
      allowed: false,
      reason: `Platform role '${principal.platformRole}' is not permitted for '${actionLabel}'.`,
    };
  }

  return { allowed: true, reason: "Platform role authorized." };
}

export function evaluatePlatformPermission(
  principal: AuthenticatedPrincipal | PlatformPrincipal | null | undefined,
  requiredPermission: PlatformPermissionCode,
  actionLabel?: string,
): { allowed: boolean; reason: string; requiredPermission: PlatformPermissionCode } {
  if (!principal) {
    return {
      allowed: false,
      reason: "Platform Console authentication is required.",
      requiredPermission,
    };
  }

  if (principal.principalType !== "PLATFORM_ADMIN") {
    return {
      allowed: false,
      reason: `Customer tenant accounts cannot access platform operation '${actionLabel ?? requiredPermission}'.`,
      requiredPermission,
    };
  }

  if (principal.status !== "active") {
    return {
      allowed: false,
      reason: "Platform membership is not active.",
      requiredPermission,
    };
  }

  if (principal.mfaEnabled !== true) {
    return {
      allowed: false,
      reason: "Completed multi-factor authentication is mandatory for Plantivo Console.",
      requiredPermission,
    };
  }

  const granted = PLATFORM_ROLE_PERMISSIONS[principal.platformRole];
  if (!granted.includes(requiredPermission)) {
    return {
      allowed: false,
      reason: `Platform role '${principal.platformRole}' lacks required permission '${requiredPermission}'.`,
      requiredPermission,
    };
  }

  return {
    allowed: true,
    reason: "Authorized by active platform membership and role permission matrix.",
    requiredPermission,
  };
}

export function hasRecentPlatformReauthentication(
  principal: PlatformPrincipal | null | undefined,
  maxAgeMinutes: number,
  now: Date = new Date(),
): boolean {
  if (
    !principal ||
    !principal.lastReauthenticatedAt ||
    (principal.authenticationLevel !== "MFA_VERIFIED" &&
      principal.authenticationLevel !== "REAUTHENTICATED")
  ) {
    return false;
  }
  const ts = new Date(principal.lastReauthenticatedAt).getTime();
  if (!Number.isFinite(ts)) {
    return false;
  }
  return now.getTime() - ts <= maxAgeMinutes * 60 * 1000;
}
