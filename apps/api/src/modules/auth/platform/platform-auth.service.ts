import type { ServerConfig } from "@plantivo/config/server";
import type {
  AuthStepResponse,
  InvitationVerificationResponse,
  MfaConfirmResult,
  MfaSetupChallengePayload,
} from "@plantivo/contracts";
import { generateOpaqueToken, maskEmailForLogs, withUserTransaction } from "@plantivo/database";
import { normalizeAuthEmail } from "@plantivo/validation";
import type { Pool, PoolClient } from "pg";

import { AppError } from "../../../common/errors.js";
import {
  confirmPendingMfaFactorInTx,
  setupPendingMfaFactorInTx,
} from "../shared/account/account-security.service.js";
import {
  consumeChallengeAtomic,
  createChallenge,
  lookupChallengeByRawToken,
  recordFailedChallengeAttempt,
} from "../shared/challenges/challenge.service.js";
import {
  assertTotpVerifiedResult,
  verifyTotpCodeWithReplayCheck,
} from "../shared/mfa/mfa.service.js";
import {
  buildTrustedAppUrl,
  dispatchEmailQueueItems,
  queueAuthEmailNotification,
  type AuthEmailQueuePayload,
  type EnqueueAuthEmailFn,
} from "../shared/notifications/email-queue.service.js";
import {
  assertPasswordCompliesWithPolicy,
  hashPassword,
  needsPasswordRehash,
  verifyPassword,
} from "../shared/passwords/password.service.js";
import {
  applyProgressiveAuthDelay,
  assertNotAuthRestricted,
  buildNetworkScopeHash,
  buildScopeKeyHash,
  clearAuthFailureCounter,
  recordAuthFailureCounter,
} from "../shared/rate-limit/restriction.service.js";
import { consumeRecoveryCodeAtomic } from "../shared/recovery/recovery.service.js";
import {
  recordAuthAttemptAndEventStandalone,
  recordAuthSecurityEventInTx,
  type ClientDeviceMetadata,
} from "../shared/security-events/security-event.service.js";
import {
  createSessionInTx,
  type CreatedSessionResult,
} from "../shared/sessions/session.service.js";

import { resolvePlatformAuthPolicy } from "./platform-auth.policy.js";
import {
  acceptPlatformInvitation,
  consumePlatformResetToken,
  createPlatformResetToken,
  getActivePlatformMfaFactor,
  lookupPlatformInvitationByToken,
  lookupPlatformResetToken,
  lookupPlatformUserByEmail,
} from "./platform-auth.repository.js";

export interface PlatformSessionMintResult {
  step: AuthStepResponse;
  createdSession?: CreatedSessionResult;
}

