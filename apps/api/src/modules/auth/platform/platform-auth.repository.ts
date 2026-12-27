import type { PlatformRole } from "@plantivo/contracts";
import { sha256Hex } from "@plantivo/database";
import type { Pool, PoolClient } from "pg";

export interface PlatformAuthUserRow {
  userId: string;
  normalizedEmail: string;
  displayName: string;
  userStatus: string;
  platformMembershipId: string | null;
  platformRole: PlatformRole | null;
  membershipStatus: string | null;
  validFrom: Date | null;
  validUntil: Date | null;
  passwordHash: string | null;
  passwordChangedAt: Date | null;
  mustChangePassword: boolean;
  credentialVersion: number | null;
  lastLoginAt: Date | null;
}

export async function lookupPlatformUserByEmail(
  pool: Pool,
  normalizedEmail: string,
): Promise<PlatformAuthUserRow | null> {
  const res = await pool.query<{
    user_id: string;
    normalized_email: string;
    display_name: string;
    user_status: string;
    platform_membership_id: string | null;
    platform_role: PlatformRole | null;
    membership_status: string | null;
    valid_from: Date | null;
    valid_until: Date | null;
    password_hash: string | null;
    password_changed_at: Date | null;
    must_change_password: boolean;
    credential_version: number | null;
    last_login_at: Date | null;
  }>(`SELECT * FROM identity.platform_lookup_auth_user($1)`, [normalizedEmail]);

  const row = res.rows[0];
  if (!row) return null;
  return {
    userId: row.user_id,
    normalizedEmail: row.normalized_email,
    displayName: row.display_name,
    userStatus: row.user_status,
    platformMembershipId: row.platform_membership_id,
    platformRole: row.platform_role,
    membershipStatus: row.membership_status,
    validFrom: row.valid_from ? new Date(row.valid_from) : null,
    validUntil: row.valid_until ? new Date(row.valid_until) : null,
    passwordHash: row.password_hash,
    passwordChangedAt: row.password_changed_at ? new Date(row.password_changed_at) : null,
    mustChangePassword: row.must_change_password,
    credentialVersion: row.credential_version,
    lastLoginAt: row.last_login_at ? new Date(row.last_login_at) : null,
  };
}

export async function getActivePlatformMfaFactor(client: PoolClient, userId: string) {
  const res = await client.query<{
    id: string;
    encrypted_secret: string;
    encryption_key_version: string;
    last_accepted_time_step: string | number | null;
  }>(
    `SELECT id, encrypted_secret, encryption_key_version, last_accepted_time_step
     FROM identity.mfa_factors
     WHERE user_id = $1 AND authentication_realm = 'PLATFORM' AND status = 'ACTIVE'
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

export async function lookupPlatformInvitationByToken(pool: Pool, rawToken: string) {
  const res = await pool.query<{
    invitation_id: string;
    user_id: string;
    normalized_email: string;
    display_name: string;
    user_status: string;
    platform_membership_id: string;
    platform_role: PlatformRole;
    membership_status: string;
    intended_role_summary: string;
    has_credentials: boolean;
    has_active_mfa: boolean;
    expires_at: Date;
    accepted_at: Date | null;
    revoked_at: Date | null;
  }>(`SELECT * FROM identity.platform_lookup_invitation($1)`, [sha256Hex(rawToken)]);
  return res.rows[0] ?? null;
}

export async function acceptPlatformInvitation(
  pool: Pool,
  rawToken: string,
  newPasswordHash: string | null,
) {
  const res = await pool.query<{
    invitation_id: string;
    user_id: string;
    normalized_email: string;
    display_name: string;
    platform_membership_id: string;
    platform_role: PlatformRole;
  }>(`SELECT * FROM identity.platform_accept_invitation($1, $2)`, [
    sha256Hex(rawToken),
    newPasswordHash,
  ]);
  return res.rows[0] ?? null;
}

export async function createPlatformResetToken(
  pool: Pool,
  userId: string,
  rawToken: string,
  expiresAt: Date,
): Promise<void> {
  await pool.query(`SELECT identity.platform_create_reset_token($1, $2, $3)`, [
    userId,
    sha256Hex(rawToken),
    expiresAt.toISOString(),
  ]);
}

export async function lookupPlatformResetToken(pool: Pool, rawToken: string) {
  const res = await pool.query<{
    token_id: string;
    user_id: string;
    expires_at: Date;
    consumed_at: Date | null;
    revoked_at: Date | null;
  }>(`SELECT * FROM identity.platform_lookup_reset_token($1)`, [sha256Hex(rawToken)]);
  return res.rows[0] ?? null;
}

export async function consumePlatformResetToken(
  pool: Pool,
  rawToken: string,
  newPasswordHash: string,
) {
  const res = await pool.query<{
    user_id: string;
    normalized_email: string;
    display_name: string;
    credential_version: number;
  }>(`SELECT * FROM identity.platform_consume_reset_token($1, $2)`, [
    sha256Hex(rawToken),
    newPasswordHash,
  ]);
  return res.rows[0] ?? null;
}
