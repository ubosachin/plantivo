import type { ServerConfig } from "@plantivo/config/server";
import type {
  AuthSecuritySeverity,
  AuthenticationRealm,
  LoginAttemptHistoryItem,
  MfaConfirmResult,
  MfaSetupChallengePayload,
  PaginatedResult,
  SecurityEventItem,
  SessionDeviceSummary,
} from "@plantivo/contracts";
import { withTenantTransaction, withUserTransaction } from "@plantivo/database";
import type { Pool, PoolClient } from "pg";

import { AppError } from "../../../../common/errors.js";
import { generateMfaEnrollmentSecret, verifyTotpCodeWithReplayCheck } from "../mfa/mfa.service.js";
import {
  dispatchEmailQueueItems,
  queueAuthEmailNotification,
  type AuthEmailQueuePayload,
  type EnqueueAuthEmailFn,
} from "../notifications/email-queue.service.js";
import {
  assertPasswordCompliesWithPolicy,
  hashPassword,
  verifyPassword,
} from "../passwords/password.service.js";
import {
  clearAuthFailureCounter,
  assertNotAuthRestricted,
  buildScopeKeyHash,
  recordAuthFailureCounter,
} from "../rate-limit/restriction.service.js";
import { generateAndStoreRecoveryCodes } from "../recovery/recovery.service.js";
import {
  recordAuthSecurityEventInTx,
  type ClientDeviceMetadata,
} from "../security-events/security-event.service.js";
import {
  listActiveUserSessions,
  rotateSessionInTx,
  type CreatedSessionResult,
} from "../sessions/session.service.js";

export interface ScopedAccountActor {
  realm: AuthenticationRealm;
  userId: string;
  normalizedEmail: string;
  displayName: string;
  tenantId: string | null;
  companyId: string | null;
  platformMembershipId: string | null;
  sessionId: string;
  authenticatedAt: string;
  lastReauthenticatedAt: string | null;
  employeeCode?: string | null | undefined;
}

async function runInActorScope<T>(
  pool: Pool,
  actor: ScopedAccountActor,
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  if (actor.realm === "PLATFORM") {
    return withUserTransaction(pool, actor.userId, async ({ client }) => fn(client));
  }
  if (!actor.tenantId) {
    throw new AppError({
      statusCode: 403,
      code: "TENANT_NOT_FOUND",
      message: "Tenant scope is required.",
    });
  }
  return withTenantTransaction(
    pool,
    {
      tenantId: actor.tenantId,
      companyId: actor.companyId,
      userId: actor.userId,
      scopeLevel: actor.companyId ? "COMPANY" : "TENANT",
    },
    async ({ client }) => fn(client),
  );
}

export function assertRecentAuthentication(
  actor: Pick<ScopedAccountActor, "realm" | "authenticatedAt" | "lastReauthenticatedAt">,
  config: ServerConfig,
  customWindowMinutes?: number,
): void {
  const windowMinutes =
    customWindowMinutes ??
    (actor.realm === "PLATFORM" ? config.PLATFORM_REAUTH_MINUTES : config.TENANT_REAUTH_MINUTES);
  const authTime = new Date(actor.authenticatedAt).getTime();
  const reauthTime = actor.lastReauthenticatedAt
    ? new Date(actor.lastReauthenticatedAt).getTime()
    : 0;
  const latestVerifiedMs = Math.max(authTime, reauthTime);

  if (Date.now() - latestVerifiedMs > windowMinutes * 60 * 1000) {
    throw new AppError({
      statusCode: 403,
      code: "REAUTHENTICATION_REQUIRED",
      message: "Please confirm your current password before performing this security action.",
    });
  }
}