export async function loginPlatformAccount(params: {
  platformPool: Pool;
  email: string;
  password: string;
  device: ClientDeviceMetadata;
  remoteIp: string | undefined;
  requestId: string;
  config: ServerConfig;
}): Promise<AuthStepResponse> {
  const normalizedEmail = normalizeAuthEmail(params.email);
  const accountKeyHash = buildScopeKeyHash({
    realm: "PLATFORM",
    scopeType: "ACCOUNT",
    identifier: normalizedEmail,
    config: params.config,
  });
  const { networkHash } = buildNetworkScopeHash({
    realm: "PLATFORM",
    ip: params.remoteIp,
    config: params.config,
  });

  try {
    await assertNotAuthRestricted({
      pool: params.platformPool,
      realm: "PLATFORM",
      scopeType: "ACCOUNT",
      keyHashes: [accountKeyHash],
    });
    await assertNotAuthRestricted({
      pool: params.platformPool,
      realm: "PLATFORM",
      scopeType: "NETWORK",
      keyHashes: [networkHash],
    });
  } catch (err) {
    await recordAuthAttemptAndEventStandalone(params.platformPool, {
      realm: "PLATFORM",
      identifierReference: maskEmailForLogs(normalizedEmail),
      device: params.device,
      outcome: "restricted",
      failureCategory: "TEMPORARY_RESTRICTION_ACTIVE",
      eventType: "AUTH_LOGIN_RESTRICTED",
      severity: "high",
      requestId: params.requestId,
    });
    throw err;
  }

  const user = await lookupPlatformUserByEmail(params.platformPool, normalizedEmail);

  const hasValidMembershipAndHash =
    user !== null && user.platformMembershipId !== null && user.passwordHash !== null;

  const passwordValid = hasValidMembershipAndHash
    ? await verifyPassword(user.passwordHash!, params.password)
    : false;

  if (!passwordValid || !user || !user.platformMembershipId) {
    const failureState = await recordAuthFailureCounter({
      pool: params.platformPool,
      realm: "PLATFORM",
      scopeType: "ACCOUNT",
      keyHashes: [accountKeyHash],
      threshold: params.config.LOGIN_FAILURE_THRESHOLD,
      restrictionMinutes: params.config.LOGIN_RESTRICTION_MINUTES,
      userId: user?.userId ?? null,
    });
    await recordAuthFailureCounter({
      pool: params.platformPool,
      realm: "PLATFORM",
      scopeType: "NETWORK",
      keyHashes: [networkHash],
      threshold: params.config.LOGIN_FAILURE_THRESHOLD * 3,
      restrictionMinutes: params.config.LOGIN_RESTRICTION_MINUTES,
    });

    const failureCategory = !user
      ? "UNKNOWN_IDENTITY"
      : !user.platformMembershipId
        ? "MISSING_PLATFORM_MEMBERSHIP"
        : !user.passwordHash
          ? "CREDENTIALS_NOT_SET"
          : "INVALID_PASSWORD";

    await recordAuthAttemptAndEventStandalone(params.platformPool, {
      realm: "PLATFORM",
      userId: user?.userId ?? null,
      identifierReference: maskEmailForLogs(normalizedEmail),
      device: params.device,
      outcome: failureState.newlyRestricted ? "restricted" : "failure",
      failureCategory,
      eventType: failureState.newlyRestricted ? "AUTH_LOGIN_RESTRICTED" : "AUTH_LOGIN_FAILURE",
      severity: failureState.newlyRestricted ? "high" : "warning",
      requestId: params.requestId,
    });

    await applyProgressiveAuthDelay(failureState.maxFailureCount);

    if (failureState.newlyRestricted) {
      throw new AppError({
        statusCode: 429,
        code: "AUTH_TEMPORARILY_RESTRICTED",
        message:
          "Authentication is temporarily restricted due to repeated failed attempts. Please wait before trying again.",
        ...(failureState.restrictedUntil
          ? { details: { retryAt: failureState.restrictedUntil.toISOString() } }
          : {}),
      });
    }

    throw new AppError({
      statusCode: 401,
      code: "INVALID_CREDENTIALS",
      message: "Invalid email address or password.",
    });
  }

  // Enforce active user + active platform membership validity dates
  const now = new Date();
  const membershipWindowValid =
    (!user.validFrom || user.validFrom <= now) && (!user.validUntil || user.validUntil > now);

  if (
    user.userStatus !== "active" ||
    user.membershipStatus !== "active" ||
    !membershipWindowValid
  ) {
    const isInvited = user.userStatus === "invited" || user.membershipStatus === "invited";
    const isSuspended = user.userStatus === "suspended" || user.membershipStatus === "suspended";

    await recordAuthAttemptAndEventStandalone(params.platformPool, {
      realm: "PLATFORM",
      userId: user.userId,
      identifierReference: maskEmailForLogs(normalizedEmail),
      device: params.device,
      outcome: "failure",
      failureCategory: isInvited
        ? "INVITATION_PENDING"
        : isSuspended
          ? "ACCOUNT_SUSPENDED"
          : "MEMBERSHIP_INACTIVE",
      eventType: "AUTH_MEMBERSHIP_INACTIVE",
      severity: "warning",
      requestId: params.requestId,
    });

    if (isInvited) {
      throw new AppError({
        statusCode: 403,
        code: "MEMBERSHIP_INACTIVE",
        message:
          "This administrator account has not been activated yet. Check your invitation link.",
      });
    }

    throw new AppError({
      statusCode: 403,
      code: isSuspended ? "ACCOUNT_SUSPENDED" : "MEMBERSHIP_INACTIVE",
      message: "Your Plantivo Console account is suspended or inactive.",
    });
  }

  await clearAuthFailureCounter({
    pool: params.platformPool,
    realm: "PLATFORM",
    scopeType: "ACCOUNT",
    keyHashes: [accountKeyHash],
  });

  // Upgrade password hash parameters transparently when verified if policy parameters tightened
  const rehashIfNeeded = needsPasswordRehash(user.passwordHash!, params.config)
    ? await hashPassword(params.password, params.config)
    : null;

  return withUserTransaction(params.platformPool, user.userId, async ({ client }) => {
    if (rehashIfNeeded) {
      await client.query(
        `UPDATE identity.user_credentials SET password_hash = $1, updated_at = now()
         WHERE user_id = $2 AND authentication_realm = 'PLATFORM'`,
        [rehashIfNeeded, user.userId],
      );
    }

    const activeFactor = await getActivePlatformMfaFactor(client, user.userId);
    const challengeMeta = {
      platformMembershipId: user.platformMembershipId,
      mustChangePassword: user.mustChangePassword,
      credentialVersion: user.credentialVersion ?? 1,
      identifierReference: maskEmailForLogs(normalizedEmail),
    };

    if (!activeFactor) {
      const challenge = await createChallenge(client, {
        userId: user.userId,
        realm: "PLATFORM",
        challengeType: "MFA_ENROLLMENT",
        metadata: challengeMeta,
        config: params.config,
      });

      return {
        step: "MFA_ENROLLMENT_REQUIRED",
        realm: "PLATFORM",
        challengeToken: challenge.rawToken,
        challengeExpiresAt: challenge.expiresAt.toISOString(),
        redirectTo: "/auth/mfa/setup",
        message: "Multi-factor authentication enrollment is mandatory for Plantivo Console.",
      };
    }

    const challenge = await createChallenge(client, {
      userId: user.userId,
      realm: "PLATFORM",
      challengeType: "MFA_LOGIN",
      metadata: challengeMeta,
      config: params.config,
    });

    return {
      step: "MFA_REQUIRED",
      realm: "PLATFORM",
      challengeToken: challenge.rawToken,
      challengeExpiresAt: challenge.expiresAt.toISOString(),
      redirectTo: "/auth/mfa/verify",
    };
  });
}

