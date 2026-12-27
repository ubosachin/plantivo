import type {
  EligibleCompanyOption,
  EligibleTenantOption,
  SubscriptionStatus,
  TenantStatus,
} from "@plantivo/contracts";
import { sha256Hex } from "@plantivo/database";
import { getSubscriptionAccessMode } from "@plantivo/entitlements";
import type { Pool, PoolClient } from "pg";

export interface TenantEmailLookupRow {
  userId: string;
  normalizedEmail: string;
  displayName: string;
  userStatus: string;
  passwordHash: string | null;
  passwordChangedAt: Date | null;
  mustChangePassword: boolean;
  credentialVersion: number | null;
  lastLoginAt: Date | null;
}

export interface EmployeeLookupCandidate {
  userId: string;
  normalizedEmail: string;
  displayName: string;
  userStatus: string;
  tenantId: string;
  companyId: string;
  companyCode: string;
  companyStatus: string;
  tenantMembershipId: string;
  tenantMembershipStatus: string;
  companyMembershipId: string;
  companyMembershipStatus: string;
  employeeIdentifierId: string;
  employeeCode: string;
  employeeStatus: string;
  passwordHash: string | null;
  passwordChangedAt: Date | null;
  mustChangePassword: boolean;
  credentialVersion: number | null;
  lastLoginAt: Date | null;
}

export async function lookupTenantUserByEmail(
  pool: Pool,
  normalizedEmail: string,
): Promise<TenantEmailLookupRow | null> {
  const res = await pool.query<{
    user_id: string;
    normalized_email: string;
    display_name: string;
    user_status: string;
    password_hash: string | null;
    password_changed_at: Date | null;
    must_change_password: boolean;
    credential_version: number | null;
    last_login_at: Date | null;
  }>(`SELECT * FROM identity.tenant_lookup_user_by_email($1)`, [normalizedEmail]);

  const row = res.rows[0];
  if (!row) return null;
  return {
    userId: row.user_id,
    normalizedEmail: row.normalized_email,
    displayName: row.display_name,
    userStatus: row.user_status,
    passwordHash: row.password_hash,
    passwordChangedAt: row.password_changed_at ? new Date(row.password_changed_at) : null,
    mustChangePassword: row.must_change_password,
    credentialVersion: row.credential_version,
    lastLoginAt: row.last_login_at ? new Date(row.last_login_at) : null,
  };
}

export async function resolveTenantByOrganizationCode(pool: Pool, code: string) {
  const res = await pool.query<{
    tenant_id: string;
    tenant_code: string;
    slug: string;
    display_name: string;
    status: TenantStatus;
  }>(`SELECT * FROM identity.tenant_resolve_org_by_code($1)`, [code]);
  return res.rows[0] ?? null;
}

export async function lookupEmployeeCandidates(
  pool: Pool,
  params: {
    tenantId: string;
    companyCode: string | null;
    employeeCode: string;
  },
): Promise<EmployeeLookupCandidate[]> {
  const res = await pool.query<{
    user_id: string;
    normalized_email: string;
    display_name: string;
    user_status: string;
    tenant_id: string;
    company_id: string;
    company_code: string;
    company_status: string;
    tenant_membership_id: string;
    tenant_membership_status: string;
    company_membership_id: string;
    company_membership_status: string;
    employee_identifier_id: string;
    employee_code: string;
    employee_status: string;
    password_hash: string | null;
    password_changed_at: Date | null;
    must_change_password: boolean;
    credential_version: number | null;
    last_login_at: Date | null;
  }>(`SELECT * FROM identity.tenant_lookup_employee($1, $2, $3)`, [
    params.tenantId,
    params.companyCode,
    params.employeeCode,
  ]);

  return res.rows.map((row) => ({
    userId: row.user_id,
    normalizedEmail: row.normalized_email,
    displayName: row.display_name,
    userStatus: row.user_status,
    tenantId: row.tenant_id,
    companyId: row.company_id,
    companyCode: row.company_code,
    companyStatus: row.company_status,
    tenantMembershipId: row.tenant_membership_id,
    tenantMembershipStatus: row.tenant_membership_status,
    companyMembershipId: row.company_membership_id,
    companyMembershipStatus: row.company_membership_status,
    employeeIdentifierId: row.employee_identifier_id,
    employeeCode: row.employee_code,
    employeeStatus: row.employee_status,
    passwordHash: row.password_hash,
    passwordChangedAt: row.password_changed_at ? new Date(row.password_changed_at) : null,
    mustChangePassword: row.must_change_password,
    credentialVersion: row.credential_version,
    lastLoginAt: row.last_login_at ? new Date(row.last_login_at) : null,
  }));
}

