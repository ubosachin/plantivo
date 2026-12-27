import { getPlatformRolePermissions } from "@plantivo/authorization";
import type { ServerConfig } from "@plantivo/config/server";
import type { PlatformMeResponse } from "@plantivo/contracts";
import {
  changePasswordSchema,
  forgotPasswordSchema,
  invitationAcceptSchema,
  invitationVerifySchema,
  loginHistoryQuerySchema,
  mfaConfirmSchema,
  mfaRecoveryVerifySchema,
  mfaReplaceSchema,
  mfaSetupSchema,
  mfaVerifySchema,
  platformLoginSchema,
  reauthenticateSchema,
  requiredPasswordChangeSchema,
  resetPasswordSchema,
  uuidParamSchema,
} from "@plantivo/validation";
import type { Request, Response } from "express";
import type { Pool } from "pg";

import { AppError, okEnvelope } from "../../../common/errors.js";
import {
  beginMfaSetupForAuthenticatedActor,
  changePasswordAuthenticated,
  confirmMfaForAuthenticatedActor,
  getLoginHistoryForActor,
  getSecurityEventsForActor,
  listSessionsForActor,
  logoutCurrentOrAllForActor,
  reauthenticateSession,
  regenerateRecoveryCodesForActor,
  revokeOtherSessionsForActor,
  revokeSingleSessionForActor,
  type ScopedAccountActor,
} from "../shared/account/account-security.service.js";
import {
  assertAllowedRealmOrigin,
  computeSessionCsrfToken,
  issuePreLoginCsrfCookie,
  validateCsrfTokenForRequest,
} from "../shared/csrf/csrf.service.js";
import type { EnqueueAuthEmailFn } from "../shared/notifications/email-queue.service.js";
import { getDeviceMetadataFromRequest } from "../shared/sessions/session.service.js";
import {
  clearRealmSessionCookie,
  resolvePlatformSessionFromRequest,
  setRealmSessionCookie,
  type LoadedPlatformSession,
} from "../shared/sessions/session.service.js";

import {
  acceptPlatformInvitationFlow,
  completePlatformPasswordReset,
  completeRequiredPasswordChangePlatform,
  confirmPlatformMfaChallenge,
  loginPlatformAccount,
  requestPlatformPasswordReset,
  setupPlatformMfaChallenge,
  verifyPlatformInvitation,
  verifyPlatformMfaChallenge,
  verifyPlatformRecoveryChallenge,
} from "./platform-auth.service.js";

function toActor(loaded: LoadedPlatformSession): ScopedAccountActor {
  return {
    realm: "PLATFORM",
    userId: loaded.principal.userId,
    normalizedEmail: loaded.principal.normalizedEmail,
    displayName: loaded.principal.displayName,
    tenantId: null,
    companyId: null,
    platformMembershipId: loaded.principal.platformMembershipId ?? null,
    sessionId: loaded.principal.sessionId!,
    authenticatedAt: loaded.principal.authenticatedAt!,
    lastReauthenticatedAt: loaded.principal.lastReauthenticatedAt ?? null,
  };
}

