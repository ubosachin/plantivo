import {
  evaluatePlatformPermission,
  hasRecentPlatformReauthentication,
} from "@plantivo/authorization";
import type { ServerConfig } from "@plantivo/config/server";
import type { PlatformPermissionCode, PlatformPrincipal } from "@plantivo/contracts";
import { recordAuditEvent, withUserTransaction } from "@plantivo/database";
import type { NextFunction, Request, Response } from "express";
import type { Pool } from "pg";

import { AppError } from "../../../common/errors.js";
import { resolvePlatformAuthPolicy } from "../../auth/platform/platform-auth.policy.js";
import {
  assertAllowedRealmOrigin,
  validateCsrfTokenForRequest,
} from "../../auth/shared/csrf/csrf.service.js";
import {
  resolvePlatformSessionFromRequest,
  type LoadedPlatformSession,
} from "../../auth/shared/sessions/session.service.js";

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export interface AuthenticatedConsoleContext {
  session: LoadedPlatformSession;
  principal: PlatformPrincipal;
  sessionId: string;
  platformMembershipId: string;
}

export function getConsoleContext(req: Request): AuthenticatedConsoleContext {
  const ctx = (req as Request & { consoleContext?: AuthenticatedConsoleContext }).consoleContext;
  if (!ctx) {
    throw new AppError({
      statusCode: 401,
      code: "UNAUTHENTICATED",
      message: "Plantivo Console authentication context missing.",
    });
  }
  return ctx;
}

export function requireConsolePermission(
  deps: { platformPool: Pool; config: ServerConfig },
  requiredPermission: PlatformPermissionCode,
  options?: { requireReauth?: boolean; actionLabel?: string },
) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      const loaded = await resolvePlatformSessionFromRequest({
        req,
        platformPool: deps.platformPool,
        config: deps.config,
      });

      if (!loaded || !loaded.principal.sessionId) {
        throw new AppError({
          statusCode: 401,
          code: "UNAUTHENTICATED",
          message: "Platform Console authentication is required.",
        });
      }
      const verifiedSessionId = loaded.principal.sessionId;

      if (MUTATING_METHODS.has(req.method.toUpperCase())) {
        await assertAllowedRealmOrigin({
          req,
          realm: "PLATFORM",
          pool: deps.platformPool,
          config: deps.config,
        });
        validateCsrfTokenForRequest({
          req,
          realm: "PLATFORM",
          config: deps.config,
          activeSession: {
            sessionId: verifiedSessionId,
            csrfTokenHash: loaded.csrfTokenHash,
          },
        });
      }

      const decision = evaluatePlatformPermission(
        loaded.principal,
        requiredPermission,
        options?.actionLabel,
      );

      if (!decision.allowed) {
        await withUserTransaction(
          deps.platformPool,
          loaded.principal.userId,
          async ({ client }) => {
            await recordAuditEvent(client, {
              scope: "PLATFORM",
              actorUserId: loaded.principal.userId,
              actorType: "PLATFORM_ADMIN",
              eventType: "AUTH_ACCESS_DENIED",
              entityType: "platform_permission",
              entityId: requiredPermission,
              requestId: req.requestId,
              outcome: "denied",
              safeMetadata: {
                platformRole: loaded.principal.platformRole,
                requiredPermission,
                path: req.originalUrl,
              },
            });
          },
        ).catch(() => undefined);

        throw new AppError({
          statusCode: 403,
          code: "UNAUTHORIZED",
          message: decision.reason,
        });
      }

      if (options?.requireReauth) {
        const policy = await withUserTransaction(
          deps.platformPool,
          loaded.principal.userId,
          async ({ client }) => resolvePlatformAuthPolicy(client, deps.config),
        );
        if (!hasRecentPlatformReauthentication(loaded.principal, policy.reauthMinutes)) {
          throw new AppError({
            statusCode: 403,
            code: "REAUTHENTICATION_REQUIRED",
            message:
              "Recent password reauthentication is required before performing this sensitive platform operation.",
          });
        }
      }

      (req as Request & { consoleContext?: AuthenticatedConsoleContext }).consoleContext = {
        session: loaded,
        principal: loaded.principal,
        sessionId: verifiedSessionId,
        platformMembershipId: loaded.principal.platformMembershipId ?? "",
      };

      next();
    } catch (err) {
      next(err);
    }
  };
}

const PG_EXCEPTION_MAP: Array<{
  prefix: string;
  statusCode: number;
  code: AppError["code"];
}> = [
  { prefix: "DUPLICATE_TENANT_CODE:", statusCode: 409, code: "CONFLICT" },
  { prefix: "DUPLICATE_SLUG:", statusCode: 409, code: "CONFLICT" },
  { prefix: "DOMAIN_CONFLICT:", statusCode: 409, code: "DOMAIN_CONFLICT" },
  { prefix: "CONFLICT:", statusCode: 409, code: "CONFLICT" },
  {
    prefix: "INVALID_LIFECYCLE_TRANSITION:",
    statusCode: 400,
    code: "INVALID_LIFECYCLE_TRANSITION",
  },
  { prefix: "LAST_OWNER_PROTECTED:", statusCode: 409, code: "LAST_OWNER_PROTECTED" },
  { prefix: "LAST_ADMIN_PROTECTED:", statusCode: 409, code: "LAST_OWNER_PROTECTED" },
  { prefix: "SELF_MODIFICATION_FORBIDDEN:", statusCode: 403, code: "FORBIDDEN" },
  { prefix: "JOB_RETRY_NOT_ALLOWLISTED:", statusCode: 403, code: "FORBIDDEN" },
  { prefix: "TENANT_NOT_FOUND:", statusCode: 404, code: "TENANT_NOT_FOUND" },
  { prefix: "COMPANY_NOT_FOUND:", statusCode: 404, code: "NOT_FOUND" },
  { prefix: "INVITATION_NOT_FOUND:", statusCode: 404, code: "NOT_FOUND" },
  { prefix: "MEMBERSHIP_NOT_FOUND:", statusCode: 404, code: "NOT_FOUND" },
  { prefix: "NOT_FOUND:", statusCode: 404, code: "NOT_FOUND" },
  { prefix: "INVALID_PLAN_VERSION:", statusCode: 400, code: "VALIDATION_ERROR" },
  { prefix: "INVALID_ROLE:", statusCode: 400, code: "VALIDATION_ERROR" },
  { prefix: "INVALID_STATUS:", statusCode: 400, code: "VALIDATION_ERROR" },
];

export function rethrowBoundaryAppError(err: unknown): never {
  if (err instanceof AppError) {
    throw err;
  }
  const message = err instanceof Error ? err.message : String(err);
  for (const mapping of PG_EXCEPTION_MAP) {
    if (message.startsWith(mapping.prefix)) {
      throw new AppError({
        statusCode: mapping.statusCode,
        code: mapping.code,
        message: message.slice(mapping.prefix.length).trim(),
      });
    }
  }
  throw err;
}
