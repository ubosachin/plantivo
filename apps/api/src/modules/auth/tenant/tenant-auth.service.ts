import type { ServerConfig } from "@plantivo/config/server";
import type {
  AuthStepResponse,
  EligibleCompanyOption,
  InvitationVerificationResponse,
  MfaConfirmResult,
  MfaSetupChallengePayload,
  SubscriptionAccessMode,
} from "@plantivo/contracts";
import {
  generateOpaqueToken,
  maskEmailForLogs,
  withTenantTransaction,
  withUserTransaction,
} from "@plantivo/database";
import { resolveTenantFromHost } from "@plantivo/tenancy";
import { normalizeAuthEmail, normalizeEmployeeCode } from "@plantivo/validation";
import type { Pool, PoolClient } from "pg";

import { AppError } from "../../../common/errors.js";
import {
  assertRecentAuthentication,
  confirmPendingMfaFactorInTx,
  setupPendingMfaFactorInTx,
} from "../shared/account/account-security.service.js";
import {
  consumeChallengeAtomic,
  createChallenge,
  lookupChallengeByRawToken,
  recordFailedChallengeAttempt,
} from "../shared/challenges/challenge.service.js";
import { verifyTotpCodeWithReplayCheck } from "../shared/mfa/mfa.service.js";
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
  rotateSessionInTx,
  type CreatedSessionResult,
} from "../shared/sessions/session.service.js";

import { isPrivilegedTenantRole, resolveTenantAuthPolicy } from "./tenant-auth.policy.js";
import {
  acceptTenantInvitation,
  consumeTenantResetToken,
  createTenantResetToken,
  getActiveTenantMfaFactor,
  listUserCompaniesInTenant,
  listUserTenantMemberships,
  lookupEmployeeCandidates,
  lookupTenantInvitationByToken,
  lookupTenantResetToken,
  lookupTenantUserByEmail,
  resolveTenantByOrganizationCode,
} from "./tenant-auth.repository.js";

export interface TenantSessionMintResult {
  step: AuthStepResponse;
  createdSession?: CreatedSessionResult;
}

async function withScopedChallengeTx<T>(
  pool: Pool,
  params: { userId: string; tenantId?: string | null; companyId?: string | null },
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  if (params.tenantId) {
    return withTenantTransaction(
      pool,
      {
        tenantId: params.tenantId,
        companyId: params.companyId ?? null,
        userId: params.userId,
        scopeLevel: params.companyId ? "COMPANY" : "TENANT",
      },
      async ({ client }) => fn(client),
    );
  }
  return withUserTransaction(pool, params.userId, async ({ client }) => fn(client));
}

function computeTargetRedirectUrl(params: {
  currentEffectiveHost: string | null;
  targetPrimaryHost: string | null;
  config: ServerConfig;
}): { useCrossHostHandoff: boolean; baseHostUrl: string | null } {
  if (!params.config.TENANT_SUBDOMAINS_ENABLED || !params.targetPrimaryHost) {
    return { useCrossHostHandoff: false, baseHostUrl: null };
  }
  const current = (params.currentEffectiveHost ?? "").toLowerCase();
  const target = params.targetPrimaryHost.toLowerCase();
  if (!current || current === "localhost" || current === "127.0.0.1" || current === target) {
    return { useCrossHostHandoff: false, baseHostUrl: null };
  }
  const appUrlParsed = new URL(params.config.TENANT_APP_URL);
  const portSuffix = appUrlParsed.port ? `:${appUrlParsed.port}` : "";
  const protocol = params.config.AUTH_COOKIE_SECURE ? "https" : "http";
  return {
    useCrossHostHandoff: true,
    baseHostUrl: `${protocol}://${target}${portSuffix}`,
  };
}

async function checkTenantMfaRequirementForUser(
  client: PoolClient,
  params: {
    userId: string;
    tenantId: string;
    config: ServerConfig;
  },
): Promise<{
  mfaRequired: boolean;
  hasActiveMfa: boolean;
  membershipType: "MEMBER" | "ADMIN" | "OWNER";
}> {
  const [policy, tmRes, uraRes, mfaFactor] = await Promise.all([
    resolveTenantAuthPolicy(client, params.tenantId, params.config),
    client.query<{ id: string; membership_type: "MEMBER" | "ADMIN" | "OWNER"; status: string }>(
      `SELECT id, membership_type, status
       FROM identity.tenant_memberships
       WHERE tenant_id = $1 AND user_id = $2
       LIMIT 1`,
      [params.tenantId, params.userId],
    ),
    client.query<{ role_code: string }>(
      `SELECT r.role_code
       FROM identity.user_role_assignments ura
       INNER JOIN identity.tenant_memberships tm ON tm.id = ura.tenant_membership_id
       INNER JOIN identity.roles r ON r.id = ura.role_id
       WHERE ura.tenant_id = $1 AND tm.user_id = $2 AND r.status = 'active'`,
      [params.tenantId, params.userId],
    ),
    getActiveTenantMfaFactor(client, params.userId),
  ]);

  const tm = tmRes.rows[0];
  const membershipType = tm?.membership_type ?? "MEMBER";
  const privileged = isPrivilegedTenantRole({
    membershipType,
    roleAssignments: uraRes.rows.map((r) => ({
      roleId: "",
      roleCode: r.role_code,
      scopeType: "TENANT",
      companyId: null,
      plantId: null,
      permissions: [],
    })),
  });

  return {
    mfaRequired: policy.mfaRequired || (policy.mfaRequiredForAdminRoles && privileged),
    hasActiveMfa: Boolean(mfaFactor),
    membershipType,
  };
}

async function mintTenantSessionOrHandoff(params: {
  tenantPool: Pool;
  userId: string;
  tenantId: string;
  companyId: string | null;
  mfaSatisfied: boolean;
  currentEffectiveHost: string | null;
  targetPrimaryHost: string | null;
  device: ClientDeviceMetadata;
  requestId: string;
  config: ServerConfig;
  emailsToSend: AuthEmailQueuePayload[];
  accessMode: SubscriptionAccessMode;
}): Promise<TenantSessionMintResult> {
  const { useCrossHostHandoff, baseHostUrl } = computeTargetRedirectUrl({
    currentEffectiveHost: params.currentEffectiveHost,
    targetPrimaryHost: params.targetPrimaryHost,
    config: params.config,
  });

  const redirectTarget =
    params.accessMode === "BLOCKED" || params.accessMode === "EXPIRED_RESTRICTED"
      ? "/subscription-expired"
      : "/dashboard";

  if (useCrossHostHandoff && baseHostUrl) {
    const handoff = await withTenantTransaction(
      params.tenantPool,
      {
        tenantId: params.tenantId,
        companyId: params.companyId,
        userId: params.userId,
        scopeLevel: params.companyId ? "COMPANY" : "TENANT",
      },
      async ({ client }) => {
        return createChallenge(client, {
          userId: params.userId,
          realm: "TENANT",
          tenantId: params.tenantId,
          companyId: params.companyId,
          challengeType: "TENANT_HANDOFF",
          metadata: {
            intendedHost: params.targetPrimaryHost,
            authenticationLevel: params.mfaSatisfied ? "MFA_VERIFIED" : "PASSWORD_ONLY",
            accessMode: params.accessMode,
            redirectTarget,
          },
          ttlMinutes: 2,
          config: params.config,
        });
      },
    );

    return {
      step: {
        step: "AUTHENTICATED",
        realm: "TENANT",
        redirectTo: redirectTarget,
        redirectHostUrl: `${baseHostUrl}/auth/handoff`,
        handoffToken: handoff.rawToken,
      },
    };
  }

  const createdSession = await withTenantTransaction(
    params.tenantPool,
    {
      tenantId: params.tenantId,
      companyId: params.companyId,
      userId: params.userId,
      scopeLevel: params.companyId ? "COMPANY" : "TENANT",
    },
    async ({ client }) => {
      const policy = await resolveTenantAuthPolicy(client, params.tenantId, params.config);
      const userRes = await client.query<{
        normalized_email: string;
        display_name: string;
        credential_version: number;
      }>(
        `SELECT u.normalized_email, u.display_name, uc.credential_version
         FROM identity.users u
         INNER JOIN identity.user_credentials uc ON uc.user_id = u.id AND uc.authentication_realm = 'TENANT'
         WHERE u.id = $1
         LIMIT 1`,
        [params.userId],
      );
      const userRow = userRes.rows[0];
      if (!userRow) {
        throw new AppError({
          statusCode: 401,
          code: "INVALID_CREDENTIALS",
          message: "User credentials not initialized.",
        });
      }

      const session = await createSessionInTx(client, {
        realm: "TENANT",
        userId: params.userId,
        tenantId: params.tenantId,
        activeCompanyId: params.companyId,
        platformMembershipId: null,
        authenticationLevel: params.mfaSatisfied ? "MFA_VERIFIED" : "PASSWORD_ONLY",
        credentialVersion: userRow.credential_version,
        device: params.device,
        idleMinutes: policy.sessionIdleMinutes,
        absoluteHours: policy.sessionAbsoluteHours,
        config: params.config,
        lastReauthenticatedAt: new Date(),
      });

      await client.query(
        `UPDATE identity.user_credentials
         SET last_login_at = now(), updated_at = now()
         WHERE user_id = $1 AND authentication_realm = 'TENANT'`,
        [params.userId],
      );

      await client.query(
        `INSERT INTO identity.login_attempts (
          user_id, tenant_id, authentication_realm, identifier_reference,
          network_reference, browser_family, operating_system, device_label,
          outcome, request_id
        ) VALUES ($1, $2, 'TENANT', $3, $4, $5, $6, $7, 'success', $8)`,
        [
          params.userId,
          params.tenantId,
          maskEmailForLogs(userRow.normalized_email),
          params.device.networkReference,
          params.device.browserFamily,
          params.device.operatingSystem,
          params.device.deviceLabel,
          params.requestId,
        ],
      );

      await recordAuthSecurityEventInTx(client, {
        realm: "TENANT",
        userId: params.userId,
        tenantId: params.tenantId,
        companyId: params.companyId,
        eventType: "AUTH_LOGIN_SUCCESS",
        severity: "info",
        requestId: params.requestId,
        entityType: "session",
        entityId: session.sessionId,
        outcome: "success",
        safeMetadata: { deviceLabel: params.device.deviceLabel },
      });

      params.emailsToSend.push(
        await queueAuthEmailNotification({
          client,
          config: params.config,
          realm: "TENANT",
          tenantId: params.tenantId,
          templateKey: "NEW_DEVICE_SIGNIN",
          toEmail: userRow.normalized_email,
          recipientName: userRow.display_name,
          detailLine: `${params.device.deviceLabel} (${params.device.networkReference})`,
          requestId: params.requestId,
        }),
      );

      return session;
    },
  );

  return {
    step: {
      step: redirectTarget === "/subscription-expired" ? "SUBSCRIPTION_EXPIRED" : "AUTHENTICATED",
      realm: "TENANT",
      redirectTo: redirectTarget,
    },
    createdSession,
  };
}