export async function reauthenticateSession(params: {
  pool: Pool;
  actor: ScopedAccountActor;
  password: string;
  device: ClientDeviceMetadata;
  requestId: string;
  config: ServerConfig;
}): Promise<CreatedSessionResult> {
  const scopeHash = buildScopeKeyHash({
    realm: params.actor.realm,
    scopeType: "REAUTHENTICATION",
    identifier: params.actor.userId,
    config: params.config,
  });

  await assertNotAuthRestricted({
    pool: params.pool,
    realm: params.actor.realm,
    scopeType: "REAUTHENTICATION",
    keyHashes: [scopeHash],
  });

  const credRow = await runInActorScope(params.pool, params.actor, async (client) => {
    const res = await client.query<{
      password_hash: string;
      credential_version: number;
    }>(
      `SELECT password_hash, credential_version
       FROM identity.user_credentials
       WHERE user_id = $1 AND authentication_realm = $2
       LIMIT 1`,
      [params.actor.userId, params.actor.realm],
    );
    return res.rows[0] ?? null;
  });

  const valid = credRow ? await verifyPassword(credRow.password_hash, params.password) : false;
  if (!valid || !credRow) {
    await recordAuthFailureCounter({
      pool: params.pool,
      realm: params.actor.realm,
      scopeType: "REAUTHENTICATION",
      keyHashes: [scopeHash],
      threshold: params.config.LOGIN_FAILURE_THRESHOLD,
      restrictionMinutes: params.config.LOGIN_RESTRICTION_MINUTES,
      userId: params.actor.userId,
      tenantId: params.actor.tenantId,
    });
    throw new AppError({
      statusCode: 401,
      code: "INVALID_CREDENTIALS",
      message: "Current password verification failed.",
    });
  }

  await clearAuthFailureCounter({
    pool: params.pool,
    realm: params.actor.realm,
    scopeType: "REAUTHENTICATION",
    keyHashes: [scopeHash],
  });

  const idleMinutes =
    params.actor.realm === "PLATFORM"
      ? params.config.PLATFORM_SESSION_IDLE_MINUTES
      : params.config.TENANT_SESSION_IDLE_MINUTES;
  const absoluteHours =
    params.actor.realm === "PLATFORM"
      ? params.config.PLATFORM_SESSION_ABSOLUTE_HOURS
      : params.config.TENANT_SESSION_ABSOLUTE_HOURS;

  return runInActorScope(params.pool, params.actor, async (client) => {
    const rotated = await rotateSessionInTx(client, {
      oldSessionId: params.actor.sessionId,
      realm: params.actor.realm,
      userId: params.actor.userId,
      tenantId: params.actor.tenantId,
      activeCompanyId: params.actor.companyId,
      platformMembershipId: params.actor.platformMembershipId,
      authenticationLevel: "REAUTHENTICATED",
      credentialVersion: credRow.credential_version,
      device: params.device,
      idleMinutes,
      absoluteHours,
      config: params.config,
      reason: "REAUTHENTICATION",
      lastReauthenticatedAt: new Date(),
    });

    await recordAuthSecurityEventInTx(client, {
      realm: params.actor.realm,
      userId: params.actor.userId,
      tenantId: params.actor.tenantId,
      companyId: params.actor.companyId,
      eventType: "AUTH_REAUTHENTICATED",
      severity: "info",
      requestId: params.requestId,
      entityType: "session",
      entityId: rotated.sessionId,
      outcome: "success",
    });

    return rotated;
  });
}

