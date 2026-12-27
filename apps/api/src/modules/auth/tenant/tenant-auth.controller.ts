import type { ServerConfig } from "@plantivo/config/server";
import type { ModuleCode, TenantMeResponse } from "@plantivo/contracts";
import { resolvePublicBranding } from "@plantivo/tenancy";
import {
  changePasswordSchema,
  exchangeHandoffSchema,
  forgotPasswordSchema,
  invitationAcceptSchema,
  invitationVerifySchema,
  loginHistoryQuerySchema,
  mfaConfirmSchema,
  mfaDisableSchema,
  mfaRecoveryVerifySchema,
  mfaReplaceSchema,
  mfaSetupSchema,
  mfaVerifySchema,
  reauthenticateSchema,
  requiredPasswordChangeSchema,
  resetPasswordSchema,
  selectCompanySchema,
  selectOrganizationSchema,
  switchCompanySchema,
  switchOrganizationSchema,
  tenantLoginSchema,
  uuidParamSchema,
} from "@plantivo/validation";
import type { Request, Response } from "express";
import type { Pool } from "pg";

import { AppError, okEnvelope } from "../../../common/errors.js";
import { resolveTenantEntitlements } from "../../entitlements/entitlements.service.js";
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
import {
  clearRealmSessionCookie,
  getDeviceMetadataFromRequest,
  resolveTenantSessionFromRequest,
  setRealmSessionCookie,
  type LoadedTenantSession,
} from "../shared/sessions/session.service.js";

import { listUserCompaniesInTenant, listUserTenantMemberships } from "./tenant-auth.repository.js";
import {
  acceptTenantInvitationFlow,
  completeRequiredPasswordChangeTenant,
  completeTenantPasswordReset,
  confirmTenantMfaChallenge,
  disableTenantMfaAuthenticated,
  exchangeTenantHandoffChallenge,
  loginTenantAccount,
  requestTenantPasswordReset,
  selectTenantCompanyChallenge,
  selectTenantOrganizationChallenge,
  setupTenantMfaChallenge,
  switchTenantCompanyAuthenticated,
  switchTenantOrganizationAuthenticated,
  verifyTenantInvitation,
  verifyTenantMfaChallenge,
  verifyTenantRecoveryChallenge,
} from "./tenant-auth.service.js";

function toActor(loaded: LoadedTenantSession): ScopedAccountActor {
  return {
    realm: "TENANT",
    userId: loaded.principal.userId,
    normalizedEmail: loaded.principal.normalizedEmail,
    displayName: loaded.principal.displayName,
    tenantId: loaded.principal.activeTenantId,
    companyId: loaded.principal.activeCompanyId,
    platformMembershipId: null,
    sessionId: loaded.principal.sessionId!,
    authenticatedAt: loaded.principal.authenticatedAt!,
    lastReauthenticatedAt: loaded.principal.lastReauthenticatedAt ?? null,
    employeeCode: loaded.principal.employeeCode,
  };
}

