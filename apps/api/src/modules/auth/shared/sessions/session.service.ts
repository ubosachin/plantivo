import type { ServerConfig } from "@plantivo/config/server";
import type {
  AuthenticatedPrincipal,
  AuthenticationLevel,
  AuthenticationRealm,
  AuthorizedPlantOption,
  MembershipContext,
  PlatformPrincipal,
  PlatformRole,
  ResourceScopeType,
  SessionDeviceSummary,
} from "@plantivo/contracts";
import {
  generateOpaqueToken,
  sha256Hex,
  withTenantTransaction,
  withUserTransaction,
} from "@plantivo/database";
import { resolveTenantFromHost } from "@plantivo/tenancy";
import type { Request, Response } from "express";
import type { Pool, PoolClient } from "pg";

import { AppError } from "../../../../common/errors.js";
import { computeSessionCsrfToken, readCookieValue } from "../csrf/csrf.service.js";
import {
  extractClientDeviceMetadata,
  recordAuthSecurityEventInTx,
  type ClientDeviceMetadata,
} from "../security-events/security-event.service.js";

export function getRealmCookieName(realm: AuthenticationRealm, config: ServerConfig): string {
  return realm === "PLATFORM"
    ? config.PLATFORM_SESSION_COOKIE_NAME
    : config.TENANT_SESSION_COOKIE_NAME;
}

export function setRealmSessionCookie(params: {
  res: Response;
  realm: AuthenticationRealm;
  rawSessionToken: string;
  absoluteExpiresAt: Date;
  config: ServerConfig;
}): void {
  const cookieName = getRealmCookieName(params.realm, params.config);
  // Host-only cookie (never set Domain attribute)
  params.res.cookie(cookieName, params.rawSessionToken, {
    httpOnly: true,
    secure: params.config.AUTH_COOKIE_SECURE,
    sameSite: "lax",
    path: "/",
    expires: params.absoluteExpiresAt,
  });
}

export function clearRealmSessionCookie(params: {
  res: Response;
  realm: AuthenticationRealm;
  config: ServerConfig;
}): void {
  const cookieName = getRealmCookieName(params.realm, params.config);
  params.res.clearCookie(cookieName, {
    httpOnly: true,
    secure: params.config.AUTH_COOKIE_SECURE,
    sameSite: "lax",
    path: "/",
  });
}

export interface CreatedSessionResult {
  sessionId: string;
  rawSessionToken: string;
  csrfToken: string;
  csrfTokenHash: string;
  idleExpiresAt: Date;
  absoluteExpiresAt: Date;
}

export async function createSessionInTx(
  client: PoolClient,
  params: {
    realm: AuthenticationRealm;
    userId: string;
    tenantId: string | null;
    activeCompanyId: string | null;
    platformMembershipId: string | null;
    authenticationLevel: AuthenticationLevel;
    credentialVersion: number;
    device: ClientDeviceMetadata;
    idleMinutes: number;
    absoluteHours: number;
    config: ServerConfig;
    lastReauthenticatedAt?: Date | null;
  },
): Promise<CreatedSessionResult> {
  const rawSessionToken = generateOpaqueToken(32); // 256 bits of CSPRNG randomness
  const sessionTokenHash = sha256Hex(rawSessionToken);
  const csrfSecretNonce = generateOpaqueToken(32);

  const now = new Date();
  const absoluteExpiresAt = new Date(now.getTime() + params.absoluteHours * 60 * 60 * 1000);
  const rawIdle = new Date(now.getTime() + params.idleMinutes * 60 * 1000);
  const idleExpiresAt = rawIdle < absoluteExpiresAt ? rawIdle : absoluteExpiresAt;

  const res = await client.query<{ id: string }>(
    `INSERT INTO identity.sessions (
      user_id,
      authentication_realm,
      tenant_id,
      active_company_id,
      platform_membership_id,
      session_token_hash,
      csrf_token_hash,
      authentication_level,
      credential_version,
      device_label,
      browser_family,
      operating_system,
      network_reference,
      authenticated_at,
      last_reauthenticated_at,
      last_activity_at,
      idle_expires_at,
      absolute_expires_at
    ) VALUES (
      $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13,
      now(), $14, now(), $15, $16
    ) RETURNING id`,
    [
      params.userId,
      params.realm,
      params.realm === "PLATFORM" ? null : params.tenantId,
      params.realm === "PLATFORM" ? null : params.activeCompanyId,
      params.realm === "PLATFORM" ? params.platformMembershipId : null,
      sessionTokenHash,
      csrfSecretNonce,
      params.authenticationLevel,
      params.credentialVersion,
      params.device.deviceLabel,
      params.device.browserFamily,
      params.device.operatingSystem,
      params.device.networkReference,
      params.lastReauthenticatedAt ? params.lastReauthenticatedAt.toISOString() : null,
      idleExpiresAt.toISOString(),
      absoluteExpiresAt.toISOString(),
    ],
  );

  const sessionId = res.rows[0]!.id;
  const csrfToken = computeSessionCsrfToken({
    realm: params.realm,
    sessionId,
    csrfTokenHash: csrfSecretNonce,
    secret: params.config.STORAGE_SIGNING_SECRET,
  });

  return {
    sessionId,
    rawSessionToken,
    csrfToken,
    csrfTokenHash: csrfSecretNonce,
    idleExpiresAt,
    absoluteExpiresAt,
  };
}