export async function changePasswordAuthenticated(params: {
  pool: Pool;
  actor: ScopedAccountActor;
  currentPassword: string;
  newPassword: string;
  device: ClientDeviceMetadata;
  requestId: string;
  config: ServerConfig;
  enqueueEmailJob?: EnqueueAuthEmailFn | undefined;
}): Promise<CreatedSessionResult> {
  assertPasswordCompliesWithPolicy(params.newPassword, {
    email: params.actor.normalizedEmail,
    ...(params.actor.employeeCode ? { employeeCode: params.actor.employeeCode } : {}),
  });

  const credRow = await runInActorScope(params.pool, params.actor, async (client) => {
    const res = await client.query<{
      password_hash: string;
      credential_version: number;
    }>(
      `SELECT password_hash, credential_version
       FROM identity.user_credentials
       WHERE user_id = $1 AND authentication_realm = $2
       LIMIT 1`,
      [params.actor.userId, params.actor.realm],
    );
    return res.rows[0] ?? null;
  });

  const validCurrent = credRow
    ? await verifyPassword(credRow.password_hash, params.currentPassword)
    : false;
  if (!validCurrent || !credRow) {
    throw new AppError({
      statusCode: 401,
      code: "INVALID_CREDENTIALS",
      message: "Current password is incorrect.",
    });
  }

  const nextHash = await hashPassword(params.newPassword, params.config);
  const nextVersion = credRow.credential_version + 1;
  const idleMinutes =
    params.actor.realm === "PLATFORM"
      ? params.config.PLATFORM_SESSION_IDLE_MINUTES
      : params.config.TENANT_SESSION_IDLE_MINUTES;
  const absoluteHours =
    params.actor.realm === "PLATFORM"
      ? params.config.PLATFORM_SESSION_ABSOLUTE_HOURS
      : params.config.TENANT_SESSION_ABSOLUTE_HOURS;

  const emailsToSend: AuthEmailQueuePayload[] = [];

  const rotated = await runInActorScope(params.pool, params.actor, async (client) => {
    await client.query(
      `UPDATE identity.user_credentials
       SET password_hash = $1,
           password_changed_at = now(),
           must_change_password = false,
           credential_version = $2,
           updated_at = now()
       WHERE user_id = $3 AND authentication_realm = $4`,
      [nextHash, nextVersion, params.actor.userId, params.actor.realm],
    );

    const mfaRes = await client.query<{ id: string }>(
      `SELECT id FROM identity.mfa_factors
       WHERE user_id = $1 AND authentication_realm = $2 AND status = 'ACTIVE'
       LIMIT 1`,
      [params.actor.userId, params.actor.realm],
    );
    const hasMfa = mfaRes.rows.length > 0;

    // Revoke all other sessions in this realm cleanly
    await params.pool.query(
      `SELECT identity.revoke_sessions_in_realm($1, $2, 'PASSWORD_CHANGED_OTHER_SESSIONS', $3)`,
      [params.actor.realm, params.actor.userId, params.actor.sessionId],
    );

    // Rotate the caller's session with the new credential_version
    const nextSession = await rotateSessionInTx(client, {
      oldSessionId: params.actor.sessionId,
      realm: params.actor.realm,
      userId: params.actor.userId,
      tenantId: params.actor.tenantId,
      activeCompanyId: params.actor.companyId,
      platformMembershipId: params.actor.platformMembershipId,
      authenticationLevel: hasMfa ? "MFA_VERIFIED" : "REAUTHENTICATED",
      credentialVersion: nextVersion,
      device: params.device,
      idleMinutes,
      absoluteHours,
      config: params.config,
      reason: "PASSWORD_CHANGED",
      lastReauthenticatedAt: new Date(),
    });

    await recordAuthSecurityEventInTx(client, {
      realm: params.actor.realm,
      userId: params.actor.userId,
      tenantId: params.actor.tenantId,
      companyId: params.actor.companyId,
      eventType: "AUTH_PASSWORD_CHANGED",
      severity: "warning",
      requestId: params.requestId,
      entityType: "user_credentials",
      entityId: params.actor.userId,
      outcome: "success",
      safeMetadata: { credentialVersion: nextVersion },
    });

    const mail = await queueAuthEmailNotification({
      client,
      config: params.config,
      realm: params.actor.realm,
      tenantId: params.actor.tenantId,
      templateKey: "PASSWORD_CHANGED",
      toEmail: params.actor.normalizedEmail,
      recipientName: params.actor.displayName,
      requestId: params.requestId,
    });
    emailsToSend.push(mail);

    return nextSession;
  });

  await dispatchEmailQueueItems(params.enqueueEmailJob, emailsToSend);
  return rotated;
}