export async function verifyPlatformMfaChallenge(params: {
  platformPool: Pool;
  challengeToken: string;
  code: string;
  device: ClientDeviceMetadata;
  requestId: string;
  config: ServerConfig;
  enqueueEmailJob?: EnqueueAuthEmailFn | undefined;
}): Promise<PlatformSessionMintResult> {
  const challenge = await lookupChallengeByRawToken(
    params.platformPool,
    "PLATFORM",
    params.challengeToken,
  );
  if (challenge.challengeType !== "MFA_LOGIN") {
    throw new AppError({
      statusCode: 400,
      code: "CHALLENGE_INVALID",
      message: "Invalid challenge type for MFA verification.",
    });
  }

  const mfaLimitKey = buildScopeKeyHash({
    realm: "PLATFORM",
    scopeType: "MFA",
    identifier: challenge.userId,
    config: params.config,
  });

  await assertNotAuthRestricted({
    pool: params.platformPool,
    realm: "PLATFORM",
    scopeType: "MFA",
    keyHashes: [mfaLimitKey],
  });

  const emailsToSend: AuthEmailQueuePayload[] = [];
  const txOutcome = await withUserTransaction(
    params.platformPool,
    challenge.userId,
    async ({
      client,
    }): Promise<{ ok: true; data: PlatformSessionMintResult } | { ok: false; error: AppError }> => {
      const factor = await getActivePlatformMfaFactor(client, challenge.userId);
      if (!factor) {
        return {
          ok: false,
          error: new AppError({
            statusCode: 400,
            code: "MFA_ENROLLMENT_REQUIRED",
            message: "No active MFA factor found.",
          }),
        };
      }

      const check = verifyTotpCodeWithReplayCheck({
        encryptedSecret: factor.encryptedSecret,
        encryptionKeyVersion: factor.encryptionKeyVersion,
        userId: challenge.userId,
        realm: "PLATFORM",
        submittedCode: params.code,
        lastAcceptedTimeStep: factor.lastAcceptedTimeStep,
        config: params.config,
      });

      if (!check.valid) {
        return {
          ok: false,
          error: new AppError({
            statusCode: 401,
            code: check.replayed ? "MFA_CODE_ALREADY_USED" : "MFA_INVALID_CODE",
            message: check.replayed
              ? "This authenticator code has already been used. Wait for the next 30-second code."
              : "The verification code is invalid or expired.",
          }),
        };
      }

      const consumed = await consumeChallengeAtomic(
        client,
        "PLATFORM",
        params.challengeToken,
        "MFA_LOGIN",
      );
      if (!consumed) {
        return {
          ok: false,
          error: new AppError({
            statusCode: 400,
            code: "CHALLENGE_INVALID",
            message: "MFA verification challenge is no longer valid.",
          }),
        };
      }

      await client.query(
        `UPDATE identity.mfa_factors
         SET last_used_at = now(),
             last_accepted_time_step = $1,
             updated_at = now()
         WHERE id = $2`,
        [check.acceptedTimeStep, factor.id],
      );

      await recordAuthSecurityEventInTx(client, {
        realm: "PLATFORM",
        userId: challenge.userId,
        eventType: "AUTH_MFA_VERIFIED",
        severity: "info",
        requestId: params.requestId,
        entityType: "mfa_factor",
        entityId: factor.id,
        outcome: "success",
      });

      const minted = await finishPlatformPostMfaTx(client, {
        platformPool: params.platformPool,
        userId: challenge.userId,
        metadata: consumed.challengeMetadata,
        device: params.device,
        requestId: params.requestId,
        config: params.config,
        emailsToSend,
      });
      return { ok: true, data: minted };
    },
  );

  if (!txOutcome.ok) {
    await recordFailedChallengeAttempt(params.platformPool, "PLATFORM", params.challengeToken, 5);
    await recordAuthFailureCounter({
      pool: params.platformPool,
      realm: "PLATFORM",
      scopeType: "MFA",
      keyHashes: [mfaLimitKey],
      threshold: params.config.LOGIN_FAILURE_THRESHOLD,
      restrictionMinutes: params.config.LOGIN_RESTRICTION_MINUTES,
      userId: challenge.userId,
    });
    await recordAuthAttemptAndEventStandalone(params.platformPool, {
      realm: "PLATFORM",
      userId: challenge.userId,
      identifierReference: String(challenge.challengeMetadata["identifierReference"] ?? "mfa"),
      device: params.device,
      outcome: "failure",
      failureCategory: txOutcome.error.code,
      eventType: "AUTH_MFA_FAILED",
      severity: "warning",
      requestId: params.requestId,
    });
    throw txOutcome.error;
  }

  await clearAuthFailureCounter({
    pool: params.platformPool,
    realm: "PLATFORM",
    scopeType: "MFA",
    keyHashes: [mfaLimitKey],
  });
  await dispatchEmailQueueItems(params.enqueueEmailJob, emailsToSend);
  return txOutcome.data;
}