export async function rotateSessionInTx(
  client: PoolClient,
  params: {
    oldSessionId: string;
    realm: AuthenticationRealm;
    userId: string;
    tenantId: string | null;
    activeCompanyId: string | null;
    platformMembershipId: string | null;
    authenticationLevel: AuthenticationLevel;
    credentialVersion: number;
    device: ClientDeviceMetadata;
    idleMinutes: number;
    absoluteHours: number;
    config: ServerConfig;
    reason: string;
    lastReauthenticatedAt?: Date | null;
  },
): Promise<CreatedSessionResult> {
  await client.query(
    `UPDATE identity.sessions
     SET revoked_at = now(),
         revocation_reason = $1,
         updated_at = now()
     WHERE id = $2
       AND user_id = $3
       AND authentication_realm = $4
       AND revoked_at IS NULL`,
    [params.reason, params.oldSessionId, params.userId, params.realm],
  );

  return createSessionInTx(client, params);
}

export interface LoadedPlatformSession {
  principal: PlatformPrincipal;
  csrfTokenHash: string;
  lastLoginAt: string | null;
  passwordChangedAt: string | null;
  mustChangePassword: boolean;
  recoveryCodesRemaining: number;
  deviceLabel: string;
  browserFamily: string;
  operatingSystem: string;
  networkReference: string;
  lastActivityAt: string;
  idleExpiresAt: string;
  absoluteExpiresAt: string;
}