export async function listSessionsForActor(
  pool: Pool,
  actor: ScopedAccountActor,
): Promise<SessionDeviceSummary[]> {
  return runInActorScope(pool, actor, (client) =>
    listActiveUserSessions(client, {
      realm: actor.realm,
      userId: actor.userId,
      tenantId: actor.tenantId,
      currentSessionId: actor.sessionId,
    }),
  );
}

export async function revokeSingleSessionForActor(params: {
  pool: Pool;
  actor: ScopedAccountActor;
  targetSessionId: string;
  requestId: string;
  config: ServerConfig;
}): Promise<{ revokedSelf: boolean }> {
  if (params.targetSessionId !== params.actor.sessionId) {
    assertRecentAuthentication(params.actor, params.config);
  }

  return runInActorScope(params.pool, params.actor, async (client) => {
    const res = await client.query<{ id: string }>(
      `UPDATE identity.sessions
       SET revoked_at = now(),
           revocation_reason = 'USER_DEVICE_LOGOUT',
           updated_at = now()
       WHERE id = $1
         AND user_id = $2
         AND authentication_realm = $3
         AND revoked_at IS NULL
       RETURNING id`,
      [params.targetSessionId, params.actor.userId, params.actor.realm],
    );

    if (res.rows.length === 0) {
      throw new AppError({
        statusCode: 404,
        code: "SESSION_REVOKED",
        message: "Target session was not found or is already signed out.",
      });
    }

    await recordAuthSecurityEventInTx(client, {
      realm: params.actor.realm,
      userId: params.actor.userId,
      tenantId: params.actor.tenantId,
      companyId: params.actor.companyId,
      eventType: "AUTH_SESSION_REVOKED",
      severity: "info",
      requestId: params.requestId,
      entityType: "session",
      entityId: params.targetSessionId,
      outcome: "success",
      safeMetadata: { revokedSelf: params.targetSessionId === params.actor.sessionId },
    });

    return { revokedSelf: params.targetSessionId === params.actor.sessionId };
  });
}

export async function revokeOtherSessionsForActor(params: {
  pool: Pool;
  actor: ScopedAccountActor;
  requestId: string;
  config: ServerConfig;
}): Promise<{ revokedCount: number }> {
  assertRecentAuthentication(params.actor, params.config);

  const countRes = await params.pool.query<{ revoked_count: number }>(
    `SELECT identity.revoke_sessions_in_realm($1, $2, 'USER_REVOKE_OTHER_DEVICES', $3) AS revoked_count`,
    [params.actor.realm, params.actor.userId, params.actor.sessionId],
  );
  const revokedCount = countRes.rows[0]?.revoked_count ?? 0;

  await runInActorScope(params.pool, params.actor, async (client) => {
    await recordAuthSecurityEventInTx(client, {
      realm: params.actor.realm,
      userId: params.actor.userId,
      tenantId: params.actor.tenantId,
      companyId: params.actor.companyId,
      eventType: "AUTH_SESSION_REVOKED",
      severity: "warning",
      requestId: params.requestId,
      entityType: "session",
      entityId: params.actor.userId,
      outcome: "success",
      safeMetadata: { action: "revoke_others", revokedCount },
    });
  });

  return { revokedCount };
}

export async function logoutCurrentOrAllForActor(params: {
  pool: Pool;
  actor: ScopedAccountActor;
  allDevices: boolean;
  requestId: string;
}): Promise<void> {
  if (params.allDevices) {
    await params.pool.query(`SELECT identity.revoke_sessions_in_realm($1, $2, 'USER_LOGOUT_ALL')`, [
      params.actor.realm,
      params.actor.userId,
    ]);
  } else {
    await runInActorScope(params.pool, params.actor, async (client) => {
      await client.query(
        `UPDATE identity.sessions
         SET revoked_at = now(), revocation_reason = 'USER_LOGOUT', updated_at = now()
         WHERE id = $1 AND user_id = $2 AND authentication_realm = $3`,
        [params.actor.sessionId, params.actor.userId, params.actor.realm],
      );
    });
  }

  await runInActorScope(params.pool, params.actor, async (client) => {
    await recordAuthSecurityEventInTx(client, {
      realm: params.actor.realm,
      userId: params.actor.userId,
      tenantId: params.actor.tenantId,
      companyId: params.actor.companyId,
      eventType: params.allDevices ? "AUTH_LOGOUT_ALL" : "AUTH_LOGOUT",
      severity: "info",
      requestId: params.requestId,
      entityType: "session",
      entityId: params.actor.sessionId,
      outcome: "success",
    });
  }).catch(() => undefined);
}