export async function verifyPlatformRecoveryChallenge(params: {
  platformPool: Pool;
  challengeToken: string;
  recoveryCode: string;
  device: ClientDeviceMetadata;
  requestId: string;
  config: ServerConfig;
  enqueueEmailJob?: EnqueueAuthEmailFn | undefined;
}): Promise<PlatformSessionMintResult> {
  const challenge = await lookupChallengeByRawToken(
    params.platformPool,
    "PLATFORM",
    params.challengeToken,
  );
  if (challenge.challengeType !== "MFA_LOGIN") {
    throw new AppError({
      statusCode: 400,
      code: "CHALLENGE_INVALID",
      message: "Invalid challenge type for recovery code verification.",
    });
  }

  const mfaLimitKey = buildScopeKeyHash({
    realm: "PLATFORM",
    scopeType: "MFA",
    identifier: challenge.userId,
    config: params.config,
  });

  await assertNotAuthRestricted({
    pool: params.platformPool,
    realm: "PLATFORM",
    scopeType: "MFA",
    keyHashes: [mfaLimitKey],
  });

  const emailsToSend: AuthEmailQueuePayload[] = [];
  let verifyError: AppError | null = null;

  const result = await withUserTransaction(
    params.platformPool,
    challenge.userId,
    async ({ client }) => {
      const recovery = await consumeRecoveryCodeAtomic(client, {
        userId: challenge.userId,
        realm: "PLATFORM",
        submittedCode: params.recoveryCode,
      });

      if (!recovery.consumed) {
        verifyError = new AppError({
          statusCode: 401,
          code: "MFA_INVALID_CODE",
          message: "Invalid or already consumed recovery code.",
        });
        return null;
      }

      const consumed = await consumeChallengeAtomic(
        client,
        "PLATFORM",
        params.challengeToken,
        "MFA_LOGIN",
      );
      if (!consumed) {
        verifyError = new AppError({
          statusCode: 400,
          code: "CHALLENGE_INVALID",
          message: "Challenge is no longer valid.",
        });
        return null;
      }

      const userRow = await client.query<{ normalized_email: string; display_name: string }>(
        `SELECT normalized_email, display_name FROM identity.users WHERE id = $1 LIMIT 1`,
        [challenge.userId],
      );

      await recordAuthSecurityEventInTx(client, {
        realm: "PLATFORM",
        userId: challenge.userId,
        eventType: "AUTH_RECOVERY_CODE_USED",
        severity: "warning",
        requestId: params.requestId,
        entityType: "mfa_recovery_codes",
        entityId: challenge.userId,
        outcome: "success",
        safeMetadata: { remainingCodes: recovery.remainingCount },
      });

      if (userRow.rows[0]) {
        const alertEmail = await queueAuthEmailNotification({
          client,
          config: params.config,
          realm: "PLATFORM",
          templateKey: "RECOVERY_CODE_CONSUMED",
          toEmail: userRow.rows[0].normalized_email,
          recipientName: userRow.rows[0].display_name,
          detailLine: `${recovery.remainingCount} recovery codes remaining`,
          requestId: params.requestId,
        });
        emailsToSend.push(alertEmail);
      }

      return finishPlatformPostMfaTx(client, {
        platformPool: params.platformPool,
        userId: challenge.userId,
        metadata: consumed.challengeMetadata,
        device: params.device,
        requestId: params.requestId,
        config: params.config,
        emailsToSend,
      });
    },
  );

  if (verifyError || !result) {
    await recordFailedChallengeAttempt(params.platformPool, "PLATFORM", params.challengeToken, 5);
    await recordAuthFailureCounter({
      pool: params.platformPool,
      realm: "PLATFORM",
      scopeType: "MFA",
      keyHashes: [mfaLimitKey],
      threshold: params.config.LOGIN_FAILURE_THRESHOLD,
      restrictionMinutes: params.config.LOGIN_RESTRICTION_MINUTES,
      userId: challenge.userId,
    });
    await recordAuthAttemptAndEventStandalone(params.platformPool, {
      realm: "PLATFORM",
      userId: challenge.userId,
      identifierReference: String(challenge.challengeMetadata["identifierReference"] ?? "recovery"),
      device: params.device,
      outcome: "failure",
      failureCategory: "RECOVERY_CODE_INVALID",
      eventType: "AUTH_MFA_FAILED",
      severity: "warning",
      requestId: params.requestId,
    });
    throw (
      verifyError ??
      new AppError({
        statusCode: 401,
        code: "MFA_INVALID_CODE",
        message: "Invalid recovery code.",
      })
    );
  }

  await clearAuthFailureCounter({
    pool: params.platformPool,
    realm: "PLATFORM",
    scopeType: "MFA",
    keyHashes: [mfaLimitKey],
  });
  await dispatchEmailQueueItems(params.enqueueEmailJob, emailsToSend);
  return result;
}

export async function setupPlatformMfaChallenge(params: {
  platformPool: Pool;
  challengeToken: string;
  config: ServerConfig;
}): Promise<MfaSetupChallengePayload> {
  const challenge = await lookupChallengeByRawToken(
    params.platformPool,
    "PLATFORM",
    params.challengeToken,
  );
  if (challenge.challengeType !== "MFA_ENROLLMENT") {
    throw new AppError({
      statusCode: 400,
      code: "CHALLENGE_INVALID",
      message: "Invalid challenge type for MFA setup.",
    });
  }

  return withUserTransaction(params.platformPool, challenge.userId, async ({ client }) => {
    const userRes = await client.query<{ normalized_email: string }>(
      `SELECT normalized_email FROM identity.users WHERE id = $1 LIMIT 1`,
      [challenge.userId],
    );
    const email = userRes.rows[0]?.normalized_email;
    if (!email) {
      throw new AppError({
        statusCode: 404,
        code: "UNAUTHENTICATED",
        message: "Administrator identity could not be loaded.",
      });
    }

    const res = await setupPendingMfaFactorInTx(client, {
      userId: challenge.userId,
      normalizedEmail: email,
      realm: "PLATFORM",
      config: params.config,
      allowWhenAlreadyActive: false,
    });

    return {
      ...res.setupPayload,
      challengeToken: params.challengeToken,
    };
  });
}