export async function resolvePlatformSessionFromRequest(params: {
  req: Request;
  platformPool: Pool;
  config: ServerConfig;
  touchActivity?: boolean;
}): Promise<LoadedPlatformSession | null> {
  const rawToken = readCookieValue(params.req, params.config.PLATFORM_SESSION_COOKIE_NAME);
  if (!rawToken) return null;

  const tokenHash = sha256Hex(rawToken);
  const res = await params.platformPool.query<{
    session_id: string;
    user_id: string;
    normalized_email: string;
    display_name: string;
    user_status: string;
    platform_membership_id: string;
    platform_role: PlatformRole;
    membership_status: string;
    authentication_level: AuthenticationLevel;
    credential_version: number;
    current_credential_version: number;
    password_changed_at: Date | null;
    must_change_password: boolean;
    last_login_at: Date | null;
    csrf_token_hash: string;
    device_label: string;
    browser_family: string;
    operating_system: string;
    network_reference: string;
    authenticated_at: Date;
    last_reauthenticated_at: Date | null;
    last_activity_at: Date;
    idle_expires_at: Date;
    absolute_expires_at: Date;
    revoked_at: Date | null;
    revocation_reason: string | null;
  }>(`SELECT * FROM identity.platform_lookup_session($1)`, [tokenHash]);

  const row = res.rows[0];
  if (!row) return null;

  if (row.revoked_at) {
    throw new AppError({
      statusCode: 401,
      code: "SESSION_REVOKED",
      message: "This session has been signed out or revoked.",
    });
  }

  const nowMs = Date.now();
  if (
    new Date(row.idle_expires_at).getTime() <= nowMs ||
    new Date(row.absolute_expires_at).getTime() <= nowMs
  ) {
    await withUserTransaction(params.platformPool, row.user_id, async ({ client }) => {
      await client.query(
        `UPDATE identity.sessions SET revoked_at = now(), revocation_reason = 'SESSION_EXPIRED', updated_at = now()
         WHERE id = $1 AND revoked_at IS NULL`,
        [row.session_id],
      );
      await recordAuthSecurityEventInTx(client, {
        realm: "PLATFORM",
        userId: row.user_id,
        eventType: "AUTH_SESSION_EXPIRED",
        severity: "info",
        requestId: params.req.requestId,
        entityType: "session",
        entityId: row.session_id,
        outcome: "denied",
      });
    }).catch(() => undefined);

    throw new AppError({
      statusCode: 401,
      code: "SESSION_EXPIRED",
      message: "Your Plantivo Console session has expired. Please sign in again.",
    });
  }

  if (row.credential_version !== row.current_credential_version) {
    throw new AppError({
      statusCode: 401,
      code: "SESSION_REVOKED",
      message: "Credentials changed; please sign in again.",
    });
  }

  if (row.user_status !== "active" || row.membership_status !== "active") {
    await params.platformPool
      .query(
        `SELECT identity.revoke_sessions_in_realm('PLATFORM', $1, 'ACCOUNT_OR_MEMBERSHIP_INACTIVE')`,
        [row.user_id],
      )
      .catch(() => undefined);
    throw new AppError({
      statusCode: 403,
      code:
        row.user_status === "suspended" || row.membership_status === "suspended"
          ? "ACCOUNT_SUSPENDED"
          : "MEMBERSHIP_INACTIVE",
      message: "Your platform administrator access is suspended or inactive.",
    });
  }

  return withUserTransaction(params.platformPool, row.user_id, async ({ client }) => {
    const mfaRes = await client.query<{ id: string }>(
      `SELECT id FROM identity.mfa_factors
       WHERE user_id = $1 AND authentication_realm = 'PLATFORM' AND status = 'ACTIVE'
       LIMIT 1`,
      [row.user_id],
    );
    const recRes = await client.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM identity.mfa_recovery_codes
       WHERE user_id = $1 AND authentication_realm = 'PLATFORM' AND consumed_at IS NULL`,
      [row.user_id],
    );

    const mfaEnabled = mfaRes.rows.length > 0;
    let effectiveIdle = new Date(row.idle_expires_at);

    if (params.touchActivity !== false) {
      const policyRes = await client.query<{ session_idle_minutes: number }>(
        `SELECT session_idle_minutes FROM identity.authentication_policies
         WHERE policy_scope = 'PLATFORM' LIMIT 1`,
      );
      const idleMinutes =
        policyRes.rows[0]?.session_idle_minutes ?? params.config.PLATFORM_SESSION_IDLE_MINUTES;
      const nextIdleCandidate = new Date(nowMs + idleMinutes * 60 * 1000);
      const absEnd = new Date(row.absolute_expires_at);
      effectiveIdle = nextIdleCandidate < absEnd ? nextIdleCandidate : absEnd;

      await client.query(
        `UPDATE identity.sessions
         SET last_activity_at = now(),
             idle_expires_at = $1,
             updated_at = now()
         WHERE id = $2 AND user_id = $3 AND authentication_realm = 'PLATFORM'`,
        [effectiveIdle.toISOString(), row.session_id, row.user_id],
      );
    }

    const principal: PlatformPrincipal = {
      principalType: "PLATFORM_ADMIN",
      userId: row.user_id,
      normalizedEmail: row.normalized_email,
      displayName: row.display_name,
      platformRole: row.platform_role,
      status: "active",
      platformMembershipId: row.platform_membership_id,
      sessionId: row.session_id,
      authenticationLevel: row.authentication_level,
      authenticatedAt: new Date(row.authenticated_at).toISOString(),
      lastReauthenticatedAt: row.last_reauthenticated_at
        ? new Date(row.last_reauthenticated_at).toISOString()
        : null,
      mfaEnabled,
    };

    return {
      principal,
      csrfTokenHash: row.csrf_token_hash,
      lastLoginAt: row.last_login_at ? new Date(row.last_login_at).toISOString() : null,
      passwordChangedAt: row.password_changed_at
        ? new Date(row.password_changed_at).toISOString()
        : null,
      mustChangePassword: row.must_change_password,
      recoveryCodesRemaining: Number(recRes.rows[0]?.count ?? "0"),
      deviceLabel: row.device_label,
      browserFamily: row.browser_family,
      operatingSystem: row.operating_system,
      networkReference: row.network_reference,
      lastActivityAt: new Date().toISOString(),
      idleExpiresAt: effectiveIdle.toISOString(),
      absoluteExpiresAt: new Date(row.absolute_expires_at).toISOString(),
    };
  });
}

export interface LoadedTenantSession {
  principal: AuthenticatedPrincipal;
  csrfTokenHash: string;
  tenantCode: string;
  tenantSlug: string;
  tenantDisplayName: string;
  tenantStatus: string;
  tenantTimezone: string;
  preferredDisplayName: string | null;
  avatarObjectKey: string | null;
  avatarUpdatedAt: string | null;
  activePlant: AuthorizedPlantOption | null;
  availablePlants: AuthorizedPlantOption[];
  consolidatedPlantViewAllowed: boolean;
  lastLoginAt: string | null;
  passwordChangedAt: string | null;
  mustChangePassword: boolean;
  recoveryCodesRemaining: number;
  deviceLabel: string;
  browserFamily: string;
  operatingSystem: string;
  networkReference: string;
  lastActivityAt: string;
  idleExpiresAt: string;
  absoluteExpiresAt: string;
}

export async function resolveTenantSessionFromRequest(params: {
  req: Request;
  tenantPool: Pool;
  config: ServerConfig;
  touchActivity?: boolean;
}): Promise<LoadedTenantSession | null> {
  const rawToken = readCookieValue(params.req, params.config.TENANT_SESSION_COOKIE_NAME);
  if (!rawToken) return null;

  const tokenHash = sha256Hex(rawToken);
  const res = await params.tenantPool.query<{
    session_id: string;
    user_id: string;
    normalized_email: string;
    display_name: string;
    user_status: string;
    tenant_id: string;
    tenant_code: string;
    tenant_slug: string;
    tenant_display_name: string;
    tenant_status: string;
    tenant_timezone: string;
    active_company_id: string | null;
    authentication_level: AuthenticationLevel;
    credential_version: number;
    current_credential_version: number;
    password_changed_at: Date | null;
    must_change_password: boolean;
    last_login_at: Date | null;
    csrf_token_hash: string;
    device_label: string;
    browser_family: string;
    operating_system: string;
    network_reference: string;
    authenticated_at: Date;
    last_reauthenticated_at: Date | null;
    last_activity_at: Date;
    idle_expires_at: Date;
    absolute_expires_at: Date;
    revoked_at: Date | null;
    revocation_reason: string | null;
  }>(`SELECT * FROM identity.tenant_lookup_session($1)`, [tokenHash]);

  const row = res.rows[0];
  if (!row) return null;

  if (row.revoked_at) {
    throw new AppError({
      statusCode: 401,
      code: "SESSION_REVOKED",
      message: "Your workspace session has been signed out or revoked.",
    });
  }

  const nowMs = Date.now();
  if (
    new Date(row.idle_expires_at).getTime() <= nowMs ||
    new Date(row.absolute_expires_at).getTime() <= nowMs
  ) {
    await withTenantTransaction(
      params.tenantPool,
      {
        tenantId: row.tenant_id,
        companyId: row.active_company_id,
        userId: row.user_id,
        scopeLevel: row.active_company_id ? "COMPANY" : "TENANT",
      },
      async ({ client }) => {
        await client.query(
          `UPDATE identity.sessions SET revoked_at = now(), revocation_reason = 'SESSION_EXPIRED', updated_at = now()
           WHERE id = $1 AND revoked_at IS NULL`,
          [row.session_id],
        );
        await recordAuthSecurityEventInTx(client, {
          realm: "TENANT",
          userId: row.user_id,
          tenantId: row.tenant_id,
          companyId: row.active_company_id,
          eventType: "AUTH_SESSION_EXPIRED",
          severity: "info",
          requestId: params.req.requestId,
          entityType: "session",
          entityId: row.session_id,
          outcome: "denied",
        });
      },
    ).catch(() => undefined);

    throw new AppError({
      statusCode: 401,
      code: "SESSION_EXPIRED",
      message: "Your session has expired. Please sign in again.",
    });
  }

  if (row.credential_version !== row.current_credential_version) {
    throw new AppError({
      statusCode: 401,
      code: "SESSION_REVOKED",
      message: "Credentials updated; please sign in again.",
    });
  }

  // Host binding check: if request arrived on a tenant subdomain/custom domain,
  // it MUST match the session's bound tenant!
  if (params.req.effectiveHost) {
    const hostResolution = await resolveTenantFromHost(
      params.tenantPool,
      params.req.effectiveHost,
      params.config,
    );
    if (hostResolution.hostKind === "TENANT") {
      if (!hostResolution.tenant || hostResolution.tenant.tenantId !== row.tenant_id) {
        throw new AppError({
          statusCode: 403,
          code: "CROSS_TENANT_ACCESS_DENIED",
          message: "Session is bound to a different organization hostname.",
        });
      }
    }
  }

  if (row.user_status !== "active") {
    await params.tenantPool
      .query(`SELECT identity.revoke_sessions_in_realm('TENANT', $1, 'ACCOUNT_INACTIVE')`, [
        row.user_id,
      ])
      .catch(() => undefined);
    throw new AppError({
      statusCode: 403,
      code: row.user_status === "suspended" ? "ACCOUNT_SUSPENDED" : "ACCOUNT_INACTIVE",
      message: "Your user account is currently suspended or inactive.",
    });
  }

  if (row.tenant_status === "SUSPENDED" || row.tenant_status === "ARCHIVED") {
    throw new AppError({
      statusCode: 403,
      code: row.tenant_status === "ARCHIVED" ? "TENANT_ARCHIVED" : "TENANT_SUSPENDED",
      message: "This organization workspace is currently suspended or archived.",
    });
  }

  // Load membership, company memberships, roles, MFA status, and update sliding timeout inside tenant RLS transaction
  return withTenantTransaction(
    params.tenantPool,
    {
      tenantId: row.tenant_id,
      companyId: row.active_company_id,
      userId: row.user_id,
      scopeLevel: "TENANT",
    },
    async ({ client }) => {
      const tmRes = await client.query<{
        id: string;
        membership_type: "MEMBER" | "ADMIN" | "OWNER";
        status: string;
      }>(
        `SELECT id, membership_type, status
         FROM identity.tenant_memberships
         WHERE tenant_id = $1 AND user_id = $2
         LIMIT 1`,
        [row.tenant_id, row.user_id],
      );
      const tm = tmRes.rows[0];
      if (!tm || tm.status !== "active") {
        await client.query(
          `UPDATE identity.sessions SET revoked_at = now(), revocation_reason = 'MEMBERSHIP_INACTIVE', updated_at = now()
           WHERE id = $1`,
          [row.session_id],
        );
        throw new AppError({
          statusCode: 403,
          code: "MEMBERSHIP_INACTIVE",
          message: "Your membership in this organization is no longer active.",
        });
      }

      const cmRes = await client.query<{
        id: string;
        company_id: string;
        status: string;
      }>(
        `SELECT cm.id, cm.company_id, cm.status
         FROM identity.company_memberships cm
         INNER JOIN core.companies c ON c.tenant_id = cm.tenant_id AND c.id = cm.company_id
         WHERE cm.tenant_id = $1 AND cm.user_id = $2 AND c.status = 'active'`,
        [row.tenant_id, row.user_id],
      );

      if (row.active_company_id) {
        const activeCm = cmRes.rows.find((c) => c.company_id === row.active_company_id);
        if (!activeCm || activeCm.status !== "active") {
          throw new AppError({
            statusCode: 403,
            code: "MEMBERSHIP_INACTIVE",
            message: "Your access to the selected company is inactive or suspended.",
          });
        }
      }

      const uraRes = await client.query<{
        role_id: string;
        role_code: string;
        scope_type: ResourceScopeType;
        company_id: string | null;
        plant_id: string | null;
        permission_code: string | null;
      }>(
        `SELECT r.id AS role_id, r.role_code, ura.scope_type, ura.company_id, ura.plant_id, p.permission_code
         FROM identity.user_role_assignments ura
         INNER JOIN identity.roles r ON r.id = ura.role_id AND r.tenant_id = ura.tenant_id
         LEFT JOIN identity.role_permissions rp ON rp.role_id = r.id AND rp.tenant_id = ura.tenant_id
         LEFT JOIN identity.permissions p ON p.id = rp.permission_id
         WHERE ura.tenant_id = $1
           AND ura.tenant_membership_id = $2
           AND r.status = 'active'
           AND ura.valid_from <= now()
           AND (ura.valid_until IS NULL OR ura.valid_until > now())`,
        [row.tenant_id, tm.id],
      );

      const roleMap = new Map<string, MembershipContext["roleAssignments"][number]>();
      for (const u of uraRes.rows) {
        const key = `${u.role_id}:${u.scope_type}:${u.company_id ?? ""}:${u.plant_id ?? ""}`;
        let entry = roleMap.get(key);
        if (!entry) {
          entry = {
            roleId: u.role_id,
            roleCode: u.role_code,
            scopeType: u.scope_type,
            companyId: u.company_id,
            plantId: u.plant_id,
            permissions: [],
          };
          roleMap.set(key, entry);
        }
        if (u.permission_code && !entry.permissions.includes(u.permission_code)) {
          entry.permissions.push(u.permission_code);
        }
      }

      const plantRes = row.active_company_id
        ? await client.query<{
            id: string;
            company_id: string;
            plant_code: string;
            name: string;
            branch_id: string | null;
            branch_code: string | null;
            branch_name: string | null;
            status: "active" | "inactive";
          }>(
            `SELECT p.id, p.company_id, p.plant_code, p.name, p.branch_id,
                    b.branch_code, b.name AS branch_name, p.status
             FROM core.plants p
             LEFT JOIN core.branches b ON b.tenant_id = p.tenant_id AND b.company_id = p.company_id AND b.id = p.branch_id
             WHERE p.tenant_id = $1 AND p.company_id = $2 AND p.status = 'active'
             ORDER BY p.plant_code ASC`,
            [row.tenant_id, row.active_company_id],
          )
        : { rows: [] };

      const sessPlantRes = await client.query<{ active_plant_id: string | null }>(
        `SELECT active_plant_id FROM identity.sessions WHERE id = $1 LIMIT 1`,
        [row.session_id],
      );
      const sessionPlantId = sessPlantRes.rows[0]?.active_plant_id ?? null;

      const rolesArr = Array.from(roleMap.values());
      const hasBroadPlantAccess =
        tm.membership_type === "OWNER" ||
        tm.membership_type === "ADMIN" ||
        rolesArr.some(
          (ra) =>
            ra.scopeType === "TENANT" ||
            (ra.scopeType === "COMPANY" && ra.companyId === row.active_company_id),
        );

      const explicitPlantIds = new Set<string>(
        rolesArr
          .filter(
            (ra) =>
              ra.scopeType === "PLANT" &&
              ra.plantId &&
              (!row.active_company_id || ra.companyId === row.active_company_id),
          )
          .map((ra) => ra.plantId!),
      );

      const allCompanyPlants: AuthorizedPlantOption[] = plantRes.rows.map((p) => ({
        plantId: p.id,
        companyId: p.company_id,
        plantCode: p.plant_code,
        name: p.name,
        branchId: p.branch_id,
        branchCode: p.branch_code,
        branchName: p.branch_name,
        status: p.status,
      }));

      const availablePlants = hasBroadPlantAccess
        ? allCompanyPlants
        : allCompanyPlants.filter((p) => explicitPlantIds.has(p.plantId));
      const consolidatedPlantViewAllowed = hasBroadPlantAccess;

      let activePlantId: string | null = null;
      let activePlant: AuthorizedPlantOption | null = null;
      if (sessionPlantId) {
        const matched = availablePlants.find((p) => p.plantId === sessionPlantId);
        if (matched) {
          activePlantId = matched.plantId;
          activePlant = matched;
        } else {
          await client.query(
            `UPDATE identity.sessions SET active_plant_id = NULL, updated_at = now()
             WHERE id = $1 AND user_id = $2 AND tenant_id = $3`,
            [row.session_id, row.user_id, row.tenant_id],
          );
        }
      }
      if (!activePlantId && availablePlants.length === 1 && !consolidatedPlantViewAllowed) {
        activePlant = availablePlants[0] ?? null;
        activePlantId = activePlant?.plantId ?? null;
      }

      const prefProfileRes = await client.query<{
        preferred_display_name: string | null;
        avatar_object_key: string | null;
        updated_at: Date;
      }>(
        `SELECT preferred_display_name, avatar_object_key, updated_at
         FROM workspace.user_preferences
         WHERE tenant_id = $1 AND user_id = $2
         LIMIT 1`,
        [row.tenant_id, row.user_id],
      );
      const prefProfile = prefProfileRes.rows[0];

      let employeeCode: string | null = null;
      if (row.active_company_id) {
        const eiRes = await client.query<{ employee_code: string }>(
          `SELECT ei.employee_code
           FROM identity.employee_identifiers ei
           INNER JOIN identity.company_memberships cm ON cm.id = ei.company_membership_id
           WHERE ei.tenant_id = $1 AND ei.company_id = $2 AND cm.user_id = $3 AND ei.status = 'active'
           LIMIT 1`,
          [row.tenant_id, row.active_company_id, row.user_id],
        );
        employeeCode = eiRes.rows[0]?.employee_code ?? null;
      }

      const [mfaRes, recRes, policyRes] = await Promise.all([
        client.query<{ id: string }>(
          `SELECT id FROM identity.mfa_factors
           WHERE user_id = $1 AND authentication_realm = 'TENANT' AND status = 'ACTIVE'
           LIMIT 1`,
          [row.user_id],
        ),
        client.query<{ count: string }>(
          `SELECT count(*)::text AS count FROM identity.mfa_recovery_codes
           WHERE user_id = $1 AND authentication_realm = 'TENANT' AND consumed_at IS NULL`,
          [row.user_id],
        ),
        client.query<{
          mfa_required: boolean;
          mfa_required_for_admin_roles: boolean;
          session_idle_minutes: number;
        }>(
          `SELECT mfa_required, mfa_required_for_admin_roles, session_idle_minutes
           FROM identity.authentication_policies
           WHERE policy_scope = 'TENANT' AND tenant_id = $1 LIMIT 1`,
          [row.tenant_id],
        ),
      ]);

      const mfaEnabled = mfaRes.rows.length > 0;
      const tenantPolicy = policyRes.rows[0];
      const hasAdminRole =
        tm.membership_type === "OWNER" ||
        tm.membership_type === "ADMIN" ||
        Array.from(roleMap.values()).some((r) =>
          /ADMIN|OWNER|FINANCE|HR_ADMIN|IT_ADMIN/i.test(r.roleCode),
        );
      const mfaRequiredByPolicy = Boolean(
        tenantPolicy?.mfa_required || (tenantPolicy?.mfa_required_for_admin_roles && hasAdminRole),
      );

      let effectiveIdle = new Date(row.idle_expires_at);
      if (params.touchActivity !== false) {
        const idleMinutes = Math.min(
          params.config.TENANT_SESSION_IDLE_MINUTES,
          tenantPolicy?.session_idle_minutes ?? params.config.TENANT_SESSION_IDLE_MINUTES,
        );
        const nextIdleCandidate = new Date(nowMs + idleMinutes * 60 * 1000);
        const absEnd = new Date(row.absolute_expires_at);
        effectiveIdle = nextIdleCandidate < absEnd ? nextIdleCandidate : absEnd;

        await client.query(
          `UPDATE identity.sessions
           SET last_activity_at = now(),
               idle_expires_at = $1,
               updated_at = now()
           WHERE id = $2 AND user_id = $3 AND tenant_id = $4 AND authentication_realm = 'TENANT'`,
          [effectiveIdle.toISOString(), row.session_id, row.user_id, row.tenant_id],
        );
      }

      const principal: AuthenticatedPrincipal = {
        principalType: "TENANT_USER",
        userId: row.user_id,
        normalizedEmail: row.normalized_email,
        displayName: row.display_name,
        activeTenantId: row.tenant_id,
        activeCompanyId: row.active_company_id,
        activePlantId,
        membership: {
          tenantMembershipId: tm.id,
          tenantId: row.tenant_id,
          membershipType: tm.membership_type,
          status: "active",
          companyMemberships: cmRes.rows.map((cm) => ({
            companyMembershipId: cm.id,
            companyId: cm.company_id,
            status: cm.status as "active" | "inactive" | "suspended",
          })),
          roleAssignments: Array.from(roleMap.values()),
        },
        sessionId: row.session_id,
        authenticationLevel: row.authentication_level,
        authenticatedAt: new Date(row.authenticated_at).toISOString(),
        lastReauthenticatedAt: row.last_reauthenticated_at
          ? new Date(row.last_reauthenticated_at).toISOString()
          : null,
        employeeCode,
        mfaEnabled,
        mfaRequiredByPolicy,
      };

      return {
        principal,
        csrfTokenHash: row.csrf_token_hash,
        tenantCode: row.tenant_code,
        tenantSlug: row.tenant_slug,
        tenantDisplayName: row.tenant_display_name,
        tenantStatus: row.tenant_status,
        tenantTimezone: row.tenant_timezone,
        preferredDisplayName: prefProfile?.preferred_display_name ?? null,
        avatarObjectKey: prefProfile?.avatar_object_key ?? null,
        avatarUpdatedAt: prefProfile?.updated_at
          ? new Date(prefProfile.updated_at).toISOString()
          : null,
        activePlant,
        availablePlants,
        consolidatedPlantViewAllowed,
        lastLoginAt: row.last_login_at ? new Date(row.last_login_at).toISOString() : null,
        passwordChangedAt: row.password_changed_at
          ? new Date(row.password_changed_at).toISOString()
          : null,
        mustChangePassword: row.must_change_password,
        recoveryCodesRemaining: Number(recRes.rows[0]?.count ?? "0"),
        deviceLabel: row.device_label,
        browserFamily: row.browser_family,
        operatingSystem: row.operating_system,
        networkReference: row.network_reference,
        lastActivityAt: new Date().toISOString(),
        idleExpiresAt: effectiveIdle.toISOString(),
        absoluteExpiresAt: new Date(row.absolute_expires_at).toISOString(),
      };
    },
  );
}

export async function listActiveUserSessions(
  client: PoolClient,
  params: {
    realm: AuthenticationRealm;
    userId: string;
    tenantId?: string | null;
    currentSessionId: string;
  },
): Promise<SessionDeviceSummary[]> {
  const rows =
    params.realm === "PLATFORM"
      ? (
          await client.query<{
            id: string;
            device_label: string;
            browser_family: string;
            operating_system: string;
            network_reference: string;
            authentication_level: AuthenticationLevel;
            active_company_id: string | null;
            active_company_name: string | null;
            authenticated_at: Date;
            last_activity_at: Date;
            idle_expires_at: Date;
            absolute_expires_at: Date;
            revoked_at: Date | null;
          }>(
            `SELECT s.id, s.device_label, s.browser_family, s.operating_system, s.network_reference,
                    s.authentication_level, NULL::uuid AS active_company_id, NULL::text AS active_company_name,
                    s.authenticated_at, s.last_activity_at, s.idle_expires_at, s.absolute_expires_at, s.revoked_at
             FROM identity.sessions s
             WHERE s.authentication_realm = 'PLATFORM'
               AND s.user_id = $1
               AND s.revoked_at IS NULL
               AND s.idle_expires_at > now()
               AND s.absolute_expires_at > now()
             ORDER BY s.last_activity_at DESC`,
            [params.userId],
          )
        ).rows
      : (
          await client.query<{
            id: string;
            device_label: string;
            browser_family: string;
            operating_system: string;
            network_reference: string;
            authentication_level: AuthenticationLevel;
            active_company_id: string | null;
            active_company_name: string | null;
            authenticated_at: Date;
            last_activity_at: Date;
            idle_expires_at: Date;
            absolute_expires_at: Date;
            revoked_at: Date | null;
          }>(
            `SELECT s.id, s.device_label, s.browser_family, s.operating_system, s.network_reference,
                    s.authentication_level, s.active_company_id, c.display_name AS active_company_name,
                    s.authenticated_at, s.last_activity_at, s.idle_expires_at, s.absolute_expires_at, s.revoked_at
             FROM identity.sessions s
             LEFT JOIN core.companies c ON c.tenant_id = s.tenant_id AND c.id = s.active_company_id
             WHERE s.authentication_realm = 'TENANT'
               AND s.user_id = $1
               AND s.tenant_id = $2
               AND s.revoked_at IS NULL
               AND s.idle_expires_at > now()
               AND s.absolute_expires_at > now()
             ORDER BY s.last_activity_at DESC`,
            [params.userId, params.tenantId],
          )
        ).rows;

  return rows.map((r) => ({
    sessionId: r.id,
    deviceLabel: r.device_label,
    browserFamily: r.browser_family,
    operatingSystem: r.operating_system,
    networkReference: r.network_reference,
    authenticationLevel: r.authentication_level,
    activeCompanyId: r.active_company_id,
    activeCompanyName: r.active_company_name,
    authenticatedAt: new Date(r.authenticated_at).toISOString(),
    lastActivityAt: new Date(r.last_activity_at).toISOString(),
    idleExpiresAt: new Date(r.idle_expires_at).toISOString(),
    absoluteExpiresAt: new Date(r.absolute_expires_at).toISOString(),
    status: "active",
    isCurrent: r.id === params.currentSessionId,
  }));
}

export function getDeviceMetadataFromRequest(req: Request): ClientDeviceMetadata {
  return extractClientDeviceMetadata(req);
}