export async function getLoginHistoryForActor(params: {
  pool: Pool;
  actor: ScopedAccountActor;
  page: number;
  pageSize: number;
  outcome: "all" | "success" | "failure" | "restricted";
  from?: string | undefined;
  to?: string | undefined;
}): Promise<PaginatedResult<LoginAttemptHistoryItem>> {
  const offset = (params.page - 1) * params.pageSize;
  const appLabel = params.actor.realm === "PLATFORM" ? "Plantivo Console" : "Plantivo ERP";

  return runInActorScope(params.pool, params.actor, async (client) => {
    const conditions: string[] = [`authentication_realm = $1`, `user_id = $2`];
    const values: unknown[] = [params.actor.realm, params.actor.userId];
    let idx = 3;

    if (params.outcome !== "all") {
      conditions.push(`outcome = $${idx}`);
      values.push(params.outcome);
      idx += 1;
    }
    if (params.from) {
      conditions.push(`attempted_at >= $${idx}::timestamptz`);
      values.push(params.from);
      idx += 1;
    }
    if (params.to) {
      conditions.push(`attempted_at <= $${idx}::timestamptz`);
      values.push(params.to);
      idx += 1;
    }

    const whereSql = conditions.join(" AND ");
    const countRes = await client.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM identity.login_attempts WHERE ${whereSql}`,
      values,
    );
    const total = Number(countRes.rows[0]?.count ?? "0");

    const rowsRes = await client.query<{
      id: string;
      attempted_at: Date;
      authentication_realm: AuthenticationRealm;
      browser_family: string;
      operating_system: string;
      device_label: string;
      outcome: "success" | "failure" | "restricted";
      failure_category: string | null;
      network_reference: string;
    }>(
      `SELECT id, attempted_at, authentication_realm, browser_family, operating_system, device_label,
              outcome, failure_category, network_reference
       FROM identity.login_attempts
       WHERE ${whereSql}
       ORDER BY attempted_at DESC
       LIMIT $${idx} OFFSET $${idx + 1}`,
      [...values, params.pageSize, offset],
    );

    return {
      items: rowsRes.rows.map((r) => ({
        id: r.id,
        attemptedAt: new Date(r.attempted_at).toISOString(),
        authenticationRealm: r.authentication_realm,
        applicationLabel: appLabel,
        browserFamily: r.browser_family,
        operatingSystem: r.operating_system,
        deviceLabel: r.device_label,
        outcome: r.outcome,
        failureCategory: r.failure_category,
        networkReference: r.network_reference,
        eventType:
          r.outcome === "success"
            ? "SIGN_IN_SUCCEEDED"
            : r.outcome === "restricted"
              ? "SIGN_IN_RESTRICTED"
              : "SIGN_IN_FAILED",
      })),
      total,
      page: params.page,
      pageSize: params.pageSize,
      totalPages: Math.max(1, Math.ceil(total / params.pageSize)),
    };
  });
}

export async function getSecurityEventsForActor(params: {
  pool: Pool;
  actor: ScopedAccountActor;
  page: number;
  pageSize: number;
}): Promise<PaginatedResult<SecurityEventItem>> {
  const offset = (params.page - 1) * params.pageSize;

  return runInActorScope(params.pool, params.actor, async (client) => {
    const countRes = await client.query<{ count: string }>(
      `SELECT count(*)::text AS count
       FROM identity.security_events
       WHERE authentication_realm = $1 AND user_id = $2`,
      [params.actor.realm, params.actor.userId],
    );
    const total = Number(countRes.rows[0]?.count ?? "0");

    const rowsRes = await client.query<{
      id: string;
      created_at: Date;
      authentication_realm: AuthenticationRealm;
      event_type: string;
      severity: AuthSecuritySeverity;
      request_id: string;
      safe_metadata: Record<string, unknown>;
    }>(
      `SELECT id, created_at, authentication_realm, event_type, severity, request_id, safe_metadata
       FROM identity.security_events
       WHERE authentication_realm = $1 AND user_id = $2
       ORDER BY created_at DESC
       LIMIT $3 OFFSET $4`,
      [params.actor.realm, params.actor.userId, params.pageSize, offset],
    );

    return {
      items: rowsRes.rows.map((r) => ({
        id: r.id,
        createdAt: new Date(r.created_at).toISOString(),
        authenticationRealm: r.authentication_realm,
        eventType: r.event_type,
        severity: r.severity,
        requestId: r.request_id,
        safeMetadata: r.safe_metadata ?? {},
      })),
      total,
      page: params.page,
      pageSize: params.pageSize,
      totalPages: Math.max(1, Math.ceil(total / params.pageSize)),
    };
  });
}

export async function setupPendingMfaFactorInTx(
  client: PoolClient,
  params: {
    userId: string;
    normalizedEmail: string;
    realm: AuthenticationRealm;
    config: ServerConfig;
    allowWhenAlreadyActive: boolean;
  },
): Promise<{ factorId: string; setupPayload: MfaSetupChallengePayload }> {
  const existingActive = await client.query<{ id: string }>(
    `SELECT id FROM identity.mfa_factors
     WHERE user_id = $1 AND authentication_realm = $2 AND status = 'ACTIVE'
     LIMIT 1`,
    [params.userId, params.realm],
  );

  if (existingActive.rows.length > 0 && !params.allowWhenAlreadyActive) {
    throw new AppError({
      statusCode: 409,
      code: "MFA_INVALID_CODE",
      message:
        "An active authenticator is already configured. Use authenticator replacement instead.",
    });
  }

  // Cancel any unconfirmed pending factors
  await client.query(
    `UPDATE identity.mfa_factors
     SET status = 'REVOKED', updated_at = now()
     WHERE user_id = $1 AND authentication_realm = $2 AND status = 'PENDING'`,
    [params.userId, params.realm],
  );

  const generated = await generateMfaEnrollmentSecret({
    userId: params.userId,
    normalizedEmail: params.normalizedEmail,
    realm: params.realm,
    config: params.config,
  });

  const insertRes = await client.query<{ id: string }>(
    `INSERT INTO identity.mfa_factors (
      user_id,
      authentication_realm,
      factor_type,
      encrypted_secret,
      encryption_key_version,
      status
    ) VALUES ($1, $2, 'TOTP', $3, $4, 'PENDING')
    RETURNING id`,
    [params.userId, params.realm, generated.encryptedSecret, generated.encryptionKeyVersion],
  );

  return {
    factorId: insertRes.rows[0]!.id,
    setupPayload: generated.setupPayload,
  };
}

export async function confirmPendingMfaFactorInTx(
  client: PoolClient,
  params: {
    userId: string;
    realm: AuthenticationRealm;
    submittedCode: string;
    config: ServerConfig;
    requestId: string;
    tenantId?: string | null;
    companyId?: string | null;
  },
): Promise<{ recoveryCodes: string[]; replacedExisting: boolean }> {
  const pendingRes = await client.query<{
    id: string;
    encrypted_secret: string;
    encryption_key_version: string;
  }>(
    `SELECT id, encrypted_secret, encryption_key_version
     FROM identity.mfa_factors
     WHERE user_id = $1 AND authentication_realm = $2 AND status = 'PENDING'
     ORDER BY created_at DESC
     LIMIT 1`,
    [params.userId, params.realm],
  );

  const pending = pendingRes.rows[0];
  if (!pending) {
    throw new AppError({
      statusCode: 400,
      code: "MFA_INVALID_CODE",
      message: "No pending authenticator setup was found. Start MFA setup again.",
    });
  }

  const verification = verifyTotpCodeWithReplayCheck({
    encryptedSecret: pending.encrypted_secret,
    encryptionKeyVersion: pending.encryption_key_version,
    userId: params.userId,
    realm: params.realm,
    submittedCode: params.submittedCode,
    lastAcceptedTimeStep: null,
    config: params.config,
  });

  if (!verification.valid) {
    throw new AppError({
      statusCode: 401,
      code: "MFA_INVALID_CODE",
      message:
        "The 6-digit verification code did not match. Verify your authenticator clock and try again.",
    });
  }

  const prevRes = await client.query<{ id: string }>(
    `UPDATE identity.mfa_factors
     SET status = 'REVOKED', updated_at = now()
     WHERE user_id = $1 AND authentication_realm = $2 AND status = 'ACTIVE'
     RETURNING id`,
    [params.userId, params.realm],
  );
  const replacedExisting = prevRes.rows.length > 0;

  await client.query(
    `UPDATE identity.mfa_factors
     SET status = 'ACTIVE',
         verified_at = now(),
         last_used_at = now(),
         last_accepted_time_step = $1,
         updated_at = now()
     WHERE id = $2`,
    [verification.acceptedTimeStep, pending.id],
  );

  const recoveryCodes = await generateAndStoreRecoveryCodes(client, {
    userId: params.userId,
    realm: params.realm,
    count: 10,
  });

  await recordAuthSecurityEventInTx(client, {
    realm: params.realm,
    userId: params.userId,
    tenantId: params.tenantId ?? null,
    companyId: params.companyId ?? null,
    eventType: replacedExisting ? "AUTH_MFA_REPLACED" : "AUTH_MFA_ENROLLED",
    severity: "info",
    requestId: params.requestId,
    entityType: "mfa_factor",
    entityId: pending.id,
    outcome: "success",
  });

  return { recoveryCodes, replacedExisting };
}

export async function beginMfaSetupForAuthenticatedActor(params: {
  pool: Pool;
  actor: ScopedAccountActor;
  allowReplacement: boolean;
  currentPassword?: string | undefined;
  config: ServerConfig;
}): Promise<MfaSetupChallengePayload> {
  if (params.allowReplacement) {
    assertRecentAuthentication(params.actor, params.config);
    if (!params.currentPassword) {
      throw new AppError({
        statusCode: 400,
        code: "VALIDATION_ERROR",
        message: "Current password is required to replace your authenticator device.",
      });
    }
    const valid = await runInActorScope(params.pool, params.actor, async (client) => {
      const cred = await client.query<{ password_hash: string }>(
        `SELECT password_hash FROM identity.user_credentials
         WHERE user_id = $1 AND authentication_realm = $2 LIMIT 1`,
        [params.actor.userId, params.actor.realm],
      );
      if (!cred.rows[0]) return false;
      return verifyPassword(cred.rows[0].password_hash, params.currentPassword!);
    });
    if (!valid) {
      throw new AppError({
        statusCode: 401,
        code: "INVALID_CREDENTIALS",
        message: "Current password verification failed.",
      });
    }
  }

  return runInActorScope(params.pool, params.actor, async (client) => {
    const res = await setupPendingMfaFactorInTx(client, {
      userId: params.actor.userId,
      normalizedEmail: params.actor.normalizedEmail,
      realm: params.actor.realm,
      config: params.config,
      allowWhenAlreadyActive: params.allowReplacement,
    });
    return res.setupPayload;
  });
}

export async function confirmMfaForAuthenticatedActor(params: {
  pool: Pool;
  actor: ScopedAccountActor;
  code: string;
  device: ClientDeviceMetadata;
  requestId: string;
  config: ServerConfig;
  enqueueEmailJob?: EnqueueAuthEmailFn | undefined;
}): Promise<{ result: MfaConfirmResult; rotatedSession: CreatedSessionResult }> {
  const emailsToSend: AuthEmailQueuePayload[] = [];
  const idleMinutes =
    params.actor.realm === "PLATFORM"
      ? params.config.PLATFORM_SESSION_IDLE_MINUTES
      : params.config.TENANT_SESSION_IDLE_MINUTES;
  const absoluteHours =
    params.actor.realm === "PLATFORM"
      ? params.config.PLATFORM_SESSION_ABSOLUTE_HOURS
      : params.config.TENANT_SESSION_ABSOLUTE_HOURS;

  const outcome = await runInActorScope(params.pool, params.actor, async (client) => {
    const { recoveryCodes, replacedExisting } = await confirmPendingMfaFactorInTx(client, {
      userId: params.actor.userId,
      realm: params.actor.realm,
      submittedCode: params.code,
      config: params.config,
      requestId: params.requestId,
      tenantId: params.actor.tenantId,
      companyId: params.actor.companyId,
    });

    const credRes = await client.query<{ credential_version: number }>(
      `SELECT credential_version FROM identity.user_credentials
       WHERE user_id = $1 AND authentication_realm = $2 LIMIT 1`,
      [params.actor.userId, params.actor.realm],
    );
    const credVersion = credRes.rows[0]?.credential_version ?? 1;

    const rotatedSession = await rotateSessionInTx(client, {
      oldSessionId: params.actor.sessionId,
      realm: params.actor.realm,
      userId: params.actor.userId,
      tenantId: params.actor.tenantId,
      activeCompanyId: params.actor.companyId,
      platformMembershipId: params.actor.platformMembershipId,
      authenticationLevel: "MFA_VERIFIED",
      credentialVersion: credVersion,
      device: params.device,
      idleMinutes,
      absoluteHours,
      config: params.config,
      reason: replacedExisting ? "MFA_REPLACED" : "MFA_ENROLLED",
      lastReauthenticatedAt: new Date(),
    });

    const mail = await queueAuthEmailNotification({
      client,
      config: params.config,
      realm: params.actor.realm,
      tenantId: params.actor.tenantId,
      templateKey: replacedExisting ? "MFA_REPLACED" : "MFA_ENABLED",
      toEmail: params.actor.normalizedEmail,
      recipientName: params.actor.displayName,
      requestId: params.requestId,
    });
    emailsToSend.push(mail);

    return {
      result: {
        enabled: true,
        recoveryCodes,
        recoveryCodesRemaining: recoveryCodes.length,
        rotatedSession: true,
      },
      rotatedSession,
    };
  });

  await dispatchEmailQueueItems(params.enqueueEmailJob, emailsToSend);
  return outcome;
}

export async function regenerateRecoveryCodesForActor(params: {
  pool: Pool;
  actor: ScopedAccountActor;
  requestId: string;
  config: ServerConfig;
}): Promise<string[]> {
  assertRecentAuthentication(params.actor, params.config);

  return runInActorScope(params.pool, params.actor, async (client) => {
    const activeFactor = await client.query<{ id: string }>(
      `SELECT id FROM identity.mfa_factors
       WHERE user_id = $1 AND authentication_realm = $2 AND status = 'ACTIVE' LIMIT 1`,
      [params.actor.userId, params.actor.realm],
    );
    if (activeFactor.rows.length === 0) {
      throw new AppError({
        statusCode: 400,
        code: "MFA_INVALID_CODE",
        message: "Enable two-factor authentication before generating recovery codes.",
      });
    }

    const codes = await generateAndStoreRecoveryCodes(client, {
      userId: params.actor.userId,
      realm: params.actor.realm,
      count: 10,
    });

    await recordAuthSecurityEventInTx(client, {
      realm: params.actor.realm,
      userId: params.actor.userId,
      tenantId: params.actor.tenantId,
      companyId: params.actor.companyId,
      eventType: "AUTH_MFA_RECOVERY_REGENERATED",
      severity: "warning",
      requestId: params.requestId,
      entityType: "mfa_recovery_codes",
      entityId: params.actor.userId,
      outcome: "success",
    });

    return codes;
  });
}