export function createTenantAuthController(params: {
  tenantPool: Pool;
  config: ServerConfig;
  enqueueEmailJob?: EnqueueAuthEmailFn | undefined;
}) {
  const { tenantPool, config, enqueueEmailJob } = params;

  async function requireTenantSession(req: Request): Promise<LoadedTenantSession> {
    const loaded = await resolveTenantSessionFromRequest({
      req,
      tenantPool,
      config,
    });
    if (!loaded) {
      throw new AppError({
        statusCode: 401,
        code: "UNAUTHENTICATED",
        message: "Workspace authentication is required.",
      });
    }
    return loaded;
  }

  async function enforceCsrf(req: Request, loadedSession?: LoadedTenantSession | null) {
    await assertAllowedRealmOrigin({
      req,
      realm: "TENANT",
      pool: tenantPool,
      config,
    });
    const effectiveSession =
      loadedSession !== undefined
        ? loadedSession
        : await resolveTenantSessionFromRequest({
            req,
            tenantPool,
            config,
            touchActivity: false,
          }).catch(() => null);
    validateCsrfTokenForRequest({
      req,
      realm: "TENANT",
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
      const loaded = await resolveTenantSessionFromRequest({
        req,
        tenantPool,
        config,
        touchActivity: false,
      }).catch(() => null);

      if (loaded) {
        const csrfToken = computeSessionCsrfToken({
          realm: "TENANT",
          sessionId: loaded.principal.sessionId!,
          csrfTokenHash: loaded.csrfTokenHash,
          secret: config.STORAGE_SIGNING_SECRET,
        });
        res.json(okEnvelope(req.requestId, { csrfToken, realm: "TENANT" as const }));
        return;
      }

      const csrfToken = issuePreLoginCsrfCookie({ res, realm: "TENANT", config });
      res.json(okEnvelope(req.requestId, { csrfToken, realm: "TENANT" as const }));
    },

    login: async (req: Request, res: Response) => {
      await enforceCsrf(req);
      const parsed = tenantLoginSchema.parse(req.body);
      const device = getDeviceMetadataFromRequest(req);
      const outcome = await loginTenantAccount({
        tenantPool,
        loginMethod: parsed.loginMethod,
        email: parsed.email,
        organizationCode: parsed.organizationCode,
        companyCode: parsed.companyCode,
        employeeCode: parsed.employeeCode,
        password: parsed.password,
        effectiveHost: req.effectiveHost,
        device,
        remoteIp: req.socket.remoteAddress,
        requestId: req.requestId,
        config,
        enqueueEmailJob,
      });

      if (outcome.createdSession) {
        setRealmSessionCookie({
          res,
          realm: "TENANT",
          rawSessionToken: outcome.createdSession.rawSessionToken,
          absoluteExpiresAt: outcome.createdSession.absoluteExpiresAt,
          config,
        });
      }
      res.json(okEnvelope(req.requestId, outcome.step));
    },

    mfaSetup: async (req: Request, res: Response) => {
      const parsed = mfaSetupSchema.parse(req.body ?? {});
      if (parsed.challengeToken) {
        await enforceCsrf(req);
        const payload = await setupTenantMfaChallenge({
          tenantPool,
          challengeToken: parsed.challengeToken,
          config,
        });
        res.json(okEnvelope(req.requestId, payload));
        return;
      }

      const loaded = await requireTenantSession(req);
      await enforceCsrf(req, loaded);
      const payload = await beginMfaSetupForAuthenticatedActor({
        pool: tenantPool,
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
        const { confirmResult, createdSession } = await confirmTenantMfaChallenge({
          tenantPool,
          challengeToken: parsed.challengeToken,
          code: parsed.code,
          effectiveHost: req.effectiveHost,
          device,
          requestId: req.requestId,
          config,
          enqueueEmailJob,
        });
        if (createdSession) {
          setRealmSessionCookie({
            res,
            realm: "TENANT",
            rawSessionToken: createdSession.rawSessionToken,
            absoluteExpiresAt: createdSession.absoluteExpiresAt,
            config,
          });
        }
        res.json(okEnvelope(req.requestId, confirmResult));
        return;
      }

      const loaded = await requireTenantSession(req);
      await enforceCsrf(req, loaded);
      const { result, rotatedSession } = await confirmMfaForAuthenticatedActor({
        pool: tenantPool,
        actor: toActor(loaded),
        code: parsed.code,
        device,
        requestId: req.requestId,
        config,
        enqueueEmailJob,
      });
      setRealmSessionCookie({
        res,
        realm: "TENANT",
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
      const outcome = await verifyTenantMfaChallenge({
        tenantPool,
        challengeToken: parsed.challengeToken,
        code: parsed.code,
        effectiveHost: req.effectiveHost,
        device,
        requestId: req.requestId,
        config,
        enqueueEmailJob,
      });
      if (outcome.createdSession) {
        setRealmSessionCookie({
          res,
          realm: "TENANT",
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
      const outcome = await verifyTenantRecoveryChallenge({
        tenantPool,
        challengeToken: parsed.challengeToken,
        recoveryCode: parsed.recoveryCode,
        effectiveHost: req.effectiveHost,
        device,
        requestId: req.requestId,
        config,
        enqueueEmailJob,
      });
      if (outcome.createdSession) {
        setRealmSessionCookie({
          res,
          realm: "TENANT",
          rawSessionToken: outcome.createdSession.rawSessionToken,
          absoluteExpiresAt: outcome.createdSession.absoluteExpiresAt,
          config,
        });
      }
      res.json(okEnvelope(req.requestId, outcome.step));
    },

    mfaReplace: async (req: Request, res: Response) => {
      const loaded = await requireTenantSession(req);
      await enforceCsrf(req, loaded);
      const parsed = mfaReplaceSchema.parse(req.body);
      const setupPayload = await beginMfaSetupForAuthenticatedActor({
        pool: tenantPool,
        actor: toActor(loaded),
        allowReplacement: true,
        currentPassword: parsed.currentPassword,
        config,
      });
      res.json(okEnvelope(req.requestId, setupPayload));
    },

    mfaDisable: async (req: Request, res: Response) => {
      const loaded = await requireTenantSession(req);
      await enforceCsrf(req, loaded);
      const parsed = mfaDisableSchema.parse(req.body);
      const outcome = await disableTenantMfaAuthenticated({
        tenantPool,
        userId: loaded.principal.userId,
        normalizedEmail: loaded.principal.normalizedEmail,
        displayName: loaded.principal.displayName,
        tenantId: loaded.principal.activeTenantId,
        companyId: loaded.principal.activeCompanyId,
        sessionId: loaded.principal.sessionId!,
        authenticatedAt: loaded.principal.authenticatedAt!,
        lastReauthenticatedAt: loaded.principal.lastReauthenticatedAt ?? null,
        currentPassword: parsed.currentPassword,
        device: getDeviceMetadataFromRequest(req),
        requestId: req.requestId,
        config,
        enqueueEmailJob,
      });
      setRealmSessionCookie({
        res,
        realm: "TENANT",
        rawSessionToken: outcome.rotatedSession.rawSessionToken,
        absoluteExpiresAt: outcome.rotatedSession.absoluteExpiresAt,
        config,
      });
      res.json(
        okEnvelope(req.requestId, {
          disabled: true,
          csrfToken: outcome.rotatedSession.csrfToken,
        }),
      );
    },

    mfaRegenerateRecovery: async (req: Request, res: Response) => {
      const loaded = await requireTenantSession(req);
      await enforceCsrf(req, loaded);
      const recoveryCodes = await regenerateRecoveryCodesForActor({
        pool: tenantPool,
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

    organizations: async (req: Request, res: Response) => {
      const challengeHeader = req.header("x-auth-challenge");
      if (challengeHeader) {
        const challenge = await import("../shared/challenges/challenge.service.js").then((m) =>
          m.lookupChallengeByRawToken(tenantPool, "TENANT", challengeHeader),
        );
        if (challenge.challengeType !== "TENANT_SELECTION") {
          throw new AppError({
            statusCode: 400,
            code: "CHALLENGE_INVALID",
            message: "Invalid organization selection challenge.",
          });
        }
        const list = await listUserTenantMemberships(tenantPool, challenge.userId);
        res.json(
          okEnvelope(req.requestId, {
            organizations: list.filter((m) => m.membershipStatus === "active"),
          }),
        );
        return;
      }

      const loaded = await requireTenantSession(req);
      const list = await listUserTenantMemberships(tenantPool, loaded.principal.userId);
      res.json(
        okEnvelope(req.requestId, {
          organizations: list.filter((m) => m.membershipStatus === "active"),
          currentTenantId: loaded.principal.activeTenantId,
        }),
      );
    },

    selectOrganization: async (req: Request, res: Response) => {
      await enforceCsrf(req);
      const parsed = selectOrganizationSchema.parse(req.body);
      if (!parsed.challengeToken) {
        throw new AppError({
          statusCode: 400,
          code: "CHALLENGE_INVALID",
          message: "Challenge token is required.",
        });
      }
      const outcome = await selectTenantOrganizationChallenge({
        tenantPool,
        challengeToken: parsed.challengeToken,
        tenantId: parsed.tenantId,
        effectiveHost: req.effectiveHost,
        device: getDeviceMetadataFromRequest(req),
        requestId: req.requestId,
        config,
        enqueueEmailJob,
      });
      if (outcome.createdSession) {
        setRealmSessionCookie({
          res,
          realm: "TENANT",
          rawSessionToken: outcome.createdSession.rawSessionToken,
          absoluteExpiresAt: outcome.createdSession.absoluteExpiresAt,
          config,
        });
      }
      res.json(okEnvelope(req.requestId, outcome.step));
    },

    switchOrganization: async (req: Request, res: Response) => {
      const loaded = await requireTenantSession(req);
      await enforceCsrf(req, loaded);
      const parsed = switchOrganizationSchema.parse(req.body);
      const outcome = await switchTenantOrganizationAuthenticated({
        tenantPool,
        userId: loaded.principal.userId,
        normalizedEmail: loaded.principal.normalizedEmail,
        oldTenantId: loaded.principal.activeTenantId,
        targetTenantId: parsed.tenantId,
        sessionId: loaded.principal.sessionId!,
        mfaEnabled: Boolean(loaded.principal.mfaEnabled),
        effectiveHost: req.effectiveHost,
        device: getDeviceMetadataFromRequest(req),
        requestId: req.requestId,
        config,
        enqueueEmailJob,
      });
      if (outcome.createdSession) {
        setRealmSessionCookie({
          res,
          realm: "TENANT",
          rawSessionToken: outcome.createdSession.rawSessionToken,
          absoluteExpiresAt: outcome.createdSession.absoluteExpiresAt,
          config,
        });
      } else {
        clearRealmSessionCookie({ res, realm: "TENANT", config });
      }
      res.json(okEnvelope(req.requestId, outcome.step));
    },

    companies: async (req: Request, res: Response) => {
      const challengeHeader = req.header("x-auth-challenge");
      if (challengeHeader) {
        const challenge = await import("../shared/challenges/challenge.service.js").then((m) =>
          m.lookupChallengeByRawToken(tenantPool, "TENANT", challengeHeader),
        );
        if (challenge.challengeType !== "COMPANY_SELECTION" || !challenge.tenantId) {
          throw new AppError({
            statusCode: 400,
            code: "CHALLENGE_INVALID",
            message: "Invalid company selection challenge.",
          });
        }
        const list = await listUserCompaniesInTenant(
          tenantPool,
          challenge.userId,
          challenge.tenantId,
        );
        res.json(
          okEnvelope(req.requestId, {
            companies: list.filter((c) => c.status === "active" && c.membershipStatus === "active"),
          }),
        );
        return;
      }

      const loaded = await requireTenantSession(req);
      const list = await listUserCompaniesInTenant(
        tenantPool,
        loaded.principal.userId,
        loaded.principal.activeTenantId,
      );
      res.json(
        okEnvelope(req.requestId, {
          companies: list.filter((c) => c.status === "active" && c.membershipStatus === "active"),
          activeCompanyId: loaded.principal.activeCompanyId,
        }),
      );
    },

    selectCompany: async (req: Request, res: Response) => {
      await enforceCsrf(req);
      const parsed = selectCompanySchema.parse(req.body);
      if (!parsed.challengeToken) {
        throw new AppError({
          statusCode: 400,
          code: "CHALLENGE_INVALID",
          message: "Challenge token is required.",
        });
      }
      const outcome = await selectTenantCompanyChallenge({
        tenantPool,
        challengeToken: parsed.challengeToken,
        companyId: parsed.companyId,
        effectiveHost: req.effectiveHost,
        device: getDeviceMetadataFromRequest(req),
        requestId: req.requestId,
        config,
        enqueueEmailJob,
      });
      if (outcome.createdSession) {
        setRealmSessionCookie({
          res,
          realm: "TENANT",
          rawSessionToken: outcome.createdSession.rawSessionToken,
          absoluteExpiresAt: outcome.createdSession.absoluteExpiresAt,
          config,
        });
      }
      res.json(okEnvelope(req.requestId, outcome.step));
    },

    switchCompany: async (req: Request, res: Response) => {
      const loaded = await requireTenantSession(req);
      await enforceCsrf(req, loaded);
      const parsed = switchCompanySchema.parse(req.body);
      const { rotatedSession, activeCompany } = await switchTenantCompanyAuthenticated({
        tenantPool,
        userId: loaded.principal.userId,
        normalizedEmail: loaded.principal.normalizedEmail,
        displayName: loaded.principal.displayName,
        tenantId: loaded.principal.activeTenantId,
        oldCompanyId: loaded.principal.activeCompanyId,
        targetCompanyId: parsed.companyId,
        sessionId: loaded.principal.sessionId!,
        mfaEnabled: Boolean(loaded.principal.mfaEnabled),
        device: getDeviceMetadataFromRequest(req),
        requestId: req.requestId,
        config,
      });
      setRealmSessionCookie({
        res,
        realm: "TENANT",
        rawSessionToken: rotatedSession.rawSessionToken,
        absoluteExpiresAt: rotatedSession.absoluteExpiresAt,
        config,
      });
      res.json(
        okEnvelope(req.requestId, {
          switched: true,
          activeCompany,
          csrfToken: rotatedSession.csrfToken,
        }),
      );
    },

    exchangeHandoff: async (req: Request, res: Response) => {
      await enforceCsrf(req);
      const parsed = exchangeHandoffSchema.parse(req.body);
      const outcome = await exchangeTenantHandoffChallenge({
        tenantPool,
        handoffToken: parsed.handoffToken,
        effectiveHost: req.effectiveHost,
        device: getDeviceMetadataFromRequest(req),
        requestId: req.requestId,
        config,
      });
      if (outcome.createdSession) {
        setRealmSessionCookie({
          res,
          realm: "TENANT",
          rawSessionToken: outcome.createdSession.rawSessionToken,
          absoluteExpiresAt: outcome.createdSession.absoluteExpiresAt,
          config,
        });
      }
      res.json(okEnvelope(req.requestId, outcome.step));
    },

    me: async (req: Request, res: Response) => {
      const loaded = await requireTenantSession(req);
      const [companies, entitlements, brandingRes] = await Promise.all([
        listUserCompaniesInTenant(
          tenantPool,
          loaded.principal.userId,
          loaded.principal.activeTenantId,
        ),
        resolveTenantEntitlements(tenantPool, loaded.principal.activeTenantId),
        resolvePublicBranding(
          tenantPool,
          `${loaded.tenantSlug}.${config.PLATFORM_BASE_DOMAIN}`,
          config,
        ),
      ]);

      const availableCompanies = companies.filter(
        (c) => c.status === "active" && c.membershipStatus === "active",
      );
      const activeCompany =
        availableCompanies.find((c) => c.companyId === loaded.principal.activeCompanyId) ?? null;

      const roleCodes = Array.from(
        new Set(loaded.principal.membership.roleAssignments.map((r) => r.roleCode)),
      );
      const permissions = Array.from(
        new Set(loaded.principal.membership.roleAssignments.flatMap((r) => r.permissions)),
      );
      const enabledModules = (
        Object.entries(entitlements.modules) as Array<[ModuleCode, { allowed: boolean }]>
      )
        .filter(([, decision]) => decision.allowed)
        .map(([modCode]) => modCode);

      const mfaRequiredByPolicy = Boolean(loaded.principal.mfaRequiredByPolicy);

      const payload: TenantMeResponse = {
        realm: "TENANT",
        userId: loaded.principal.userId,
        displayName: loaded.preferredDisplayName ?? loaded.principal.displayName,
        preferredDisplayName: loaded.preferredDisplayName,
        avatarUrl: loaded.avatarObjectKey
          ? `/api/v1/tenant/profile/photo/image?v=${encodeURIComponent(loaded.avatarUpdatedAt ?? "1")}`
          : null,
        normalizedEmail: loaded.principal.normalizedEmail,
        status: "active",
        employeeCode: loaded.principal.employeeCode ?? activeCompany?.employeeCode ?? null,
        tenant: {
          tenantId: loaded.principal.activeTenantId,
          tenantCode: loaded.tenantCode,
          slug: loaded.tenantSlug,
          displayName: loaded.tenantDisplayName,
          status: loaded.tenantStatus as TenantMeResponse["tenant"]["status"],
          defaultTimezone: loaded.tenantTimezone,
          accessMode: entitlements.accessMode,
        },
        branding: brandingRes.branding,
        activeCompany,
        availableCompanies,
        activePlant: loaded.activePlant,
        availablePlants: loaded.availablePlants,
        consolidatedPlantViewAllowed: loaded.consolidatedPlantViewAllowed,
        roleCodes,
        permissions,
        enabledModules,
        mfaEnabled: Boolean(loaded.principal.mfaEnabled),
        mfaRequiredByPolicy,
        mfaCanDisable: !mfaRequiredByPolicy,
        recoveryCodesRemaining: loaded.recoveryCodesRemaining,
        passwordChangedAt: loaded.passwordChangedAt,
        mustChangePassword: loaded.mustChangePassword,
        lastLoginAt: loaded.lastLoginAt,
        session: {
          sessionId: loaded.principal.sessionId!,
          authenticationLevel: loaded.principal.authenticationLevel ?? "PASSWORD_ONLY",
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
      const loaded = await requireTenantSession(req);
      await enforceCsrf(req, loaded);
      await logoutCurrentOrAllForActor({
        pool: tenantPool,
        actor: toActor(loaded),
        allDevices: false,
        requestId: req.requestId,
      });
      clearRealmSessionCookie({ res, realm: "TENANT", config });
      res.json(okEnvelope(req.requestId, { loggedOut: true, redirectTo: "/login" }));
    },

    logoutAll: async (req: Request, res: Response) => {
      const loaded = await requireTenantSession(req);
      await enforceCsrf(req, loaded);
      await logoutCurrentOrAllForActor({
        pool: tenantPool,
        actor: toActor(loaded),
        allDevices: true,
        requestId: req.requestId,
      });
      clearRealmSessionCookie({ res, realm: "TENANT", config });
      res.json(okEnvelope(req.requestId, { loggedOutAll: true, redirectTo: "/login" }));
    },

    reauthenticate: async (req: Request, res: Response) => {
      const loaded = await requireTenantSession(req);
      await enforceCsrf(req, loaded);
      const parsed = reauthenticateSchema.parse(req.body);
      const rotated = await reauthenticateSession({
        pool: tenantPool,
        actor: toActor(loaded),
        password: parsed.password,
        device: getDeviceMetadataFromRequest(req),
        requestId: req.requestId,
        config,
      });
      setRealmSessionCookie({
        res,
        realm: "TENANT",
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
      const loaded = await requireTenantSession(req);
      await enforceCsrf(req, loaded);
      const parsed = changePasswordSchema.parse(req.body);
      const rotated = await changePasswordAuthenticated({
        pool: tenantPool,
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
        realm: "TENANT",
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
      const result = await requestTenantPasswordReset({
        tenantPool,
        email: parsed.email,
        effectiveHost: req.effectiveHost,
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
        const result = await completeRequiredPasswordChangeTenant({
          tenantPool,
          challengeToken: challengeParsed.challengeToken,
          newPassword: challengeParsed.newPassword,
          requestId: req.requestId,
          config,
        });
        res.json(okEnvelope(req.requestId, result));
        return;
      }

      const parsed = resetPasswordSchema.parse(req.body);
      const result = await completeTenantPasswordReset({
        tenantPool,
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
      const result = await verifyTenantInvitation({
        tenantPool,
        token: parsed.token,
        remoteIp: req.socket.remoteAddress,
        config,
      });
      res.json(okEnvelope(req.requestId, result));
    },

    acceptInvitation: async (req: Request, res: Response) => {
      await enforceCsrf(req);
      const parsed = invitationAcceptSchema.parse(req.body);
      const outcome = await acceptTenantInvitationFlow({
        tenantPool,
        token: parsed.token,
        newPassword: parsed.newPassword,
        currentPassword: parsed.password,
        effectiveHost: req.effectiveHost,
        device: getDeviceMetadataFromRequest(req),
        requestId: req.requestId,
        config,
        enqueueEmailJob,
      });
      if (outcome.createdSession) {
        setRealmSessionCookie({
          res,
          realm: "TENANT",
          rawSessionToken: outcome.createdSession.rawSessionToken,
          absoluteExpiresAt: outcome.createdSession.absoluteExpiresAt,
          config,
        });
      }
      res.json(okEnvelope(req.requestId, outcome.step));
    },

    listSessions: async (req: Request, res: Response) => {
      const loaded = await requireTenantSession(req);
      const sessions = await listSessionsForActor(tenantPool, toActor(loaded));
      res.json(okEnvelope(req.requestId, { sessions }));
    },

    revokeSession: async (req: Request, res: Response) => {
      const loaded = await requireTenantSession(req);
      await enforceCsrf(req, loaded);
      const sessionId = uuidParamSchema.parse(req.params["sessionId"]);
      const result = await revokeSingleSessionForActor({
        pool: tenantPool,
        actor: toActor(loaded),
        targetSessionId: sessionId,
        requestId: req.requestId,
        config,
      });
      if (result.revokedSelf) {
        clearRealmSessionCookie({ res, realm: "TENANT", config });
      }
      res.json(okEnvelope(req.requestId, { revoked: true, ...result }));
    },

    revokeOtherSessions: async (req: Request, res: Response) => {
      const loaded = await requireTenantSession(req);
      await enforceCsrf(req, loaded);
      const result = await revokeOtherSessionsForActor({
        pool: tenantPool,
        actor: toActor(loaded),
        requestId: req.requestId,
        config,
      });
      res.json(okEnvelope(req.requestId, result));
    },

    loginHistory: async (req: Request, res: Response) => {
      const loaded = await requireTenantSession(req);
      const query = loginHistoryQuerySchema.parse(req.query);
      const data = await getLoginHistoryForActor({
        pool: tenantPool,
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
      const loaded = await requireTenantSession(req);
      const query = loginHistoryQuerySchema.pick({ page: true, pageSize: true }).parse(req.query);
      const data = await getSecurityEventsForActor({
        pool: tenantPool,
        actor: toActor(loaded),
        page: query.page,
        pageSize: query.pageSize,
      });
      res.json(okEnvelope(req.requestId, data));
    },
  };
}