async function advanceTenantAuthFlow(params: {
  tenantPool: Pool;
  userId: string;
  normalizedEmail: string;
  mustChangePassword: boolean;
  mfaSatisfied: boolean;
  selectedTenantId: string | null;
  preferredCompanyId: string | null;
  currentEffectiveHost: string | null;
  device: ClientDeviceMetadata;
  requestId: string;
  config: ServerConfig;
  emailsToSend: AuthEmailQueuePayload[];
}): Promise<TenantSessionMintResult> {
  // Step 1: If user already has an active TENANT MFA factor and hasn't passed MFA yet, verify MFA BEFORE revealing organizations or creating any session
  const hasMfa = await withUserTransaction(params.tenantPool, params.userId, async ({ client }) => {
    const f = await getActiveTenantMfaFactor(client, params.userId);
    return Boolean(f);
  });

  if (hasMfa && !params.mfaSatisfied) {
    const challenge = await withUserTransaction(
      params.tenantPool,
      params.userId,
      async ({ client }) =>
        createChallenge(client, {
          userId: params.userId,
          realm: "TENANT",
          tenantId: params.selectedTenantId,
          companyId: params.preferredCompanyId,
          challengeType: "MFA_LOGIN",
          metadata: {
            selectedTenantId: params.selectedTenantId,
            preferredCompanyId: params.preferredCompanyId,
            mustChangePassword: params.mustChangePassword,
            identifierReference: maskEmailForLogs(params.normalizedEmail),
          },
          config: params.config,
        }),
    );

    return {
      step: {
        step: "MFA_REQUIRED",
        realm: "TENANT",
        challengeToken: challenge.rawToken,
        challengeExpiresAt: challenge.expiresAt.toISOString(),
        redirectTo: "/auth/mfa/verify",
      },
    };
  }

  // Step 2: Enforce password change if required (after MFA when enrolled)
  if (params.mustChangePassword) {
    const challenge = await withUserTransaction(
      params.tenantPool,
      params.userId,
      async ({ client }) =>
        createChallenge(client, {
          userId: params.userId,
          realm: "TENANT",
          tenantId: params.selectedTenantId,
          companyId: params.preferredCompanyId,
          challengeType: "PASSWORD_CHANGE_REQUIRED",
          metadata: {
            selectedTenantId: params.selectedTenantId,
            preferredCompanyId: params.preferredCompanyId,
          },
          config: params.config,
        }),
    );

    return {
      step: {
        step: "PASSWORD_CHANGE_REQUIRED",
        realm: "TENANT",
        challengeToken: challenge.rawToken,
        challengeExpiresAt: challenge.expiresAt.toISOString(),
        redirectTo: "/reset-password",
        message: "Password update is required before entering your workspace.",
      },
    };
  }

  // Step 3: Load authorized tenant memberships
  const allMemberships = await listUserTenantMemberships(params.tenantPool, params.userId);
  const eligibleMemberships = allMemberships.filter(
    (m) => m.membershipStatus === "active" && (m.status === "ACTIVE" || m.status === "TRIAL"),
  );

  let targetTenantId = params.selectedTenantId;
  if (!targetTenantId) {
    if (eligibleMemberships.length === 0) {
      const suspendedOrInactive = allMemberships.some(
        (m) => m.status === "SUSPENDED" || m.membershipStatus === "suspended",
      );
      throw new AppError({
        statusCode: 403,
        code: suspendedOrInactive ? "ACCOUNT_SUSPENDED" : "MEMBERSHIP_INACTIVE",
        message: suspendedOrInactive
          ? "Your organization membership or workspace is currently suspended."
          : "You do not have any active organization workspaces.",
      });
    }

    if (eligibleMemberships.length === 1) {
      targetTenantId = eligibleMemberships[0]!.tenantId;
    } else {
      const orgChallenge = await withUserTransaction(
        params.tenantPool,
        params.userId,
        async ({ client }) =>
          createChallenge(client, {
            userId: params.userId,
            realm: "TENANT",
            challengeType: "TENANT_SELECTION",
            metadata: {
              mfaSatisfied: params.mfaSatisfied,
              mustChangePassword: params.mustChangePassword,
            },
            config: params.config,
          }),
      );

      return {
        step: {
          step: "TENANT_SELECTION_REQUIRED",
          realm: "TENANT",
          challengeToken: orgChallenge.rawToken,
          challengeExpiresAt: orgChallenge.expiresAt.toISOString(),
          redirectTo: "/select-organization",
          organizations: eligibleMemberships,
        },
      };
    }
  }

  // Step 4: Validate membership in chosen tenant
  const chosenTenant = allMemberships.find((m) => m.tenantId === targetTenantId);
  if (!chosenTenant) {
    throw new AppError({
      statusCode: 403,
      code: "MEMBERSHIP_INACTIVE",
      message: "You do not have active access to this organization.",
    });
  }
  if (chosenTenant.status === "SUSPENDED" || chosenTenant.status === "ARCHIVED") {
    return {
      step: {
        step: "ACCOUNT_RESTRICTED",
        realm: "TENANT",
        redirectTo: "/account-restricted",
        message: "This organization workspace is currently suspended.",
      },
    };
  }
  if (chosenTenant.membershipStatus !== "active") {
    throw new AppError({
      statusCode: 403,
      code:
        chosenTenant.membershipStatus === "suspended" ? "ACCOUNT_SUSPENDED" : "MEMBERSHIP_INACTIVE",
      message: "Your membership in this organization is suspended or inactive.",
    });
  }

  // Step 5: Evaluate tenant-specific MFA requirement (handles mandatory enrollment or step-up)
  const mfaCheck = await withTenantTransaction(
    params.tenantPool,
    { tenantId: targetTenantId, userId: params.userId, scopeLevel: "TENANT" },
    async ({ client }) =>
      checkTenantMfaRequirementForUser(client, {
        userId: params.userId,
        tenantId: targetTenantId,
        config: params.config,
      }),
  );

  if (mfaCheck.mfaRequired && !mfaCheck.hasActiveMfa) {
    const enrollChallenge = await withTenantTransaction(
      params.tenantPool,
      { tenantId: targetTenantId, userId: params.userId, scopeLevel: "TENANT" },
      async ({ client }) =>
        createChallenge(client, {
          userId: params.userId,
          realm: "TENANT",
          tenantId: targetTenantId,
          companyId: params.preferredCompanyId,
          challengeType: "MFA_ENROLLMENT",
          metadata: {
            selectedTenantId: targetTenantId,
            preferredCompanyId: params.preferredCompanyId,
            identifierReference: maskEmailForLogs(params.normalizedEmail),
          },
          config: params.config,
        }),
    );

    return {
      step: {
        step: "MFA_ENROLLMENT_REQUIRED",
        realm: "TENANT",
        challengeToken: enrollChallenge.rawToken,
        challengeExpiresAt: enrollChallenge.expiresAt.toISOString(),
        redirectTo: "/auth/mfa/setup",
        message: "This organization requires multi-factor authentication for your role.",
      },
    };
  }

  if (mfaCheck.mfaRequired && !params.mfaSatisfied) {
    const loginMfaChallenge = await withTenantTransaction(
      params.tenantPool,
      { tenantId: targetTenantId, userId: params.userId, scopeLevel: "TENANT" },
      async ({ client }) =>
        createChallenge(client, {
          userId: params.userId,
          realm: "TENANT",
          tenantId: targetTenantId,
          companyId: params.preferredCompanyId,
          challengeType: "MFA_LOGIN",
          metadata: {
            selectedTenantId: targetTenantId,
            preferredCompanyId: params.preferredCompanyId,
            identifierReference: maskEmailForLogs(params.normalizedEmail),
          },
          config: params.config,
        }),
    );

    return {
      step: {
        step: "MFA_REQUIRED",
        realm: "TENANT",
        challengeToken: loginMfaChallenge.rawToken,
        challengeExpiresAt: loginMfaChallenge.expiresAt.toISOString(),
        redirectTo: "/auth/mfa/verify",
      },
    };
  }

  // Step 6: Subscription check
  if (chosenTenant.accessMode === "BLOCKED") {
    return {
      step: {
        step: "SUBSCRIPTION_EXPIRED",
        realm: "TENANT",
        redirectTo: "/subscription-expired",
        message: "Your organization's subscription is suspended or cancelled.",
      },
    };
  }

  // Step 7: Company resolution / selection
  const allCompanies = await listUserCompaniesInTenant(
    params.tenantPool,
    params.userId,
    targetTenantId,
  );
  const eligibleCompanies: EligibleCompanyOption[] = allCompanies.filter(
    (c) => c.status === "active" && c.membershipStatus === "active",
  );

  let chosenCompanyId: string | null = params.preferredCompanyId;
  if (chosenCompanyId) {
    const validPref = eligibleCompanies.some((c) => c.companyId === chosenCompanyId);
    if (!validPref) {
      throw new AppError({
        statusCode: 403,
        code: "MEMBERSHIP_INACTIVE",
        message: "Your access to this company is inactive or unauthorized.",
      });
    }
  } else if (eligibleCompanies.length === 1) {
    chosenCompanyId = eligibleCompanies[0]!.companyId;
  } else if (eligibleCompanies.length > 1) {
    const companyChallenge = await withTenantTransaction(
      params.tenantPool,
      { tenantId: targetTenantId, userId: params.userId, scopeLevel: "TENANT" },
      async ({ client }) =>
        createChallenge(client, {
          userId: params.userId,
          realm: "TENANT",
          tenantId: targetTenantId,
          challengeType: "COMPANY_SELECTION",
          metadata: {
            selectedTenantId: targetTenantId,
            mfaSatisfied: params.mfaSatisfied || mfaCheck.hasActiveMfa,
            targetPrimaryHost: chosenTenant.primaryHostname,
            accessMode: chosenTenant.accessMode,
          },
          config: params.config,
        }),
    );

    return {
      step: {
        step: "COMPANY_SELECTION_REQUIRED",
        realm: "TENANT",
        challengeToken: companyChallenge.rawToken,
        challengeExpiresAt: companyChallenge.expiresAt.toISOString(),
        redirectTo: "/select-company",
        companies: eligibleCompanies,
      },
    };
  } else if (mfaCheck.membershipType !== "OWNER" && mfaCheck.membershipType !== "ADMIN") {
    throw new AppError({
      statusCode: 403,
      code: "MEMBERSHIP_INACTIVE",
      message: "No active company assignment was found for your membership.",
    });
  }

  return mintTenantSessionOrHandoff({
    tenantPool: params.tenantPool,
    userId: params.userId,
    tenantId: targetTenantId,
    companyId: chosenCompanyId,
    mfaSatisfied: params.mfaSatisfied || mfaCheck.hasActiveMfa,
    currentEffectiveHost: params.currentEffectiveHost,
    targetPrimaryHost: chosenTenant.primaryHostname,
    device: params.device,
    requestId: params.requestId,
    config: params.config,
    emailsToSend: params.emailsToSend,
    accessMode: chosenTenant.accessMode,
  });
}