export async function confirmPlatformMfaChallenge(params: {
  platformPool: Pool;
  challengeToken: string;
  code: string;
  device: ClientDeviceMetadata;
  requestId: string;
  config: ServerConfig;
  enqueueEmailJob?: EnqueueAuthEmailFn | undefined;
}): Promise<{ confirmResult: MfaConfirmResult; createdSession?: CreatedSessionResult }> {
  const challenge = await lookupChallengeByRawToken(
    params.platformPool,
    "PLATFORM",
    params.challengeToken,
  );
  if (challenge.challengeType !== "MFA_ENROLLMENT") {
    throw new AppError({
      statusCode: 400,
      code: "CHALLENGE_INVALID",
      message: "Invalid challenge type for MFA confirmation.",
    });
  }

  const emailsToSend: AuthEmailQueuePayload[] = [];

  const outcome = await withUserTransaction(
    params.platformPool,
    challenge.userId,
    async ({ client }) => {
      const { recoveryCodes } = await confirmPendingMfaFactorInTx(client, {
        userId: challenge.userId,
        realm: "PLATFORM",
        submittedCode: params.code,
        config: params.config,
        requestId: params.requestId,
      });

      const consumed = await consumeChallengeAtomic(
        client,
        "PLATFORM",
        params.challengeToken,
        "MFA_ENROLLMENT",
      );
      if (!consumed) {
        throw new AppError({
          statusCode: 400,
          code: "CHALLENGE_INVALID",
          message: "Enrollment challenge expired or already completed.",
        });
      }

      const userRes = await client.query<{ normalized_email: string; display_name: string }>(
        `SELECT normalized_email, display_name FROM identity.users WHERE id = $1 LIMIT 1`,
        [challenge.userId],
      );
      if (userRes.rows[0]) {
        emailsToSend.push(
          await queueAuthEmailNotification({
            client,
            config: params.config,
            realm: "PLATFORM",
            templateKey: "MFA_ENABLED",
            toEmail: userRes.rows[0].normalized_email,
            recipientName: userRes.rows[0].display_name,
            requestId: params.requestId,
          }),
        );
      }

      const postMfa = await finishPlatformPostMfaTx(client, {
        platformPool: params.platformPool,
        userId: challenge.userId,
        metadata: consumed.challengeMetadata,
        device: params.device,
        requestId: params.requestId,
        config: params.config,
        emailsToSend,
      });

      return {
        confirmResult: {
          enabled: true,
          recoveryCodes,
          recoveryCodesRemaining: recoveryCodes.length,
          stepResult: postMfa.step,
        },
        ...(postMfa.createdSession ? { createdSession: postMfa.createdSession } : {}),
      };
    },
  );

  await dispatchEmailQueueItems(params.enqueueEmailJob, emailsToSend);
  return outcome;
}

async function finishPlatformPostMfaTx(
  client: PoolClient,
  params: {
    platformPool: Pool;
    userId: string;
    metadata: Record<string, unknown>;
    device: ClientDeviceMetadata;
    requestId: string;
    config: ServerConfig;
    emailsToSend: AuthEmailQueuePayload[];
  },
): Promise<PlatformSessionMintResult> {
  const mustChangePassword = Boolean(params.metadata["mustChangePassword"]);
  if (mustChangePassword) {
    const pwChallenge = await createChallenge(client, {
      userId: params.userId,
      realm: "PLATFORM",
      challengeType: "PASSWORD_CHANGE_REQUIRED",
      metadata: {
        platformMembershipId: params.metadata["platformMembershipId"],
      },
      config: params.config,
    });
    return {
      step: {
        step: "PASSWORD_CHANGE_REQUIRED",
        realm: "PLATFORM",
        challengeToken: pwChallenge.rawToken,
        challengeExpiresAt: pwChallenge.expiresAt.toISOString(),
        redirectTo: "/reset-password",
        message: "You must update your password before continuing.",
      },
    };
  }

  const userRes = await client.query<{
    normalized_email: string;
    display_name: string;
    credential_version: number;
    platform_membership_id: string;
  }>(
    `SELECT u.normalized_email, u.display_name, uc.credential_version, pm.id AS platform_membership_id
     FROM identity.users u
     INNER JOIN identity.user_credentials uc ON uc.user_id = u.id AND uc.authentication_realm = 'PLATFORM'
     INNER JOIN platform.platform_memberships pm ON pm.user_id = u.id AND pm.status = 'active'
     WHERE u.id = $1
     LIMIT 1`,
    [params.userId],
  );
  const info = userRes.rows[0];
  if (!info) {
    throw new AppError({
      statusCode: 403,
      code: "MEMBERSHIP_INACTIVE",
      message: "Active platform membership required.",
    });
  }

  const policy = await resolvePlatformAuthPolicy(client, params.config);

  const createdSession = await createSessionInTx(client, {
    realm: "PLATFORM",
    userId: params.userId,
    tenantId: null,
    activeCompanyId: null,
    platformMembershipId: info.platform_membership_id,
    authenticationLevel: "MFA_VERIFIED",
    credentialVersion: info.credential_version,
    device: params.device,
    idleMinutes: policy.sessionIdleMinutes,
    absoluteHours: policy.sessionAbsoluteHours,
    config: params.config,
    lastReauthenticatedAt: new Date(),
  });

  await client.query(
    `UPDATE identity.user_credentials
     SET last_login_at = now(), updated_at = now()
     WHERE user_id = $1 AND authentication_realm = 'PLATFORM'`,
    [params.userId],
  );

  await client.query(
    `INSERT INTO identity.login_attempts (
      user_id, tenant_id, authentication_realm, identifier_reference,
      network_reference, browser_family, operating_system, device_label,
      outcome, request_id
    ) VALUES ($1, NULL, 'PLATFORM', $2, $3, $4, $5, $6, 'success', $7)`,
    [
      params.userId,
      maskEmailForLogs(info.normalized_email),
      params.device.networkReference,
      params.device.browserFamily,
      params.device.operatingSystem,
      params.device.deviceLabel,
      params.requestId,
    ],
  );

  await recordAuthSecurityEventInTx(client, {
    realm: "PLATFORM",
    userId: params.userId,
    eventType: "AUTH_LOGIN_SUCCESS",
    severity: "info",
    requestId: params.requestId,
    entityType: "session",
    entityId: createdSession.sessionId,
    outcome: "success",
    safeMetadata: { deviceLabel: params.device.deviceLabel },
  });

  params.emailsToSend.push(
    await queueAuthEmailNotification({
      client,
      config: params.config,
      realm: "PLATFORM",
      templateKey: "NEW_DEVICE_SIGNIN",
      toEmail: info.normalized_email,
      recipientName: info.display_name,
      detailLine: `${params.device.deviceLabel} (${params.device.networkReference})`,
      requestId: params.requestId,
    }),
  );

  return {
    step: {
      step: "AUTHENTICATED",
      realm: "PLATFORM",
      redirectTo: "/dashboard",
    },
    createdSession,
  };
}