export async function listUserTenantMemberships(
  pool: Pool,
  userId: string,
): Promise<
  Array<
    EligibleTenantOption & {
      membershipStatus: string;
      membershipType: string;
      mfaRequiredAdminRoles: boolean;
    }
  >
> {
  const res = await pool.query<{
    tenant_id: string;
    tenant_code: string;
    slug: string;
    display_name: string;
    tenant_status: TenantStatus;
    primary_hostname: string | null;
    logo_object_key: string | null;
    tenant_membership_id: string;
    membership_type: string;
    membership_status: string;
    company_count: string;
    policy_mfa_required: boolean;
    policy_mfa_admin_roles: boolean;
    subscription_status: SubscriptionStatus | null;
    current_period_end: Date | null;
    trial_ends_at: Date | null;
    grace_period_ends_at: Date | null;
  }>(`SELECT * FROM identity.tenant_list_user_memberships($1)`, [userId]);

  // Deduplicate rows in case historical subscriptions returned >1 row
  const seen = new Set<string>();
  const options: Array<
    EligibleTenantOption & {
      membershipStatus: string;
      membershipType: string;
      mfaRequiredAdminRoles: boolean;
    }
  > = [];

  for (const r of res.rows) {
    if (seen.has(r.tenant_id)) continue;
    seen.add(r.tenant_id);

    const accessMode = getSubscriptionAccessMode(
      r.tenant_status,
      r.subscription_status && r.current_period_end
        ? {
            subscriptionStatus: r.subscription_status,
            currentPeriodEnd: new Date(r.current_period_end),
            trialEndsAt: r.trial_ends_at ? new Date(r.trial_ends_at) : null,
            gracePeriodEndsAt: r.grace_period_ends_at ? new Date(r.grace_period_ends_at) : null,
          }
        : null,
    );

    const tenantActive = r.tenant_status === "ACTIVE" || r.tenant_status === "TRIAL";
    const membershipActive = r.membership_status === "active";
    const accessible = tenantActive && membershipActive && accessMode !== "BLOCKED";
    let restrictionReason: string | null = null;
    if (!tenantActive) restrictionReason = `Organization status is ${r.tenant_status}.`;
    else if (!membershipActive) restrictionReason = `Membership is ${r.membership_status}.`;
    else if (accessMode === "BLOCKED") restrictionReason = "Subscription is suspended or inactive.";
    else if (accessMode === "EXPIRED_RESTRICTED")
      restrictionReason = "Subscription expired; account security access only.";

    options.push({
      tenantId: r.tenant_id,
      tenantCode: r.tenant_code,
      slug: r.slug,
      displayName: r.display_name,
      status: r.tenant_status,
      primaryHostname: r.primary_hostname,
      logoObjectKey: r.logo_object_key,
      roleSummary: r.membership_type,
      companyCount: Number(r.company_count ?? "0"),
      mfaRequired:
        r.policy_mfa_required ||
        (r.policy_mfa_admin_roles &&
          (r.membership_type === "OWNER" || r.membership_type === "ADMIN")),
      accessMode,
      accessible,
      restrictionReason,
      membershipStatus: r.membership_status,
      membershipType: r.membership_type,
      mfaRequiredAdminRoles: r.policy_mfa_admin_roles,
    });
  }

  return options;
}