export function createPlatformAuthController(params: {
  platformPool: Pool;
  config: ServerConfig;
  enqueueEmailJob?: EnqueueAuthEmailFn | undefined;
}) {
  const { platformPool, config, enqueueEmailJob } = params;

  async function requirePlatformSession(req: Request): Promise<LoadedPlatformSession> {
    const loaded = await resolvePlatformSessionFromRequest({
      req,
      platformPool,
      config,
    });
    if (!loaded) {
      throw new AppError({
        statusCode: 401,
        code: "UNAUTHENTICATED",
        message: "Platform Console authentication is required.",
      });
    }
    return loaded;
  }

  async function enforceCsrf(req: Request, loadedSession?: LoadedPlatformSession | null) {
    await assertAllowedRealmOrigin({
      req,
      realm: "PLATFORM",
      pool: platformPool,
      config,
    });
    const effectiveSession =
      loadedSession !== undefined
        ? loadedSession
        : await resolvePlatformSessionFromRequest({
            req,
            platformPool,
            config,
            touchActivity: false,
          }).catch(() => null);
    validateCsrfTokenForRequest({
      req,
      realm: "PLATFORM",
      config,
      activeSession: effectiveSession
        ? {
            sessionId: effectiveSession.principal.sessionId!,
            csrfTokenHash: effectiveSession.csrfTokenHash,
          }
        : null,
    });
  }

  return {
    getCsrf: async (req: Request, res: Response) => {
      const loaded = await resolvePlatformSessionFromRequest({
        req,
        platformPool,
        config,
        touchActivity: false,
      }).catch(() => null);

      if (loaded) {
        const csrfToken = computeSessionCsrfToken({
          realm: "PLATFORM",
          sessionId: loaded.principal.sessionId!,
          csrfTokenHash: loaded.csrfTokenHash,
          secret: config.STORAGE_SIGNING_SECRET,
        });
        res.json(okEnvelope(req.requestId, { csrfToken, realm: "PLATFORM" as const }));
        return;
      }

      const csrfToken = issuePreLoginCsrfCookie({ res, realm: "PLATFORM", config });
      res.json(okEnvelope(req.requestId, { csrfToken, realm: "PLATFORM" as const }));
    },

    login: async (req: Request, res: Response) => {
      await enforceCsrf(req);
      const parsed = platformLoginSchema.parse(req.body);
      const device = getDeviceMetadataFromRequest(req);
      const result = await loginPlatformAccount({
        platformPool,
        email: parsed.email,
        password: parsed.password,
        device,
        remoteIp: req.socket.remoteAddress,
        requestId: req.requestId,
        config,
      });
      res.json(okEnvelope(req.requestId, result));
    },

    mfaSetup: async (req: Request, res: Response) => {
      const parsed = mfaSetupSchema.parse(req.body ?? {});
      if (parsed.challengeToken) {
        await enforceCsrf(req);
        const payload = await setupPlatformMfaChallenge({
          platformPool,
          challengeToken: parsed.challengeToken,
          config,
        });
        res.json(okEnvelope(req.requestId, payload));
        return;
      }

      const loaded = await requirePlatformSession(req);
      await enforceCsrf(req, loaded);
      const payload = await beginMfaSetupForAuthenticatedActor({
        pool: platformPool,
        actor: toActor(loaded),
        allowReplacement: false,
        config,
      });
      res.json(okEnvelope(req.requestId, payload));
    },

    mfaConfirm: async (req: Request, res: Response) => {
      const parsed = mfaConfirmSchema.parse(req.body);
      const device = getDeviceMetadataFromRequest(req);

      if (parsed.challengeToken) {
        await enforceCsrf(req);
        const { confirmResult, createdSession } = await confirmPlatformMfaChallenge({
          platformPool,
          challengeToken: parsed.challengeToken,
          code: parsed.code,
          device,
          requestId: req.requestId,
          config,
          enqueueEmailJob,
        });
        if (createdSession) {
          setRealmSessionCookie({
            res,
            realm: "PLATFORM",
            rawSessionToken: createdSession.rawSessionToken,
            absoluteExpiresAt: createdSession.absoluteExpiresAt,
            config,
          });
        }
        res.json(okEnvelope(req.requestId, confirmResult));
        return;
      }

      const loaded = await requirePlatformSession(req);
      await enforceCsrf(req, loaded);
      const { result, rotatedSession } = await confirmMfaForAuthenticatedActor({
        pool: platformPool,
        actor: toActor(loaded),
        code: parsed.code,
        device,
        requestId: req.requestId,
        config,
        enqueueEmailJob,
      });
      setRealmSessionCookie({
        res,
        realm: "PLATFORM",
        rawSessionToken: rotatedSession.rawSessionToken,
        absoluteExpiresAt: rotatedSession.absoluteExpiresAt,
        config,
      });
      res.json(okEnvelope(req.requestId, result));
    },

    mfaVerify: async (req: Request, res: Response) => {
      await enforceCsrf(req);
      const parsed = mfaVerifySchema.parse(req.body);
      const device = getDeviceMetadataFromRequest(req);
      const outcome = await verifyPlatformMfaChallenge({
        platformPool,
        challengeToken: parsed.challengeToken,
        code: parsed.code,
        device,
        requestId: req.requestId,
        config,
        enqueueEmailJob,
      });
      if (outcome.createdSession) {
        setRealmSessionCookie({
          res,
          realm: "PLATFORM",
          rawSessionToken: outcome.createdSession.rawSessionToken,
          absoluteExpiresAt: outcome.createdSession.absoluteExpiresAt,
          config,
        });
      }
      res.json(okEnvelope(req.requestId, outcome.step));
    },

    mfaRecoveryVerify: async (req: Request, res: Response) => {
      await enforceCsrf(req);
      const parsed = mfaRecoveryVerifySchema.parse(req.body);
      const device = getDeviceMetadataFromRequest(req);
      const outcome = await verifyPlatformRecoveryChallenge({
        platformPool,
        challengeToken: parsed.challengeToken,
        recoveryCode: parsed.recoveryCode,
        device,
        requestId: req.requestId,
        config,
        enqueueEmailJob,
      });
      if (outcome.createdSession) {
        setRealmSessionCookie({
          res,
          realm: "PLATFORM",
          rawSessionToken: outcome.createdSession.rawSessionToken,
          absoluteExpiresAt: outcome.createdSession.absoluteExpiresAt,
          config,
        });
      }
      res.json(okEnvelope(req.requestId, outcome.step));
    },

    mfaReplace: async (req: Request, res: Response) => {
      const loaded = await requirePlatformSession(req);
      await enforceCsrf(req, loaded);
      const parsed = mfaReplaceSchema.parse(req.body);
      const setupPayload = await beginMfaSetupForAuthenticatedActor({
        pool: platformPool,
        actor: toActor(loaded),
        allowReplacement: true,
        currentPassword: parsed.currentPassword,
        config,
      });
      res.json(okEnvelope(req.requestId, setupPayload));
    },

    mfaRegenerateRecovery: async (req: Request, res: Response) => {
      const loaded = await requirePlatformSession(req);
      await enforceCsrf(req, loaded);
      const recoveryCodes = await regenerateRecoveryCodesForActor({
        pool: platformPool,
        actor: toActor(loaded),
        requestId: req.requestId,
        config,
      });
      res.json(
        okEnvelope(req.requestId, {
          recoveryCodes,
          recoveryCodesRemaining: recoveryCodes.length,
        }),
      );
    },

    me: async (req: Request, res: Response) => {
      const loaded = await requirePlatformSession(req);
      const payload: PlatformMeResponse = {
        realm: "PLATFORM",
        userId: loaded.principal.userId,
        displayName: loaded.principal.displayName,
        normalizedEmail: loaded.principal.normalizedEmail,
        status: loaded.principal.status,
        platformRole: loaded.principal.platformRole,
        permissions: getPlatformRolePermissions(loaded.principal.platformRole),
        mfaEnabled: Boolean(loaded.principal.mfaEnabled),
        mfaMandatory: true,
        recoveryCodesRemaining: loaded.recoveryCodesRemaining,
        passwordChangedAt: loaded.passwordChangedAt,
        mustChangePassword: loaded.mustChangePassword,
        lastLoginAt: loaded.lastLoginAt,
        session: {
          sessionId: loaded.principal.sessionId!,
          authenticationLevel: loaded.principal.authenticationLevel ?? "MFA_VERIFIED",
          deviceLabel: loaded.deviceLabel,
          browserFamily: loaded.browserFamily,
          operatingSystem: loaded.operatingSystem,
          networkReference: loaded.networkReference,
          authenticatedAt: loaded.principal.authenticatedAt!,
          lastActivityAt: loaded.lastActivityAt,
          lastReauthenticatedAt: loaded.principal.lastReauthenticatedAt ?? null,
          idleExpiresAt: loaded.idleExpiresAt,
          absoluteExpiresAt: loaded.absoluteExpiresAt,
        },
      };
      res.json(okEnvelope(req.requestId, payload));
    },

    logout: async (req: Request, res: Response) => {
      const loaded = await requirePlatformSession(req);
      await enforceCsrf(req, loaded);
      await logoutCurrentOrAllForActor({
        pool: platformPool,
        actor: toActor(loaded),
        allDevices: false,
        requestId: req.requestId,
      });
      clearRealmSessionCookie({ res, realm: "PLATFORM", config });
      res.json(okEnvelope(req.requestId, { loggedOut: true, redirectTo: "/login" }));
    },

    logoutAll: async (req: Request, res: Response) => {
      const loaded = await requirePlatformSession(req);
      await enforceCsrf(req, loaded);
      await logoutCurrentOrAllForActor({
        pool: platformPool,
        actor: toActor(loaded),
        allDevices: true,
        requestId: req.requestId,
      });
      clearRealmSessionCookie({ res, realm: "PLATFORM", config });
      res.json(okEnvelope(req.requestId, { loggedOutAll: true, redirectTo: "/login" }));
    },

    reauthenticate: async (req: Request, res: Response) => {
      const loaded = await requirePlatformSession(req);
      await enforceCsrf(req, loaded);
      const parsed = reauthenticateSchema.parse(req.body);
      const rotated = await reauthenticateSession({
        pool: platformPool,
        actor: toActor(loaded),
        password: parsed.password,
        device: getDeviceMetadataFromRequest(req),
        requestId: req.requestId,
        config,
      });
      setRealmSessionCookie({
        res,
        realm: "PLATFORM",
        rawSessionToken: rotated.rawSessionToken,
        absoluteExpiresAt: rotated.absoluteExpiresAt,
        config,
      });
      res.json(
        okEnvelope(req.requestId, {
          reauthenticated: true,
          csrfToken: rotated.csrfToken,
        }),
      );
    },

    changePassword: async (req: Request, res: Response) => {
      const loaded = await requirePlatformSession(req);
      await enforceCsrf(req, loaded);
      const parsed = changePasswordSchema.parse(req.body);
      const rotated = await changePasswordAuthenticated({
        pool: platformPool,
        actor: toActor(loaded),
        currentPassword: parsed.currentPassword,
        newPassword: parsed.newPassword,
        device: getDeviceMetadataFromRequest(req),
        requestId: req.requestId,
        config,
        enqueueEmailJob,
      });
      setRealmSessionCookie({
        res,
        realm: "PLATFORM",
        rawSessionToken: rotated.rawSessionToken,
        absoluteExpiresAt: rotated.absoluteExpiresAt,
        config,
      });
      res.json(
        okEnvelope(req.requestId, {
          changed: true,
          csrfToken: rotated.csrfToken,
        }),
      );
    },

    forgotPassword: async (req: Request, res: Response) => {
      await enforceCsrf(req);
      const parsed = forgotPasswordSchema.parse(req.body);
      const result = await requestPlatformPasswordReset({
        platformPool,
        email: parsed.email,
        device: getDeviceMetadataFromRequest(req),
        remoteIp: req.socket.remoteAddress,
        requestId: req.requestId,
        config,
        enqueueEmailJob,
      });
      res.json(okEnvelope(req.requestId, result));
    },

    resetPassword: async (req: Request, res: Response) => {
      await enforceCsrf(req);
      if (req.body?.mode === "required" && req.body?.challengeToken) {
        const challengeParsed = requiredPasswordChangeSchema.parse(req.body);
        const result = await completeRequiredPasswordChangePlatform({
          platformPool,
          challengeToken: challengeParsed.challengeToken,
          newPassword: challengeParsed.newPassword,
          requestId: req.requestId,
          config,
        });
        res.json(okEnvelope(req.requestId, result));
        return;
      }

      const parsed = resetPasswordSchema.parse(req.body);
      const result = await completePlatformPasswordReset({
        platformPool,
        token: parsed.token,
        newPassword: parsed.newPassword,
        requestId: req.requestId,
        config,
        enqueueEmailJob,
      });
      res.json(okEnvelope(req.requestId, result));
    },

    verifyInvitation: async (req: Request, res: Response) => {
      await enforceCsrf(req);
      const parsed = invitationVerifySchema.parse(req.body);
      const result = await verifyPlatformInvitation({
        platformPool,
        token: parsed.token,
        remoteIp: req.socket.remoteAddress,
        config,
      });
      res.json(okEnvelope(req.requestId, result));
    },

    acceptInvitation: async (req: Request, res: Response) => {
      await enforceCsrf(req);
      const parsed = invitationAcceptSchema.parse(req.body);
      const result = await acceptPlatformInvitationFlow({
        platformPool,
        token: parsed.token,
        newPassword: parsed.newPassword,
        currentPassword: parsed.password,
        device: getDeviceMetadataFromRequest(req),
        requestId: req.requestId,
        config,
        enqueueEmailJob,
      });
      res.json(okEnvelope(req.requestId, result));
    },

    listSessions: async (req: Request, res: Response) => {
      const loaded = await requirePlatformSession(req);
      const sessions = await listSessionsForActor(platformPool, toActor(loaded));
      res.json(okEnvelope(req.requestId, { sessions }));
    },

    revokeSession: async (req: Request, res: Response) => {
      const loaded = await requirePlatformSession(req);
      await enforceCsrf(req, loaded);
      const sessionId = uuidParamSchema.parse(req.params["sessionId"]);
      const result = await revokeSingleSessionForActor({
        pool: platformPool,
        actor: toActor(loaded),
        targetSessionId: sessionId,
        requestId: req.requestId,
        config,
      });
      if (result.revokedSelf) {
        clearRealmSessionCookie({ res, realm: "PLATFORM", config });
      }
      res.json(okEnvelope(req.requestId, { revoked: true, ...result }));
    },

    revokeOtherSessions: async (req: Request, res: Response) => {
      const loaded = await requirePlatformSession(req);
      await enforceCsrf(req, loaded);
      const result = await revokeOtherSessionsForActor({
        pool: platformPool,
        actor: toActor(loaded),
        requestId: req.requestId,
        config,
      });
      res.json(okEnvelope(req.requestId, result));
    },

    loginHistory: async (req: Request, res: Response) => {
      const loaded = await requirePlatformSession(req);
      const query = loginHistoryQuerySchema.parse(req.query);
      const data = await getLoginHistoryForActor({
        pool: platformPool,
        actor: toActor(loaded),
        page: query.page,
        pageSize: query.pageSize,
        outcome: query.outcome,
        from: query.from,
        to: query.to,
      });
      res.json(okEnvelope(req.requestId, data));
    },

    securityEvents: async (req: Request, res: Response) => {
      const loaded = await requirePlatformSession(req);
      const query = loginHistoryQuerySchema.pick({ page: true, pageSize: true }).parse(req.query);
      const data = await getSecurityEventsForActor({
        pool: platformPool,
        actor: toActor(loaded),
        page: query.page,
        pageSize: query.pageSize,
      });
      res.json(okEnvelope(req.requestId, data));
    },
  };
}