export async function requestPlatformPasswordReset(params: {
  platformPool: Pool;
  email: string;
  device: ClientDeviceMetadata;
  remoteIp: string | undefined;
  requestId: string;
  config: ServerConfig;
  enqueueEmailJob?: EnqueueAuthEmailFn | undefined;
}): Promise<{ message: string }> {
  const normalizedEmail = normalizeAuthEmail(params.email);
  const resetKey = buildScopeKeyHash({
    realm: "PLATFORM",
    scopeType: "PASSWORD_RESET",
    identifier: normalizedEmail,
    config: params.config,
  });
  const { networkHash } = buildNetworkScopeHash({
    realm: "PLATFORM",
    ip: params.remoteIp,
    config: params.config,
  });

  await assertNotAuthRestricted({
    pool: params.platformPool,
    realm: "PLATFORM",
    scopeType: "PASSWORD_RESET",
    keyHashes: [resetKey, networkHash],
  });

  await recordAuthFailureCounter({
    pool: params.platformPool,
    realm: "PLATFORM",
    scopeType: "PASSWORD_RESET",
    keyHashes: [resetKey, networkHash],
    threshold: params.config.LOGIN_FAILURE_THRESHOLD,
    restrictionMinutes: params.config.LOGIN_RESTRICTION_MINUTES,
  });

  const user = await lookupPlatformUserByEmail(params.platformPool, normalizedEmail);
  const emailsToSend: AuthEmailQueuePayload[] = [];

  if (
    user &&
    user.platformMembershipId &&
    user.userStatus === "active" &&
    user.membershipStatus === "active"
  ) {
    const rawResetToken = generateOpaqueToken(32);
    const expiresAt = new Date(Date.now() + params.config.PASSWORD_RESET_TTL_MINUTES * 60 * 1000);
    await createPlatformResetToken(params.platformPool, user.userId, rawResetToken, expiresAt);

    const actionUrl = buildTrustedAppUrl({
      realm: "PLATFORM",
      config: params.config,
      pathWithQuery: `/reset-password?token=${encodeURIComponent(rawResetToken)}`,
    });

    await withUserTransaction(params.platformPool, user.userId, async ({ client }) => {
      await recordAuthSecurityEventInTx(client, {
        realm: "PLATFORM",
        userId: user.userId,
        eventType: "AUTH_PASSWORD_RESET_REQUESTED",
        severity: "warning",
        requestId: params.requestId,
        entityType: "password_reset_token",
        entityId: user.userId,
        outcome: "success",
        safeMetadata: { networkReference: params.device.networkReference },
      });

      emailsToSend.push(
        await queueAuthEmailNotification({
          client,
          config: params.config,
          realm: "PLATFORM",
          templateKey: "PASSWORD_RESET",
          toEmail: user.normalizedEmail,
          recipientName: user.displayName,
          actionUrl,
          ttlLabel: `${params.config.PASSWORD_RESET_TTL_MINUTES} minutes`,
          requestId: params.requestId,
        }),
      );
    });

    await dispatchEmailQueueItems(params.enqueueEmailJob, emailsToSend);
  }

  return {
    message:
      "If an eligible account exists, password reset instructions will be sent to the registered email address.",
  };
}