export async function listUserCompaniesInTenant(
  pool: Pool,
  userId: string,
  tenantId: string,
): Promise<Array<EligibleCompanyOption & { membershipStatus: string }>> {
  const res = await pool.query<{
    company_id: string;
    company_code: string;
    legal_name: string;
    display_name: string;
    company_status: "active" | "inactive";
    company_membership_id: string;
    company_membership_status: string;
    employee_code: string | null;
    role_summary: string;
    plant_summary: string | null;
  }>(`SELECT * FROM identity.tenant_list_user_companies($1, $2)`, [userId, tenantId]);

  return res.rows.map((r) => ({
    companyId: r.company_id,
    companyCode: r.company_code,
    legalName: r.legal_name,
    displayName: r.display_name,
    status: r.company_status,
    employeeCode: r.employee_code,
    roleSummary: r.role_summary,
    plantSummary: r.plant_summary,
    membershipStatus: r.company_membership_status,
  }));
}

export async function getActiveTenantMfaFactor(client: PoolClient, userId: string) {
  const res = await client.query<{
    id: string;
    encrypted_secret: string;
    encryption_key_version: string;
    last_accepted_time_step: string | number | null;
  }>(
    `SELECT id, encrypted_secret, encryption_key_version, last_accepted_time_step
     FROM identity.mfa_factors
     WHERE user_id = $1 AND authentication_realm = 'TENANT' AND status = 'ACTIVE'
     LIMIT 1`,
    [userId],
  );
  const row = res.rows[0];
  if (!row) return null;
  return {
    id: row.id,
    encryptedSecret: row.encrypted_secret,
    encryptionKeyVersion: row.encryption_key_version,
    lastAcceptedTimeStep:
      row.last_accepted_time_step !== null && row.last_accepted_time_step !== undefined
        ? Number(row.last_accepted_time_step)
        : null,
  };
}

export async function lookupTenantInvitationByToken(pool: Pool, rawToken: string) {
  const res = await pool.query<{
    invitation_id: string;
    user_id: string;
    normalized_email: string;
    display_name: string;
    user_status: string;
    tenant_id: string;
    tenant_display_name: string;
    tenant_slug: string;
    company_id: string | null;
    company_display_name: string | null;
    tenant_membership_id: string;
    company_membership_id: string | null;
    intended_role_summary: string;
    has_credentials: boolean;
    has_active_mfa: boolean;
    mfa_required: boolean;
    expires_at: Date;
    accepted_at: Date | null;
    revoked_at: Date | null;
  }>(`SELECT * FROM identity.tenant_lookup_invitation($1)`, [sha256Hex(rawToken)]);
  return res.rows[0] ?? null;
}

export async function acceptTenantInvitation(
  pool: Pool,
  rawToken: string,
  newPasswordHash: string | null,
) {
  const res = await pool.query<{
    invitation_id: string;
    user_id: string;
    normalized_email: string;
    display_name: string;
    tenant_id: string;
    company_id: string | null;
    tenant_membership_id: string;
    company_membership_id: string | null;
  }>(`SELECT * FROM identity.tenant_accept_invitation($1, $2)`, [
    sha256Hex(rawToken),
    newPasswordHash,
  ]);
  return res.rows[0] ?? null;
}

export async function createTenantResetToken(
  pool: Pool,
  userId: string,
  rawToken: string,
  expiresAt: Date,
): Promise<void> {
  await pool.query(`SELECT identity.tenant_create_reset_token($1, $2, $3)`, [
    userId,
    sha256Hex(rawToken),
    expiresAt.toISOString(),
  ]);
}

export async function lookupTenantResetToken(pool: Pool, rawToken: string) {
  const res = await pool.query<{
    token_id: string;
    user_id: string;
    expires_at: Date;
    consumed_at: Date | null;
    revoked_at: Date | null;
  }>(`SELECT * FROM identity.tenant_lookup_reset_token($1)`, [sha256Hex(rawToken)]);
  return res.rows[0] ?? null;
}

export async function consumeTenantResetToken(
  pool: Pool,
  rawToken: string,
  newPasswordHash: string,
) {
  const res = await pool.query<{
    user_id: string;
    normalized_email: string;
    display_name: string;
    credential_version: number;
  }>(`SELECT * FROM identity.tenant_consume_reset_token($1, $2)`, [
    sha256Hex(rawToken),
    newPasswordHash,
  ]);
  return res.rows[0] ?? null;
}