export async function loginTenantAccount(params: {
  tenantPool: Pool;
  loginMethod: "email" | "employeeId";
  email?: string | undefined;
  organizationCode?: string | undefined;
  companyCode?: string | undefined;
  employeeCode?: string | undefined;
  password: string;
  effectiveHost: string | null;
  device: ClientDeviceMetadata;
  remoteIp: string | undefined;
  requestId: string;
  config: ServerConfig;
  enqueueEmailJob?: EnqueueAuthEmailFn | undefined;
}): Promise<TenantSessionMintResult> {
  const hostRes = await resolveTenantFromHost(
    params.tenantPool,
    params.effectiveHost,
    params.config,
  );

  if (hostRes.hostKind === "PLATFORM_ADMIN") {
    throw new AppError({
      statusCode: 403,
      code: "REALM_MISMATCH",
      message: "Platform Console domains cannot be used for Customer ERP login.",
    });
  }
  if (hostRes.hostKind === "TENANT" && !hostRes.tenant) {
    if (hostRes.reason === "INACTIVE_TENANT") {
      return {
        step: {
          step: "ACCOUNT_RESTRICTED",
          realm: "TENANT",
          redirectTo: "/account-restricted",
          message: "This organization workspace is currently suspended or archived.",
        },
      };
    }
    throw new AppError({
      statusCode: 404,
      code: hostRes.reason === "UNVERIFIED_DOMAIN" ? "DOMAIN_UNVERIFIED" : "INVALID_DOMAIN",
      message: "Workspace domain is unrecognized or unverified.",
    });
  }

  let fixedTenantId: string | null = hostRes.tenant?.tenantId ?? null;
  if (!fixedTenantId && params.organizationCode) {
    const org = await resolveTenantByOrganizationCode(params.tenantPool, params.organizationCode);
    if (org) {
      if (org.status === "SUSPENDED" || org.status === "ARCHIVED") {
        return {
          step: {
            step: "ACCOUNT_RESTRICTED",
            realm: "TENANT",
            redirectTo: "/account-restricted",
            message: "This organization workspace is suspended or archived.",
          },
        };
      }
      fixedTenantId = org.tenant_id;
    }
  }

  const identifierForLimit =
    params.loginMethod === "email"
      ? normalizeAuthEmail(params.email ?? "")
      : `${fixedTenantId ?? params.organizationCode ?? "central"}:${params.companyCode ?? "any"}:${normalizeEmployeeCode(params.employeeCode ?? "")}`;

  const accountKeyHash = buildScopeKeyHash({
    realm: "TENANT",
    scopeType: "ACCOUNT",
    identifier: identifierForLimit,
    config: params.config,
  });
  const { networkHash } = buildNetworkScopeHash({
    realm: "TENANT",
    ip: params.remoteIp,
    config: params.config,
  });

  const maskedRef =
    params.loginMethod === "email"
      ? maskEmailForLogs(normalizeAuthEmail(params.email ?? ""))
      : normalizeEmployeeCode(params.employeeCode ?? "");

  try {
    await assertNotAuthRestricted({
      pool: params.tenantPool,
      realm: "TENANT",
      scopeType: "ACCOUNT",
      keyHashes: [accountKeyHash],
    });
    await assertNotAuthRestricted({
      pool: params.tenantPool,
      realm: "TENANT",
      scopeType: "NETWORK",
      keyHashes: [networkHash],
    });
  } catch (err) {
    await recordAuthAttemptAndEventStandalone(params.tenantPool, {
      realm: "TENANT",
      tenantId: fixedTenantId,
      identifierReference: maskedRef,
      device: params.device,
      outcome: "restricted",
      failureCategory: "TEMPORARY_RESTRICTION_ACTIVE",
      eventType: "AUTH_LOGIN_RESTRICTED",
      severity: "high",
      requestId: params.requestId,
    });
    throw err;
  }

  let matchedUserId: string | null = null;
  let matchedEmail = "";
  let matchedUserStatus = "";
  let matchedMustChangePassword = false;
  let preferredCompanyId: string | null = null;
  let failureCategory = "INVALID_CREDENTIALS";
  let passwordRehashTarget: string | null = null;

  if (params.loginMethod === "email") {
    const email = normalizeAuthEmail(params.email ?? "");
    const userRow = await lookupTenantUserByEmail(params.tenantPool, email);
    const verified =
      userRow && userRow.passwordHash
        ? await verifyPassword(userRow.passwordHash, params.password)
        : false;

    if (verified && userRow) {
      matchedUserId = userRow.userId;
      matchedEmail = userRow.normalizedEmail;
      matchedUserStatus = userRow.userStatus;
      matchedMustChangePassword = userRow.mustChangePassword;
      if (needsPasswordRehash(userRow.passwordHash!, params.config)) {
        passwordRehashTarget = await hashPassword(params.password, params.config);
      }
    } else {
      matchedUserId = userRow?.userId ?? null;
      failureCategory = !userRow
        ? "UNKNOWN_IDENTITY"
        : !userRow.passwordHash
          ? "CREDENTIALS_NOT_SET"
          : "INVALID_PASSWORD";
      if (!verified) {
        await recordFailureAndThrow();
      }
    }
  } else {
    // Employee ID login
    if (!fixedTenantId) {
      if (!params.organizationCode) {
        throw new AppError({
          statusCode: 400,
          code: "VALIDATION_ERROR",
          message:
            "Organization code is required when signing in with Employee ID on central login.",
        });
      }
      await recordFailureAndThrow();
    }

    const empCode = normalizeEmployeeCode(params.employeeCode ?? "");
    const candidates = await lookupEmployeeCandidates(params.tenantPool, {
      tenantId: fixedTenantId!,
      companyCode: params.companyCode ?? null,
      employeeCode: empCode,
    });

    const verifiedMatches: typeof candidates = [];
    for (const c of candidates) {
      if (c.passwordHash && (await verifyPassword(c.passwordHash, params.password))) {
        verifiedMatches.push(c);
      }
    }

    if (verifiedMatches.length === 0) {
      matchedUserId = candidates[0]?.userId ?? null;
      failureCategory = candidates.length === 0 ? "UNKNOWN_EMPLOYEE_CODE" : "INVALID_PASSWORD";
      await recordFailureAndThrow();
    }

    if (verifiedMatches.length > 1 && !params.companyCode) {
      throw new AppError({
        statusCode: 400,
        code: "VALIDATION_ERROR",
        message: "Multiple companies match this Employee ID. Specify your Company Code.",
      });
    }

    const chosen = verifiedMatches[0]!;
    if (
      chosen.employeeStatus !== "active" ||
      chosen.companyStatus !== "active" ||
      chosen.companyMembershipStatus !== "active" ||
      chosen.tenantMembershipStatus !== "active"
    ) {
      await recordAuthAttemptAndEventStandalone(params.tenantPool, {
        realm: "TENANT",
        userId: chosen.userId,
        tenantId: chosen.tenantId,
        companyId: chosen.companyId,
        identifierReference: maskedRef,
        device: params.device,
        outcome: "failure",
        failureCategory: "MEMBERSHIP_INACTIVE",
        eventType: "AUTH_MEMBERSHIP_INACTIVE",
        severity: "warning",
        requestId: params.requestId,
      });
      throw new AppError({
        statusCode: 403,
        code: "MEMBERSHIP_INACTIVE",
        message: "Your company assignment or employee identifier is suspended or inactive.",
      });
    }

    matchedUserId = chosen.userId;
    matchedEmail = chosen.normalizedEmail;
    matchedUserStatus = chosen.userStatus;
    matchedMustChangePassword = chosen.mustChangePassword;
    preferredCompanyId = chosen.companyId;
    if (needsPasswordRehash(chosen.passwordHash!, params.config)) {
      passwordRehashTarget = await hashPassword(params.password, params.config);
    }
  }

  async function recordFailureAndThrow(): Promise<never> {
    const failureState = await recordAuthFailureCounter({
      pool: params.tenantPool,
      realm: "TENANT",
      scopeType: "ACCOUNT",
      keyHashes: [accountKeyHash],
      threshold: params.config.LOGIN_FAILURE_THRESHOLD,
      restrictionMinutes: params.config.LOGIN_RESTRICTION_MINUTES,
      userId: matchedUserId,
      tenantId: fixedTenantId,
    });
    await recordAuthFailureCounter({
      pool: params.tenantPool,
      realm: "TENANT",
      scopeType: "NETWORK",
      keyHashes: [networkHash],
      threshold: params.config.LOGIN_FAILURE_THRESHOLD * 3,
      restrictionMinutes: params.config.LOGIN_RESTRICTION_MINUTES,
      tenantId: fixedTenantId,
    });

    await recordAuthAttemptAndEventStandalone(params.tenantPool, {
      realm: "TENANT",
      userId: matchedUserId,
      tenantId: fixedTenantId,
      identifierReference: maskedRef,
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
      message: "Invalid credentials.",
    });
  }

  if (matchedUserStatus !== "active") {
    await recordAuthAttemptAndEventStandalone(params.tenantPool, {
      realm: "TENANT",
      userId: matchedUserId,
      tenantId: fixedTenantId,
      identifierReference: maskedRef,
      device: params.device,
      outcome: "failure",
      failureCategory: matchedUserStatus === "suspended" ? "ACCOUNT_SUSPENDED" : "ACCOUNT_INACTIVE",
      eventType: "AUTH_MEMBERSHIP_INACTIVE",
      severity: "warning",
      requestId: params.requestId,
    });

    if (matchedUserStatus === "invited") {
      throw new AppError({
        statusCode: 403,
        code: "MEMBERSHIP_INACTIVE",
        message: "Account awaits first-time activation via your invitation email.",
      });
    }
    throw new AppError({
      statusCode: 403,
      code: matchedUserStatus === "suspended" ? "ACCOUNT_SUSPENDED" : "ACCOUNT_INACTIVE",
      message: "Your account is currently suspended or disabled.",
    });
  }

  await clearAuthFailureCounter({
    pool: params.tenantPool,
    realm: "TENANT",
    scopeType: "ACCOUNT",
    keyHashes: [accountKeyHash],
  });

  if (passwordRehashTarget && matchedUserId) {
    await withUserTransaction(params.tenantPool, matchedUserId, async ({ client }) => {
      await client.query(
        `UPDATE identity.user_credentials SET password_hash = $1, updated_at = now()
         WHERE user_id = $2 AND authentication_realm = 'TENANT'`,
        [passwordRehashTarget, matchedUserId],
      );
    }).catch(() => undefined);
  }

  const emailsToSend: AuthEmailQueuePayload[] = [];
  const next = await advanceTenantAuthFlow({
    tenantPool: params.tenantPool,
    userId: matchedUserId!,
    normalizedEmail: matchedEmail,
    mustChangePassword: matchedMustChangePassword,
    mfaSatisfied: false,
    selectedTenantId: fixedTenantId,
    preferredCompanyId,
    currentEffectiveHost: params.effectiveHost,
    device: params.device,
    requestId: params.requestId,
    config: params.config,
    emailsToSend,
  });

  await dispatchEmailQueueItems(params.enqueueEmailJob, emailsToSend);
  return next;
}