export async function completePlatformPasswordReset(params: {
  platformPool: Pool;
  token: string;
  newPassword: string;
  requestId: string;
  config: ServerConfig;
  enqueueEmailJob?: EnqueueAuthEmailFn | undefined;
}): Promise<{ reset: true; redirectTo: string }> {
  const tokenRow = await lookupPlatformResetToken(params.platformPool, params.token);
  if (!tokenRow) {
    throw new AppError({
      statusCode: 400,
      code: "TOKEN_INVALID",
      message: "Password reset link is invalid.",
    });
  }
  if (tokenRow.consumed_at) {
    throw new AppError({
      statusCode: 400,
      code: "TOKEN_ALREADY_USED",
      message: "This password reset link has already been used.",
    });
  }
  if (tokenRow.revoked_at || new Date(tokenRow.expires_at).getTime() <= Date.now()) {
    throw new AppError({
      statusCode: 400,
      code: "TOKEN_EXPIRED",
      message: "This password reset link has expired. Request a new password reset.",
    });
  }

  assertPasswordCompliesWithPolicy(params.newPassword);
  const passwordHash = await hashPassword(params.newPassword, params.config);

  const consumed = await consumePlatformResetToken(params.platformPool, params.token, passwordHash);
  if (!consumed) {
    throw new AppError({
      statusCode: 400,
      code: "TOKEN_ALREADY_USED",
      message: "Password reset link could not be used or was already consumed.",
    });
  }

  const emailsToSend: AuthEmailQueuePayload[] = [];
  await withUserTransaction(params.platformPool, consumed.user_id, async ({ client }) => {
    await recordAuthSecurityEventInTx(client, {
      realm: "PLATFORM",
      userId: consumed.user_id,
      eventType: "AUTH_PASSWORD_RESET_COMPLETED",
      severity: "warning",
      requestId: params.requestId,
      entityType: "user_credentials",
      entityId: consumed.user_id,
      outcome: "success",
      safeMetadata: {
        credentialVersion: consumed.credential_version,
        mfaPreserved: true,
      },
    });

    emailsToSend.push(
      await queueAuthEmailNotification({
        client,
        config: params.config,
        realm: "PLATFORM",
        templateKey: "PASSWORD_CHANGED",
        toEmail: consumed.normalized_email,
        recipientName: consumed.display_name,
        requestId: params.requestId,
      }),
    );
  });

  await dispatchEmailQueueItems(params.enqueueEmailJob, emailsToSend);
  return { reset: true, redirectTo: "/login" };
}

export async function verifyPlatformInvitation(params: {
  platformPool: Pool;
  token: string;
  remoteIp: string | undefined;
  config: ServerConfig;
}): Promise<InvitationVerificationResponse> {
  const { networkHash } = buildNetworkScopeHash({
    realm: "PLATFORM",
    ip: params.remoteIp,
    config: params.config,
  });
  await assertNotAuthRestricted({
    pool: params.platformPool,
    realm: "PLATFORM",
    scopeType: "INVITATION",
    keyHashes: [networkHash],
  });

  const inv = await lookupPlatformInvitationByToken(params.platformPool, params.token);
  if (!inv) {
    await recordAuthFailureCounter({
      pool: params.platformPool,
      realm: "PLATFORM",
      scopeType: "INVITATION",
      keyHashes: [networkHash],
      threshold: params.config.LOGIN_FAILURE_THRESHOLD * 2,
      restrictionMinutes: params.config.LOGIN_RESTRICTION_MINUTES,
    });
    throw new AppError({
      statusCode: 404,
      code: "TOKEN_INVALID",
      message: "Invitation token is invalid or unrecognized.",
    });
  }
  if (inv.revoked_at) {
    throw new AppError({
      statusCode: 400,
      code: "INVITATION_REVOKED",
      message: "This invitation has been revoked by an administrator.",
    });
  }
  if (inv.accepted_at) {
    throw new AppError({
      statusCode: 400,
      code: "TOKEN_ALREADY_USED",
      message: "This invitation has already been activated.",
    });
  }
  if (new Date(inv.expires_at).getTime() <= Date.now()) {
    throw new AppError({
      statusCode: 400,
      code: "INVITATION_EXPIRED",
      message: "This invitation has expired. Ask a Plantivo Platform Owner to issue a new one.",
    });
  }

  return {
    valid: true,
    realm: "PLATFORM",
    maskedEmail: maskEmailForLogs(inv.normalized_email),
    displayName: inv.display_name,
    organizationName: "Plantivo Platform Control Plane",
    companyName: null,
    roleSummary: inv.intended_role_summary,
    requiresPasswordCreation: !inv.has_credentials,
    requiresMfaEnrollment: !inv.has_active_mfa,
    expiresAt: new Date(inv.expires_at).toISOString(),
  };
}

