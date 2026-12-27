import type { ServerConfig } from "@plantivo/config/server";
import type { MembershipContext } from "@plantivo/contracts";
import type { PoolClient } from "pg";

export interface EffectiveTenantAuthPolicy {
  mfaRequired: boolean;
  mfaRequiredForAdminRoles: boolean;
  sessionIdleMinutes: number;
  sessionAbsoluteHours: number;
  reauthMinutes: number;
  failedLoginThreshold: number;
  restrictionMinutes: number;
  minPasswordLength: number;
  allowEmailLogin: boolean;
  allowEmployeeIdLogin: boolean;
}

const PRIVILEGED_ROLE_PATTERN = /(ADMIN|OWNER|FINANCE_APPROVER|HR_ADMIN|IT_ADMIN)/i;

export function isPrivilegedTenantRole(
  membership: Pick<MembershipContext, "membershipType" | "roleAssignments">,
): boolean {
  if (membership.membershipType === "OWNER" || membership.membershipType === "ADMIN") {
    return true;
  }
  return membership.roleAssignments.some((ra) => PRIVILEGED_ROLE_PATTERN.test(ra.roleCode));
}

/**
 * Combines Platform security baselines with optional Tenant authentication policy.
 * Tenant policies can strengthen security requirements, never weaken Platform minimums.
 */
export async function resolveTenantAuthPolicy(
  client: PoolClient,
  tenantId: string | null,
  config: ServerConfig,
): Promise<EffectiveTenantAuthPolicy> {
  const res = await client.query<{
    policy_scope: "PLATFORM" | "TENANT";
    mfa_required: boolean;
    mfa_required_for_admin_roles: boolean;
    session_idle_minutes: number;
    session_absolute_hours: number;
    reauth_minutes: number;
    failed_login_threshold: number;
    restriction_minutes: number;
    min_password_length: number;
    allow_email_login: boolean;
    allow_employee_id_login: boolean;
  }>(
    `SELECT
       policy_scope,
       mfa_required,
       mfa_required_for_admin_roles,
       session_idle_minutes,
       session_absolute_hours,
       reauth_minutes,
       failed_login_threshold,
       restriction_minutes,
       min_password_length,
       allow_email_login,
       allow_employee_id_login
     FROM identity.authentication_policies
     WHERE policy_scope = 'PLATFORM'
        OR (policy_scope = 'TENANT' AND tenant_id = $1)`,
    [tenantId],
  );

  const platformRow = res.rows.find((r) => r.policy_scope === "PLATFORM");
  const tenantRow = res.rows.find((r) => r.policy_scope === "TENANT");

  const baseIdle = config.TENANT_SESSION_IDLE_MINUTES;
  const baseAbs = config.TENANT_SESSION_ABSOLUTE_HOURS;
  const baseReauth = config.TENANT_REAUTH_MINUTES;
  const baseThreshold = config.LOGIN_FAILURE_THRESHOLD;
  const baseRestrict = config.LOGIN_RESTRICTION_MINUTES;

  return {
    mfaRequired: Boolean(tenantRow?.mfa_required),
    mfaRequiredForAdminRoles:
      Boolean(platformRow?.mfa_required_for_admin_roles ?? true) ||
      Boolean(tenantRow?.mfa_required_for_admin_roles ?? true),
    sessionIdleMinutes: Math.min(baseIdle, tenantRow?.session_idle_minutes ?? baseIdle),
    sessionAbsoluteHours: Math.min(baseAbs, tenantRow?.session_absolute_hours ?? baseAbs),
    reauthMinutes: Math.min(baseReauth, tenantRow?.reauth_minutes ?? baseReauth),
    failedLoginThreshold: Math.min(
      baseThreshold,
      platformRow?.failed_login_threshold ?? baseThreshold,
      tenantRow?.failed_login_threshold ?? baseThreshold,
    ),
    restrictionMinutes: Math.max(
      baseRestrict,
      platformRow?.restriction_minutes ?? baseRestrict,
      tenantRow?.restriction_minutes ?? baseRestrict,
    ),
    minPasswordLength: Math.max(
      15,
      platformRow?.min_password_length ?? 15,
      tenantRow?.min_password_length ?? 15,
    ),
    allowEmailLogin: tenantRow?.allow_email_login ?? true,
    allowEmployeeIdLogin: tenantRow?.allow_employee_id_login ?? true,
  };
}