export async function verifyTenantMfaChallenge(params: {
  tenantPool: Pool;
  challengeToken: string;
  code: string;
  effectiveHost: string | null;
  device: ClientDeviceMetadata;
  requestId: string;
  config: ServerConfig;
  enqueueEmailJob?: EnqueueAuthEmailFn | undefined;
}): Promise<TenantSessionMintResult> {
  const challenge = await lookupChallengeByRawToken(
    params.tenantPool,
    "TENANT",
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
    realm: "TENANT",
    scopeType: "MFA",
    identifier: challenge.userId,
    config: params.config,
  });
  await assertNotAuthRestricted({
    pool: params.tenantPool,
    realm: "TENANT",
    scopeType: "MFA",
    keyHashes: [mfaLimitKey],
  });

  let userEmail = "";
  const txOutcome = await withScopedChallengeTx(
    params.tenantPool,
    { userId: challenge.userId, tenantId: challenge.tenantId, companyId: challenge.companyId },
    async (
      client,
    ): Promise<
      | { ok: true; consumed: NonNullable<Awaited<ReturnType<typeof consumeChallengeAtomic>>> }
      | { ok: false; error: AppError }
    > => {
      const factor = await getActiveTenantMfaFactor(client, challenge.userId);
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
        realm: "TENANT",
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
              ? "This verification code was already used. Wait for the next 30-second code."
              : "The verification code is invalid or expired.",
          }),
        };
      }

      const consumed = await consumeChallengeAtomic(
        client,
        "TENANT",
        params.challengeToken,
        "MFA_LOGIN",
      );
      if (!consumed) {
        return {
          ok: false,
          error: new AppError({
            statusCode: 400,
            code: "CHALLENGE_INVALID",
            message: "Challenge is no longer valid.",
          }),
        };
      }

      await client.query(
        `UPDATE identity.mfa_factors
         SET last_used_at = now(), last_accepted_time_step = $1, updated_at = now()
         WHERE id = $2`,
        [check.acceptedTimeStep, factor.id],
      );

      const uRes = await client.query<{ normalized_email: string }>(
        `SELECT normalized_email FROM identity.users WHERE id = $1 LIMIT 1`,
        [challenge.userId],
      );
      userEmail = uRes.rows[0]?.normalized_email ?? "";

      await recordAuthSecurityEventInTx(client, {
        realm: "TENANT",
        userId: challenge.userId,
        tenantId: challenge.tenantId,
        eventType: "AUTH_MFA_VERIFIED",
        severity: "info",
        requestId: params.requestId,
        entityType: "mfa_factor",
        entityId: factor.id,
        outcome: "success",
      });

      return { ok: true, consumed };
    },
  );

  if (!txOutcome.ok) {
    await recordFailedChallengeAttempt(params.tenantPool, "TENANT", params.challengeToken, 5);
    await recordAuthFailureCounter({
      pool: params.tenantPool,
      realm: "TENANT",
      scopeType: "MFA",
      keyHashes: [mfaLimitKey],
      threshold: params.config.LOGIN_FAILURE_THRESHOLD,
      restrictionMinutes: params.config.LOGIN_RESTRICTION_MINUTES,
      userId: challenge.userId,
      tenantId: challenge.tenantId,
    });
    await recordAuthAttemptAndEventStandalone(params.tenantPool, {
      realm: "TENANT",
      userId: challenge.userId,
      tenantId: challenge.tenantId,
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

  const verified = txOutcome.consumed;

  await clearAuthFailureCounter({
    pool: params.tenantPool,
    realm: "TENANT",
    scopeType: "MFA",
    keyHashes: [mfaLimitKey],
  });

  const emailsToSend: AuthEmailQueuePayload[] = [];
  const next = await advanceTenantAuthFlow({
    tenantPool: params.tenantPool,
    userId: challenge.userId,
    normalizedEmail: userEmail,
    mustChangePassword: Boolean(verified.challengeMetadata["mustChangePassword"]),
    mfaSatisfied: true,
    selectedTenantId:
      (verified.challengeMetadata["selectedTenantId"] as string | null | undefined) ??
      verified.tenantId,
    preferredCompanyId:
      (verified.challengeMetadata["preferredCompanyId"] as string | null | undefined) ??
      verified.companyId,
    currentEffectiveHost: params.effectiveHost,
    device: params.device,
    requestId: params.requestId,
    config: params.config,
    emailsToSend,
  });

  await dispatchEmailQueueItems(params.enqueueEmailJob, emailsToSend);
  return next;
}

export async function verifyTenantRecoveryChallenge(params: {
  tenantPool: Pool;
  challengeToken: string;
  recoveryCode: string;
  effectiveHost: string | null;
  device: ClientDeviceMetadata;
  requestId: string;
  config: ServerConfig;
  enqueueEmailJob?: EnqueueAuthEmailFn | undefined;
}): Promise<TenantSessionMintResult> {
  const challenge = await lookupChallengeByRawToken(
    params.tenantPool,
    "TENANT",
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
    realm: "TENANT",
    scopeType: "MFA",
    identifier: challenge.userId,
    config: params.config,
  });
  await assertNotAuthRestricted({
    pool: params.tenantPool,
    realm: "TENANT",
    scopeType: "MFA",
    keyHashes: [mfaLimitKey],
  });

  const emailsToSend: AuthEmailQueuePayload[] = [];
  let verifyError: AppError | null = null;
  let userEmail = "";

  const verified = await withScopedChallengeTx(
    params.tenantPool,
    { userId: challenge.userId, tenantId: challenge.tenantId, companyId: challenge.companyId },
    async (client) => {
      const recovery = await consumeRecoveryCodeAtomic(client, {
        userId: challenge.userId,
        realm: "TENANT",
        submittedCode: params.recoveryCode,
      });
      if (!recovery.consumed) {
        verifyError = new AppError({
          statusCode: 401,
          code: "MFA_INVALID_CODE",
          message: "Invalid or already used recovery code.",
        });
        return null;
      }

      const consumed = await consumeChallengeAtomic(
        client,
        "TENANT",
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

      const uRes = await client.query<{ normalized_email: string; display_name: string }>(
        `SELECT normalized_email, display_name FROM identity.users WHERE id = $1 LIMIT 1`,
        [challenge.userId],
      );
      userEmail = uRes.rows[0]?.normalized_email ?? "";

      await recordAuthSecurityEventInTx(client, {
        realm: "TENANT",
        userId: challenge.userId,
        tenantId: challenge.tenantId,
        eventType: "AUTH_RECOVERY_CODE_USED",
        severity: "warning",
        requestId: params.requestId,
        entityType: "mfa_recovery_codes",
        entityId: challenge.userId,
        outcome: "success",
        safeMetadata: { remainingCodes: recovery.remainingCount },
      });

      if (uRes.rows[0]) {
        emailsToSend.push(
          await queueAuthEmailNotification({
            client,
            config: params.config,
            realm: "TENANT",
            tenantId: challenge.tenantId,
            templateKey: "RECOVERY_CODE_CONSUMED",
            toEmail: uRes.rows[0].normalized_email,
            recipientName: uRes.rows[0].display_name,
            detailLine: `${recovery.remainingCount} recovery codes remaining`,
            requestId: params.requestId,
          }),
        );
      }

      return consumed;
    },
  );

  if (verifyError || !verified) {
    await recordFailedChallengeAttempt(params.tenantPool, "TENANT", params.challengeToken, 5);
    await recordAuthFailureCounter({
      pool: params.tenantPool,
      realm: "TENANT",
      scopeType: "MFA",
      keyHashes: [mfaLimitKey],
      threshold: params.config.LOGIN_FAILURE_THRESHOLD,
      restrictionMinutes: params.config.LOGIN_RESTRICTION_MINUTES,
      userId: challenge.userId,
      tenantId: challenge.tenantId,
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
    pool: params.tenantPool,
    realm: "TENANT",
    scopeType: "MFA",
    keyHashes: [mfaLimitKey],
  });

  const next = await advanceTenantAuthFlow({
    tenantPool: params.tenantPool,
    userId: challenge.userId,
    normalizedEmail: userEmail,
    mustChangePassword: Boolean(verified.challengeMetadata["mustChangePassword"]),
    mfaSatisfied: true,
    selectedTenantId:
      (verified.challengeMetadata["selectedTenantId"] as string | null | undefined) ??
      verified.tenantId,
    preferredCompanyId:
      (verified.challengeMetadata["preferredCompanyId"] as string | null | undefined) ??
      verified.companyId,
    currentEffectiveHost: params.effectiveHost,
    device: params.device,
    requestId: params.requestId,
    config: params.config,
    emailsToSend,
  });

  await dispatchEmailQueueItems(params.enqueueEmailJob, emailsToSend);
  return next;
}

export async function setupTenantMfaChallenge(params: {
  tenantPool: Pool;
  challengeToken: string;
  config: ServerConfig;
}): Promise<MfaSetupChallengePayload> {
  const challenge = await lookupChallengeByRawToken(
    params.tenantPool,
    "TENANT",
    params.challengeToken,
  );
  if (challenge.challengeType !== "MFA_ENROLLMENT") {
    throw new AppError({
      statusCode: 400,
      code: "CHALLENGE_INVALID",
      message: "Invalid challenge type for MFA enrollment.",
    });
  }

  return withUserTransaction(params.tenantPool, challenge.userId, async ({ client }) => {
    const userRes = await client.query<{ normalized_email: string }>(
      `SELECT normalized_email FROM identity.users WHERE id = $1 LIMIT 1`,
      [challenge.userId],
    );
    const email = userRes.rows[0]?.normalized_email;
    if (!email) {
      throw new AppError({
        statusCode: 404,
        code: "UNAUTHENTICATED",
        message: "User identity could not be loaded.",
      });
    }

    const res = await setupPendingMfaFactorInTx(client, {
      userId: challenge.userId,
      normalizedEmail: email,
      realm: "TENANT",
      config: params.config,
      allowWhenAlreadyActive: false,
    });

    return {
      ...res.setupPayload,
      challengeToken: params.challengeToken,
    };
  });
}

export async function confirmTenantMfaChallenge(params: {
  tenantPool: Pool;
  challengeToken: string;
  code: string;
  effectiveHost: string | null;
  device: ClientDeviceMetadata;
  requestId: string;
  config: ServerConfig;
  enqueueEmailJob?: EnqueueAuthEmailFn | undefined;
}): Promise<{ confirmResult: MfaConfirmResult; createdSession?: CreatedSessionResult }> {
  const challenge = await lookupChallengeByRawToken(
    params.tenantPool,
    "TENANT",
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
  let userEmail = "";
  let recoveryCodes: string[] = [];

  const consumed = await withScopedChallengeTx(
    params.tenantPool,
    { userId: challenge.userId, tenantId: challenge.tenantId, companyId: challenge.companyId },
    async (client) => {
      const confirmed = await confirmPendingMfaFactorInTx(client, {
        userId: challenge.userId,
        realm: "TENANT",
        submittedCode: params.code,
        config: params.config,
        requestId: params.requestId,
        tenantId: challenge.tenantId,
        companyId: challenge.companyId,
      });
      recoveryCodes = confirmed.recoveryCodes;

      const c = await consumeChallengeAtomic(
        client,
        "TENANT",
        params.challengeToken,
        "MFA_ENROLLMENT",
      );
      if (!c) {
        throw new AppError({
          statusCode: 400,
          code: "CHALLENGE_INVALID",
          message: "MFA enrollment challenge expired or already completed.",
        });
      }

      const uRes = await client.query<{ normalized_email: string; display_name: string }>(
        `SELECT normalized_email, display_name FROM identity.users WHERE id = $1 LIMIT 1`,
        [challenge.userId],
      );
      userEmail = uRes.rows[0]?.normalized_email ?? "";
      if (uRes.rows[0]) {
        emailsToSend.push(
          await queueAuthEmailNotification({
            client,
            config: params.config,
            realm: "TENANT",
            tenantId: challenge.tenantId,
            templateKey: "MFA_ENABLED",
            toEmail: uRes.rows[0].normalized_email,
            recipientName: uRes.rows[0].display_name,
            requestId: params.requestId,
          }),
        );
      }
      return c;
    },
  );

  const next = await advanceTenantAuthFlow({
    tenantPool: params.tenantPool,
    userId: challenge.userId,
    normalizedEmail: userEmail,
    mustChangePassword: Boolean(consumed.challengeMetadata["mustChangePassword"]),
    mfaSatisfied: true,
    selectedTenantId:
      (consumed.challengeMetadata["selectedTenantId"] as string | null | undefined) ??
      consumed.tenantId,
    preferredCompanyId:
      (consumed.challengeMetadata["preferredCompanyId"] as string | null | undefined) ??
      consumed.companyId,
    currentEffectiveHost: params.effectiveHost,
    device: params.device,
    requestId: params.requestId,
    config: params.config,
    emailsToSend,
  });

  await dispatchEmailQueueItems(params.enqueueEmailJob, emailsToSend);
  return {
    confirmResult: {
      enabled: true,
      recoveryCodes,
      recoveryCodesRemaining: recoveryCodes.length,
      stepResult: next.step,
    },
    ...(next.createdSession ? { createdSession: next.createdSession } : {}),
  };
}

export async function selectTenantOrganizationChallenge(params: {
  tenantPool: Pool;
  challengeToken: string;
  tenantId: string;
  effectiveHost: string | null;
  device: ClientDeviceMetadata;
  requestId: string;
  config: ServerConfig;
  enqueueEmailJob?: EnqueueAuthEmailFn | undefined;
}): Promise<TenantSessionMintResult> {
  const challenge = await lookupChallengeByRawToken(
    params.tenantPool,
    "TENANT",
    params.challengeToken,
  );
  if (challenge.challengeType !== "TENANT_SELECTION") {
    throw new AppError({
      statusCode: 400,
      code: "CHALLENGE_INVALID",
      message: "Invalid challenge type for organization selection.",
    });
  }

  const memberships = await listUserTenantMemberships(params.tenantPool, challenge.userId);
  const chosen = memberships.find((m) => m.tenantId === params.tenantId);
  if (!chosen || chosen.membershipStatus !== "active") {
    await recordAuthAttemptAndEventStandalone(params.tenantPool, {
      realm: "TENANT",
      userId: challenge.userId,
      tenantId: params.tenantId,
      identifierReference: "org-selection",
      device: params.device,
      outcome: "failure",
      failureCategory: "UNAUTHORIZED_TENANT_SELECTION",
      eventType: "AUTH_ACCESS_DENIED",
      severity: "high",
      requestId: params.requestId,
    });
    throw new AppError({
      statusCode: 403,
      code: "MEMBERSHIP_INACTIVE",
      message: "You do not have active access to the selected organization.",
    });
  }

  const consumed = await consumeChallengeAtomic(
    params.tenantPool,
    "TENANT",
    params.challengeToken,
    "TENANT_SELECTION",
  );
  if (!consumed) {
    throw new AppError({
      statusCode: 400,
      code: "CHALLENGE_INVALID",
      message: "Organization selection challenge is no longer valid.",
    });
  }

  const userEmail = await withTenantTransaction(
    params.tenantPool,
    { tenantId: params.tenantId, userId: challenge.userId, scopeLevel: "TENANT" },
    async ({ client }) => {
      await recordAuthSecurityEventInTx(client, {
        realm: "TENANT",
        userId: challenge.userId,
        tenantId: params.tenantId,
        eventType: "AUTH_TENANT_SELECTED",
        severity: "info",
        requestId: params.requestId,
        entityType: "tenant",
        entityId: params.tenantId,
        outcome: "success",
      });
      const r = await client.query<{ normalized_email: string }>(
        `SELECT normalized_email FROM identity.users WHERE id = $1 LIMIT 1`,
        [challenge.userId],
      );
      return r.rows[0]?.normalized_email ?? "";
    },
  );

  const emailsToSend: AuthEmailQueuePayload[] = [];
  const next = await advanceTenantAuthFlow({
    tenantPool: params.tenantPool,
    userId: challenge.userId,
    normalizedEmail: userEmail,
    mustChangePassword: Boolean(consumed.challengeMetadata["mustChangePassword"]),
    mfaSatisfied: Boolean(consumed.challengeMetadata["mfaSatisfied"]),
    selectedTenantId: params.tenantId,
    preferredCompanyId: null,
    currentEffectiveHost: params.effectiveHost,
    device: params.device,
    requestId: params.requestId,
    config: params.config,
    emailsToSend,
  });

  await dispatchEmailQueueItems(params.enqueueEmailJob, emailsToSend);
  return next;
}

export async function selectTenantCompanyChallenge(params: {
  tenantPool: Pool;
  challengeToken: string;
  companyId: string;
  effectiveHost: string | null;
  device: ClientDeviceMetadata;
  requestId: string;
  config: ServerConfig;
  enqueueEmailJob?: EnqueueAuthEmailFn | undefined;
}): Promise<TenantSessionMintResult> {
  const challenge = await lookupChallengeByRawToken(
    params.tenantPool,
    "TENANT",
    params.challengeToken,
  );
  if (challenge.challengeType !== "COMPANY_SELECTION" || !challenge.tenantId) {
    throw new AppError({
      statusCode: 400,
      code: "CHALLENGE_INVALID",
      message: "Invalid challenge type for company selection.",
    });
  }

  const companies = await listUserCompaniesInTenant(
    params.tenantPool,
    challenge.userId,
    challenge.tenantId,
  );
  const chosen = companies.find((c) => c.companyId === params.companyId);
  if (!chosen || chosen.status !== "active" || chosen.membershipStatus !== "active") {
    throw new AppError({
      statusCode: 403,
      code: "MEMBERSHIP_INACTIVE",
      message: "Your company access is inactive or unauthorized.",
    });
  }

  const consumed = await consumeChallengeAtomic(
    params.tenantPool,
    "TENANT",
    params.challengeToken,
    "COMPANY_SELECTION",
  );
  if (!consumed || !consumed.tenantId) {
    throw new AppError({
      statusCode: 400,
      code: "CHALLENGE_INVALID",
      message: "Company selection challenge is no longer valid.",
    });
  }

  const emailsToSend: AuthEmailQueuePayload[] = [];
  const next = await mintTenantSessionOrHandoff({
    tenantPool: params.tenantPool,
    userId: challenge.userId,
    tenantId: consumed.tenantId,
    companyId: params.companyId,
    mfaSatisfied: Boolean(consumed.challengeMetadata["mfaSatisfied"]),
    currentEffectiveHost: params.effectiveHost,
    targetPrimaryHost:
      (consumed.challengeMetadata["targetPrimaryHost"] as string | null | undefined) ?? null,
    device: params.device,
    requestId: params.requestId,
    config: params.config,
    emailsToSend,
    accessMode:
      (consumed.challengeMetadata["accessMode"] as SubscriptionAccessMode | undefined) ?? "FULL",
  });

  await withTenantTransaction(
    params.tenantPool,
    {
      tenantId: consumed.tenantId,
      companyId: params.companyId,
      userId: challenge.userId,
      scopeLevel: "COMPANY",
    },
    async ({ client }) => {
      await recordAuthSecurityEventInTx(client, {
        realm: "TENANT",
        userId: challenge.userId,
        tenantId: consumed.tenantId,
        companyId: params.companyId,
        eventType: "AUTH_COMPANY_SELECTED",
        severity: "info",
        requestId: params.requestId,
        entityType: "company",
        entityId: params.companyId,
        outcome: "success",
      });
    },
  );

  await dispatchEmailQueueItems(params.enqueueEmailJob, emailsToSend);
  return next;
}

export async function switchTenantCompanyAuthenticated(params: {
  tenantPool: Pool;
  userId: string;
  normalizedEmail: string;
  displayName: string;
  tenantId: string;
  oldCompanyId: string | null;
  targetCompanyId: string;
  sessionId: string;
  mfaEnabled: boolean;
  device: ClientDeviceMetadata;
  requestId: string;
  config: ServerConfig;
}): Promise<{
  rotatedSession: CreatedSessionResult;
  activeCompany: EligibleCompanyOption;
}> {
  const companies = await listUserCompaniesInTenant(
    params.tenantPool,
    params.userId,
    params.tenantId,
  );
  const chosen = companies.find((c) => c.companyId === params.targetCompanyId);
  if (!chosen || chosen.status !== "active" || chosen.membershipStatus !== "active") {
    await recordAuthAttemptAndEventStandalone(params.tenantPool, {
      realm: "TENANT",
      userId: params.userId,
      tenantId: params.tenantId,
      companyId: params.targetCompanyId,
      identifierReference: maskEmailForLogs(params.normalizedEmail),
      device: params.device,
      outcome: "failure",
      failureCategory: "UNAUTHORIZED_COMPANY_SWITCH",
      eventType: "AUTH_ACCESS_DENIED",
      severity: "high",
      requestId: params.requestId,
    });
    throw new AppError({
      statusCode: 403,
      code: "CROSS_COMPANY_ACCESS_DENIED",
      message: "You do not have active authorization for the selected company.",
    });
  }

  const rotatedSession = await withTenantTransaction(
    params.tenantPool,
    {
      tenantId: params.tenantId,
      companyId: params.targetCompanyId,
      userId: params.userId,
      scopeLevel: "COMPANY",
    },
    async ({ client }) => {
      const policy = await resolveTenantAuthPolicy(client, params.tenantId, params.config);
      const credRes = await client.query<{ credential_version: number }>(
        `SELECT credential_version FROM identity.user_credentials
         WHERE user_id = $1 AND authentication_realm = 'TENANT' LIMIT 1`,
        [params.userId],
      );
      const credVersion = credRes.rows[0]?.credential_version ?? 1;

      const rotated = await rotateSessionInTx(client, {
        oldSessionId: params.sessionId,
        realm: "TENANT",
        userId: params.userId,
        tenantId: params.tenantId,
        activeCompanyId: params.targetCompanyId,
        platformMembershipId: null,
        authenticationLevel: params.mfaEnabled ? "MFA_VERIFIED" : "PASSWORD_ONLY",
        credentialVersion: credVersion,
        device: params.device,
        idleMinutes: policy.sessionIdleMinutes,
        absoluteHours: policy.sessionAbsoluteHours,
        config: params.config,
        reason: "COMPANY_SWITCHED",
        lastReauthenticatedAt: new Date(),
      });

      await recordAuthSecurityEventInTx(client, {
        realm: "TENANT",
        userId: params.userId,
        tenantId: params.tenantId,
        companyId: params.targetCompanyId,
        eventType: "AUTH_COMPANY_SWITCHED",
        severity: "info",
        requestId: params.requestId,
        entityType: "company",
        entityId: params.targetCompanyId,
        outcome: "success",
        safeMetadata: {
          previousCompanyId: params.oldCompanyId,
          nextCompanyId: params.targetCompanyId,
        },
      });

      return rotated;
    },
  );

  return { rotatedSession, activeCompany: chosen };
}

export async function switchTenantOrganizationAuthenticated(params: {
  tenantPool: Pool;
  userId: string;
  normalizedEmail: string;
  oldTenantId: string;
  targetTenantId: string;
  sessionId: string;
  mfaEnabled: boolean;
  effectiveHost: string | null;
  device: ClientDeviceMetadata;
  requestId: string;
  config: ServerConfig;
  enqueueEmailJob?: EnqueueAuthEmailFn | undefined;
}): Promise<TenantSessionMintResult> {
  const memberships = await listUserTenantMemberships(params.tenantPool, params.userId);
  const chosen = memberships.find((m) => m.tenantId === params.targetTenantId);
  if (!chosen || chosen.membershipStatus !== "active") {
    throw new AppError({
      statusCode: 403,
      code: "MEMBERSHIP_INACTIVE",
      message: "You do not have active access to that organization.",
    });
  }

  // Revoke old session before switching tenant context
  await withTenantTransaction(
    params.tenantPool,
    { tenantId: params.oldTenantId, userId: params.userId, scopeLevel: "TENANT" },
    async ({ client }) => {
      await client.query(
        `UPDATE identity.sessions SET revoked_at = now(), revocation_reason = 'TENANT_SWITCHED', updated_at = now()
         WHERE id = $1 AND user_id = $2`,
        [params.sessionId, params.userId],
      );
      await recordAuthSecurityEventInTx(client, {
        realm: "TENANT",
        userId: params.userId,
        tenantId: params.oldTenantId,
        eventType: "AUTH_TENANT_SWITCHED",
        severity: "info",
        requestId: params.requestId,
        entityType: "tenant",
        entityId: params.targetTenantId,
        outcome: "success",
        safeMetadata: { fromTenantId: params.oldTenantId, toTenantId: params.targetTenantId },
      });
    },
  );

  const emailsToSend: AuthEmailQueuePayload[] = [];
  const next = await advanceTenantAuthFlow({
    tenantPool: params.tenantPool,
    userId: params.userId,
    normalizedEmail: params.normalizedEmail,
    mustChangePassword: false,
    mfaSatisfied: params.mfaEnabled,
    selectedTenantId: params.targetTenantId,
    preferredCompanyId: null,
    currentEffectiveHost: params.effectiveHost,
    device: params.device,
    requestId: params.requestId,
    config: params.config,
    emailsToSend,
  });

  await dispatchEmailQueueItems(params.enqueueEmailJob, emailsToSend);
  return next;
}

export async function exchangeTenantHandoffChallenge(params: {
  tenantPool: Pool;
  handoffToken: string;
  effectiveHost: string | null;
  device: ClientDeviceMetadata;
  requestId: string;
  config: ServerConfig;
}): Promise<TenantSessionMintResult> {
  const challenge = await lookupChallengeByRawToken(
    params.tenantPool,
    "TENANT",
    params.handoffToken,
  );
  if (challenge.challengeType !== "TENANT_HANDOFF" || !challenge.tenantId) {
    throw new AppError({
      statusCode: 400,
      code: "CHALLENGE_INVALID",
      message: "Invalid tenant handoff token.",
    });
  }

  const intendedHost = String(challenge.challengeMetadata["intendedHost"] ?? "").toLowerCase();
  const actualHost = (params.effectiveHost ?? "").toLowerCase();
  if (intendedHost && actualHost && actualHost !== intendedHost) {
    throw new AppError({
      statusCode: 403,
      code: "CROSS_TENANT_ACCESS_DENIED",
      message: "Handoff token was issued for a different workspace domain.",
    });
  }

  const consumed = await consumeChallengeAtomic(
    params.tenantPool,
    "TENANT",
    params.handoffToken,
    "TENANT_HANDOFF",
  );
  if (!consumed || !consumed.tenantId) {
    throw new AppError({
      statusCode: 400,
      code: "CHALLENGE_INVALID",
      message: "Handoff token has already been used or expired.",
    });
  }

  const createdSession = await withTenantTransaction(
    params.tenantPool,
    {
      tenantId: consumed.tenantId,
      companyId: consumed.companyId,
      userId: consumed.userId,
      scopeLevel: consumed.companyId ? "COMPANY" : "TENANT",
    },
    async ({ client }) => {
      const policy = await resolveTenantAuthPolicy(client, consumed.tenantId, params.config);
      const credRes = await client.query<{ credential_version: number }>(
        `SELECT credential_version FROM identity.user_credentials
         WHERE user_id = $1 AND authentication_realm = 'TENANT' LIMIT 1`,
        [consumed.userId],
      );
      return createSessionInTx(client, {
        realm: "TENANT",
        userId: consumed.userId,
        tenantId: consumed.tenantId,
        activeCompanyId: consumed.companyId,
        platformMembershipId: null,
        authenticationLevel:
          consumed.challengeMetadata["authenticationLevel"] === "MFA_VERIFIED"
            ? "MFA_VERIFIED"
            : "PASSWORD_ONLY",
        credentialVersion: credRes.rows[0]?.credential_version ?? 1,
        device: params.device,
        idleMinutes: policy.sessionIdleMinutes,
        absoluteHours: policy.sessionAbsoluteHours,
        config: params.config,
        lastReauthenticatedAt: new Date(),
      });
    },
  );

  return {
    step: {
      step: "AUTHENTICATED",
      realm: "TENANT",
      redirectTo: String(consumed.challengeMetadata["redirectTarget"] ?? "/dashboard"),
    },
    createdSession,
  };
}

export async function disableTenantMfaAuthenticated(params: {
  tenantPool: Pool;
  userId: string;
  normalizedEmail: string;
  displayName: string;
  tenantId: string;
  companyId: string | null;
  sessionId: string;
  authenticatedAt: string;
  lastReauthenticatedAt: string | null;
  currentPassword: string;
  device: ClientDeviceMetadata;
  requestId: string;
  config: ServerConfig;
  enqueueEmailJob?: EnqueueAuthEmailFn | undefined;
}): Promise<{ disabled: true; rotatedSession: CreatedSessionResult }> {
  assertRecentAuthentication(
    {
      realm: "TENANT",
      authenticatedAt: params.authenticatedAt,
      lastReauthenticatedAt: params.lastReauthenticatedAt,
    },
    params.config,
  );

  const emailsToSend: AuthEmailQueuePayload[] = [];
  const rotatedSession = await withTenantTransaction(
    params.tenantPool,
    {
      tenantId: params.tenantId,
      companyId: params.companyId,
      userId: params.userId,
      scopeLevel: params.companyId ? "COMPANY" : "TENANT",
    },
    async ({ client }) => {
      const mfaCheck = await checkTenantMfaRequirementForUser(client, {
        userId: params.userId,
        tenantId: params.tenantId,
        config: params.config,
      });

      if (mfaCheck.mfaRequired) {
        throw new AppError({
          statusCode: 403,
          code: "MFA_POLICY_MANDATORY",
          message:
            "Two-factor authentication is mandatory under your organization or role security policy and cannot be disabled.",
        });
      }

      const credRes = await client.query<{ password_hash: string; credential_version: number }>(
        `SELECT password_hash, credential_version
         FROM identity.user_credentials
         WHERE user_id = $1 AND authentication_realm = 'TENANT' LIMIT 1`,
        [params.userId],
      );
      const valid = credRes.rows[0]
        ? await verifyPassword(credRes.rows[0].password_hash, params.currentPassword)
        : false;
      if (!valid || !credRes.rows[0]) {
        throw new AppError({
          statusCode: 401,
          code: "INVALID_CREDENTIALS",
          message: "Current password verification failed.",
        });
      }

      await client.query(
        `UPDATE identity.mfa_factors
         SET status = 'REVOKED', updated_at = now()
         WHERE user_id = $1 AND authentication_realm = 'TENANT' AND status IN ('ACTIVE', 'PENDING')`,
        [params.userId],
      );
      await client.query(
        `DELETE FROM identity.mfa_recovery_codes
         WHERE user_id = $1 AND authentication_realm = 'TENANT'`,
        [params.userId],
      );

      const policy = await resolveTenantAuthPolicy(client, params.tenantId, params.config);
      const rotated = await rotateSessionInTx(client, {
        oldSessionId: params.sessionId,
        realm: "TENANT",
        userId: params.userId,
        tenantId: params.tenantId,
        activeCompanyId: params.companyId,
        platformMembershipId: null,
        authenticationLevel: "PASSWORD_ONLY",
        credentialVersion: credRes.rows[0].credential_version,
        device: params.device,
        idleMinutes: policy.sessionIdleMinutes,
        absoluteHours: policy.sessionAbsoluteHours,
        config: params.config,
        reason: "MFA_DISABLED",
        lastReauthenticatedAt: new Date(),
      });

      await recordAuthSecurityEventInTx(client, {
        realm: "TENANT",
        userId: params.userId,
        tenantId: params.tenantId,
        companyId: params.companyId,
        eventType: "AUTH_MFA_DISABLED",
        severity: "warning",
        requestId: params.requestId,
        entityType: "mfa_factor",
        entityId: params.userId,
        outcome: "success",
      });

      emailsToSend.push(
        await queueAuthEmailNotification({
          client,
          config: params.config,
          realm: "TENANT",
          tenantId: params.tenantId,
          templateKey: "SECURITY_NOTIFICATION",
          toEmail: params.normalizedEmail,
          recipientName: params.displayName,
          detailLine: "Two-factor authentication was disabled on your workspace account.",
          requestId: params.requestId,
        }),
      );

      return rotated;
    },
  );

  await dispatchEmailQueueItems(params.enqueueEmailJob, emailsToSend);
  return { disabled: true, rotatedSession };
}

export async function requestTenantPasswordReset(params: {
  tenantPool: Pool;
  email: string;
  effectiveHost: string | null;
  device: ClientDeviceMetadata;
  remoteIp: string | undefined;
  requestId: string;
  config: ServerConfig;
  enqueueEmailJob?: EnqueueAuthEmailFn | undefined;
}): Promise<{ message: string }> {
  const normalizedEmail = normalizeAuthEmail(params.email);
  const resetKey = buildScopeKeyHash({
    realm: "TENANT",
    scopeType: "PASSWORD_RESET",
    identifier: normalizedEmail,
    config: params.config,
  });
  const { networkHash } = buildNetworkScopeHash({
    realm: "TENANT",
    ip: params.remoteIp,
    config: params.config,
  });

  await assertNotAuthRestricted({
    pool: params.tenantPool,
    realm: "TENANT",
    scopeType: "PASSWORD_RESET",
    keyHashes: [resetKey, networkHash],
  });

  await recordAuthFailureCounter({
    pool: params.tenantPool,
    realm: "TENANT",
    scopeType: "PASSWORD_RESET",
    keyHashes: [resetKey, networkHash],
    threshold: params.config.LOGIN_FAILURE_THRESHOLD,
    restrictionMinutes: params.config.LOGIN_RESTRICTION_MINUTES,
  });

  const user = await lookupTenantUserByEmail(params.tenantPool, normalizedEmail);
  const hostRes = await resolveTenantFromHost(
    params.tenantPool,
    params.effectiveHost,
    params.config,
  );
  const emailsToSend: AuthEmailQueuePayload[] = [];

  if (user && user.userStatus === "active") {
    const memberships = await listUserTenantMemberships(params.tenantPool, user.userId);
    const hasActiveTenantMembership = memberships.some((m) => m.membershipStatus === "active");
    if (hasActiveTenantMembership) {
      const rawToken = generateOpaqueToken(32);
      const expiresAt = new Date(Date.now() + params.config.PASSWORD_RESET_TTL_MINUTES * 60 * 1000);
      await createTenantResetToken(params.tenantPool, user.userId, rawToken, expiresAt);

      const verifiedTenantHost =
        hostRes.tenant && memberships.some((m) => m.tenantId === hostRes.tenant!.tenantId)
          ? hostRes.normalizedHost
          : null;

      const actionUrl = buildTrustedAppUrl({
        realm: "TENANT",
        config: params.config,
        verifiedTenantHost,
        pathWithQuery: `/reset-password?token=${encodeURIComponent(rawToken)}`,
      });

      const primaryTenantId =
        hostRes.tenant?.tenantId ??
        memberships.find((m) => m.membershipStatus === "active")?.tenantId ??
        null;

      await withScopedChallengeTx(
        params.tenantPool,
        { userId: user.userId, tenantId: primaryTenantId },
        async (client) => {
          await recordAuthSecurityEventInTx(client, {
            realm: "TENANT",
            userId: user.userId,
            tenantId: primaryTenantId,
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
              realm: "TENANT",
              tenantId: primaryTenantId,
              templateKey: "PASSWORD_RESET",
              toEmail: user.normalizedEmail,
              recipientName: user.displayName,
              actionUrl,
              ttlLabel: `${params.config.PASSWORD_RESET_TTL_MINUTES} minutes`,
              requestId: params.requestId,
            }),
          );
        },
      );

      await dispatchEmailQueueItems(params.enqueueEmailJob, emailsToSend);
    }
  }

  return {
    message:
      "If an eligible account exists, password reset instructions will be sent to the registered email address.",
  };
}

export async function completeTenantPasswordReset(params: {
  tenantPool: Pool;
  token: string;
  newPassword: string;
  requestId: string;
  config: ServerConfig;
  enqueueEmailJob?: EnqueueAuthEmailFn | undefined;
}): Promise<{ reset: true; redirectTo: string }> {
  const tokenRow = await lookupTenantResetToken(params.tenantPool, params.token);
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

  const consumed = await consumeTenantResetToken(params.tenantPool, params.token, passwordHash);
  if (!consumed) {
    throw new AppError({
      statusCode: 400,
      code: "TOKEN_ALREADY_USED",
      message: "Password reset link could not be consumed.",
    });
  }

  const emailsToSend: AuthEmailQueuePayload[] = [];
  await withUserTransaction(params.tenantPool, consumed.user_id, async ({ client }) => {
    await recordAuthSecurityEventInTx(client, {
      realm: "TENANT",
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
        realm: "TENANT",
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

export async function completeRequiredPasswordChangeTenant(params: {
  tenantPool: Pool;
  challengeToken: string;
  newPassword: string;
  requestId: string;
  config: ServerConfig;
}): Promise<{ reset: true; redirectTo: string }> {
  const challenge = await lookupChallengeByRawToken(
    params.tenantPool,
    "TENANT",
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

  const runResetTx = async (client: PoolClient) => {
    const consumed = await consumeChallengeAtomic(
      client,
      "TENANT",
      params.challengeToken,
      "PASSWORD_CHANGE_REQUIRED",
    );
    if (!consumed) {
      throw new AppError({
        statusCode: 400,
        code: "CHALLENGE_INVALID",
        message: "Password update challenge expired or already used.",
      });
    }

    await client.query(
      `UPDATE identity.user_credentials
       SET password_hash = $1,
           password_changed_at = now(),
           must_change_password = false,
           credential_version = credential_version + 1,
           updated_at = now()
       WHERE user_id = $2 AND authentication_realm = 'TENANT'`,
      [newHash, challenge.userId],
    );

    await recordAuthSecurityEventInTx(client, {
      realm: "TENANT",
      userId: challenge.userId,
      tenantId: challenge.tenantId,
      eventType: "AUTH_PASSWORD_CHANGED",
      severity: "warning",
      requestId: params.requestId,
      entityType: "user_credentials",
      entityId: challenge.userId,
      outcome: "success",
    });
  };

  if (challenge.tenantId) {
    await withTenantTransaction(
      params.tenantPool,
      { tenantId: challenge.tenantId, userId: challenge.userId, scopeLevel: "TENANT" },
      async ({ client }) => runResetTx(client),
    );
  } else {
    await withUserTransaction(params.tenantPool, challenge.userId, async ({ client }) =>
      runResetTx(client),
    );
  }

  return { reset: true, redirectTo: "/login" };
}

export async function verifyTenantInvitation(params: {
  tenantPool: Pool;
  token: string;
  remoteIp: string | undefined;
  config: ServerConfig;
}): Promise<InvitationVerificationResponse> {
  const { networkHash } = buildNetworkScopeHash({
    realm: "TENANT",
    ip: params.remoteIp,
    config: params.config,
  });
  await assertNotAuthRestricted({
    pool: params.tenantPool,
    realm: "TENANT",
    scopeType: "INVITATION",
    keyHashes: [networkHash],
  });

  const inv = await lookupTenantInvitationByToken(params.tenantPool, params.token);
  if (!inv) {
    await recordAuthFailureCounter({
      pool: params.tenantPool,
      realm: "TENANT",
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
      message: "This workspace invitation has been revoked.",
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
      message:
        "This invitation has expired. Ask your organization administrator for a new invitation.",
    });
  }

  const mfaCheck = await withTenantTransaction(
    params.tenantPool,
    { tenantId: inv.tenant_id, userId: inv.user_id, scopeLevel: "TENANT" },
    async ({ client }) =>
      checkTenantMfaRequirementForUser(client, {
        userId: inv.user_id,
        tenantId: inv.tenant_id,
        config: params.config,
      }),
  );

  return {
    valid: true,
    realm: "TENANT",
    maskedEmail: maskEmailForLogs(inv.normalized_email),
    displayName: inv.display_name,
    organizationName: inv.tenant_display_name,
    companyName: inv.company_display_name,
    roleSummary: inv.intended_role_summary,
    requiresPasswordCreation: !inv.has_credentials,
    requiresMfaEnrollment: (inv.mfa_required || mfaCheck.mfaRequired) && !inv.has_active_mfa,
    expiresAt: new Date(inv.expires_at).toISOString(),
  };
}

export async function acceptTenantInvitationFlow(params: {
  tenantPool: Pool;
  token: string;
  newPassword?: string | undefined;
  currentPassword?: string | undefined;
  effectiveHost: string | null;
  device: ClientDeviceMetadata;
  requestId: string;
  config: ServerConfig;
  enqueueEmailJob?: EnqueueAuthEmailFn | undefined;
}): Promise<TenantSessionMintResult> {
  const inv = await lookupTenantInvitationByToken(params.tenantPool, params.token);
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
        message: "Create a secure password to activate your account.",
      });
    }
    assertPasswordCompliesWithPolicy(params.newPassword, { email: inv.normalized_email });
    newPasswordHash = await hashPassword(params.newPassword, params.config);
  } else {
    if (!params.currentPassword) {
      throw new AppError({
        statusCode: 400,
        code: "INVALID_CREDENTIALS",
        message: "Confirm your current Plantivo ERP password to accept this workspace invitation.",
      });
    }
    const existing = await lookupTenantUserByEmail(params.tenantPool, inv.normalized_email);
    const valid = existing?.passwordHash
      ? await verifyPassword(existing.passwordHash, params.currentPassword)
      : false;
    if (!valid) {
      throw new AppError({
        statusCode: 401,
        code: "INVALID_CREDENTIALS",
        message: "Current credentials verification failed.",
      });
    }
  }

  const accepted = await acceptTenantInvitation(params.tenantPool, params.token, newPasswordHash);
  if (!accepted) {
    throw new AppError({
      statusCode: 400,
      code: "TOKEN_ALREADY_USED",
      message: "Invitation is no longer valid.",
    });
  }

  const emailsToSend: AuthEmailQueuePayload[] = [];
  await withTenantTransaction(
    params.tenantPool,
    {
      tenantId: accepted.tenant_id,
      companyId: accepted.company_id,
      userId: accepted.user_id,
      scopeLevel: accepted.company_id ? "COMPANY" : "TENANT",
    },
    async ({ client }) => {
      await recordAuthSecurityEventInTx(client, {
        realm: "TENANT",
        userId: accepted.user_id,
        tenantId: accepted.tenant_id,
        companyId: accepted.company_id,
        eventType: "AUTH_ACCOUNT_ACTIVATED",
        severity: "info",
        requestId: params.requestId,
        entityType: "tenant_membership",
        entityId: accepted.tenant_membership_id,
        outcome: "success",
      });

      emailsToSend.push(
        await queueAuthEmailNotification({
          client,
          config: params.config,
          realm: "TENANT",
          tenantId: accepted.tenant_id,
          templateKey: "ACCOUNT_ACTIVATED",
          toEmail: accepted.normalized_email,
          recipientName: accepted.display_name,
          brandName: inv.tenant_display_name,
          requestId: params.requestId,
        }),
      );
    },
  );

  // Check if mandatory MFA enrollment or login verification is needed
  const mfaCheck = await withTenantTransaction(
    params.tenantPool,
    { tenantId: accepted.tenant_id, userId: accepted.user_id, scopeLevel: "TENANT" },
    async ({ client }) =>
      checkTenantMfaRequirementForUser(client, {
        userId: accepted.user_id,
        tenantId: accepted.tenant_id,
        config: params.config,
      }),
  );

  if (mfaCheck.mfaRequired && !mfaCheck.hasActiveMfa) {
    const enrollChallenge = await withTenantTransaction(
      params.tenantPool,
      { tenantId: accepted.tenant_id, userId: accepted.user_id, scopeLevel: "TENANT" },
      async ({ client }) =>
        createChallenge(client, {
          userId: accepted.user_id,
          realm: "TENANT",
          tenantId: accepted.tenant_id,
          companyId: accepted.company_id,
          challengeType: "MFA_ENROLLMENT",
          metadata: {
            selectedTenantId: accepted.tenant_id,
            preferredCompanyId: accepted.company_id,
            identifierReference: maskEmailForLogs(accepted.normalized_email),
          },
          config: params.config,
        }),
    );

    await dispatchEmailQueueItems(params.enqueueEmailJob, emailsToSend);
    return {
      step: {
        step: "MFA_ENROLLMENT_REQUIRED",
        realm: "TENANT",
        challengeToken: enrollChallenge.rawToken,
        challengeExpiresAt: enrollChallenge.expiresAt.toISOString(),
        redirectTo: "/auth/mfa/setup",
        message: "Membership activated. Complete two-factor authentication enrollment to continue.",
      },
    };
  }

  await dispatchEmailQueueItems(params.enqueueEmailJob, emailsToSend);
  return {
    step: {
      step: "AUTHENTICATED",
      realm: "TENANT",
      redirectTo: "/login",
      message: "Your workspace account is now active. Sign in to continue.",
    },
  };
}