export async function acceptPlatformInvitationFlow(params: {
  platformPool: Pool;
  token: string;
  newPassword?: string | undefined;
  currentPassword?: string | undefined;
  device: ClientDeviceMetadata;
  requestId: string;
  config: ServerConfig;
  enqueueEmailJob?: EnqueueAuthEmailFn | undefined;
}): Promise<AuthStepResponse> {
  const inv = await lookupPlatformInvitationByToken(params.platformPool, params.token);
  if (!inv) {
    throw new AppError({
      statusCode: 404,
      code: "TOKEN_INVALID",
      message: "Invitation token is invalid.",
    });
  }
  if (inv.revoked_at) {
    throw new AppError({
      statusCode: 400,
      code: "INVITATION_REVOKED",
      message: "This invitation has been revoked.",
    });
  }
  if (inv.accepted_at) {
    throw new AppError({
      statusCode: 400,
      code: "TOKEN_ALREADY_USED",
      message: "This invitation has already been accepted.",
    });
  }
  if (new Date(inv.expires_at).getTime() <= Date.now()) {
    throw new AppError({
      statusCode: 400,
      code: "INVITATION_EXPIRED",
      message: "This invitation has expired.",
    });
  }

  let newPasswordHash: string | null = null;
  if (!inv.has_credentials) {
    if (!params.newPassword) {
      throw new AppError({
        statusCode: 400,
        code: "PASSWORD_POLICY_VIOLATION",
        message: "Create a secure password to activate your administrator account.",
      });
    }
    assertPasswordCompliesWithPolicy(params.newPassword, { email: inv.normalized_email });
    newPasswordHash = await hashPassword(params.newPassword, params.config);
  } else {
    if (!params.currentPassword) {
      throw new AppError({
        statusCode: 400,
        code: "INVALID_CREDENTIALS",
        message: "Verify your existing Plantivo Console password to accept this invitation.",
      });
    }
    const existing = await lookupPlatformUserByEmail(params.platformPool, inv.normalized_email);
    const valid = existing?.passwordHash
      ? await verifyPassword(existing.passwordHash, params.currentPassword)
      : false;
    if (!valid) {
      throw new AppError({
        statusCode: 401,
        code: "INVALID_CREDENTIALS",
        message: "Existing credentials verification failed.",
      });
    }
  }

  const accepted = await acceptPlatformInvitation(
    params.platformPool,
    params.token,
    newPasswordHash,
  );
  if (!accepted) {
    throw new AppError({
      statusCode: 400,
      code: "TOKEN_ALREADY_USED",
      message: "Invitation is no longer valid.",
    });
  }

  const emailsToSend: AuthEmailQueuePayload[] = [];
  const step = await withUserTransaction(
    params.platformPool,
    accepted.user_id,
    async ({ client }) => {
      await recordAuthSecurityEventInTx(client, {
        realm: "PLATFORM",
        userId: accepted.user_id,
        eventType: "AUTH_ACCOUNT_ACTIVATED",
        severity: "info",
        requestId: params.requestId,
        entityType: "platform_membership",
        entityId: accepted.platform_membership_id,
        outcome: "success",
        safeMetadata: { platformRole: accepted.platform_role },
      });

      emailsToSend.push(
        await queueAuthEmailNotification({
          client,
          config: params.config,
          realm: "PLATFORM",
          templateKey: "ACCOUNT_ACTIVATED",
          toEmail: accepted.normalized_email,
          recipientName: accepted.display_name,
          requestId: params.requestId,
        }),
      );

      const mfaFactor = await getActivePlatformMfaFactor(client, accepted.user_id);
      if (!mfaFactor) {
        const enrollChallenge = await createChallenge(client, {
          userId: accepted.user_id,
          realm: "PLATFORM",
          challengeType: "MFA_ENROLLMENT",
          metadata: {
            platformMembershipId: accepted.platform_membership_id,
            mustChangePassword: false,
            identifierReference: maskEmailForLogs(accepted.normalized_email),
          },
          config: params.config,
        });

        return {
          step: "MFA_ENROLLMENT_REQUIRED" as const,
          realm: "PLATFORM" as const,
          challengeToken: enrollChallenge.rawToken,
          challengeExpiresAt: enrollChallenge.expiresAt.toISOString(),
          redirectTo: "/auth/mfa/setup",
          message: "Account activated. Complete mandatory two-factor authentication enrollment.",
        };
      }

      const mfaChallenge = await createChallenge(client, {
        userId: accepted.user_id,
        realm: "PLATFORM",
        challengeType: "MFA_LOGIN",
        metadata: {
          platformMembershipId: accepted.platform_membership_id,
          mustChangePassword: false,
          identifierReference: maskEmailForLogs(accepted.normalized_email),
        },
        config: params.config,
      });
      return {
        step: "MFA_REQUIRED" as const,
        realm: "PLATFORM" as const,
        challengeToken: mfaChallenge.rawToken,
        challengeExpiresAt: mfaChallenge.expiresAt.toISOString(),
        redirectTo: "/auth/mfa/verify",
        message: "Account activated. Verify your authenticator code to sign in.",
      };
    },
  );

  await dispatchEmailQueueItems(params.enqueueEmailJob, emailsToSend);
  return step;
}

export async function completeRequiredPasswordChangePlatform(params: {
  platformPool: Pool;
  challengeToken: string;
  newPassword: string;
  requestId: string;
  config: ServerConfig;
}): Promise<{ reset: true; redirectTo: string }> {
  const challenge = await lookupChallengeByRawToken(
    params.platformPool,
    "PLATFORM",
    params.challengeToken,
  );
  if (challenge.challengeType !== "PASSWORD_CHANGE_REQUIRED") {
    throw new AppError({
      statusCode: 400,
      code: "CHALLENGE_INVALID",
      message: "Invalid challenge type for password update.",
    });
  }

  assertPasswordCompliesWithPolicy(params.newPassword);
  const newHash = await hashPassword(params.newPassword, params.config);

  await withUserTransaction(params.platformPool, challenge.userId, async ({ client }) => {
    const consumed = await consumeChallengeAtomic(
      client,
      "PLATFORM",
      params.challengeToken,
      "PASSWORD_CHANGE_REQUIRED",
    );
    if (!consumed) {
      throw new AppError({
        statusCode: 400,
        code: "CHALLENGE_INVALID",
        message: "Password update challenge already consumed or expired.",
      });
    }

    await client.query(
      `UPDATE identity.user_credentials
       SET password_hash = $1,
           password_changed_at = now(),
           must_change_password = false,
           credential_version = credential_version + 1,
           updated_at = now()
       WHERE user_id = $2 AND authentication_realm = 'PLATFORM'`,
      [newHash, challenge.userId],
    );

    await recordAuthSecurityEventInTx(client, {
      realm: "PLATFORM",
      userId: challenge.userId,
      eventType: "AUTH_PASSWORD_CHANGED",
      severity: "warning",
      requestId: params.requestId,
      entityType: "user_credentials",
      entityId: challenge.userId,
      outcome: "success",
    });
  });

  return { reset: true, redirectTo: "/login" };
}

export { assertTotpVerifiedResult };
