import crypto from "node:crypto";

import {
  evaluatePlatformAuthorization,
  evaluateTenantAuthorization,
} from "@plantivo/authorization";
import type { ServerConfig } from "@plantivo/config/server";
import type {
  AuthenticationRealm,
  ModuleCode,
  PlatformRole,
  ResourceScope,
} from "@plantivo/contracts";
import { requireModule } from "@plantivo/entitlements";
import type { Logger } from "@plantivo/logger";
import { extractEffectiveHost } from "@plantivo/tenancy";
import type { NextFunction, Request, Response } from "express";
import type { Pool } from "pg";

import { AppError } from "../common/errors.js";
import { resolveTenantSessionFromRequest } from "../modules/auth/shared/sessions/session.service.js";
import type { PrincipalResolver } from "../types/request.js";

const REQUEST_ID_PATTERN = /^[A-Za-z0-9._-]{8,64}$/;

export function createRequestContextMiddleware(config: ServerConfig, logger: Logger) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const incomingId = req.header("x-request-id");
    const requestId =
      incomingId && REQUEST_ID_PATTERN.test(incomingId) ? incomingId : crypto.randomUUID();

    req.requestId = requestId;
    req.effectiveHost = extractEffectiveHost({
      hostHeader: req.header("host"),
      forwardedHostHeader: req.header("x-forwarded-host"),
      remoteAddress: req.socket.remoteAddress,
      trustedProxyCidrs: config.TRUSTED_PROXY_CIDRS,
    });

    res.setHeader("X-Request-Id", requestId);

    const startedAt = Date.now();
    res.on("finish", () => {
      logger.info(
        {
          requestId,
          method: req.method,
          path: req.originalUrl,
          statusCode: res.statusCode,
          durationMs: Date.now() - startedAt,
          host: req.effectiveHost,
        },
        "HTTP request completed",
      );
    });

    next();
  };
}

/**
 * Default session-backed principal resolver for tenant ERP routes.
 * Strictly reads ONLY the tenant cookie and never accepts platform console cookies.
 */
export function createSessionPrincipalResolver(
  tenantPool: Pool,
  config: ServerConfig,
): PrincipalResolver {
  return async (req: Request) => {
    const loaded = await resolveTenantSessionFromRequest({
      req,
      tenantPool,
      config,
    });
    return loaded ? loaded.principal : null;
  };
}

export function createAuthRequiredMiddleware(principalResolver: PrincipalResolver) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      const principal = await principalResolver(req);
      if (!principal) {
        next(
          new AppError({
            statusCode: 401,
            code: "UNAUTHENTICATED",
            message: "Authentication is required to access this endpoint.",
          }),
        );
        return;
      }
      req.principal = principal;
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function requireAuthentication(principalResolver: PrincipalResolver) {
  return createAuthRequiredMiddleware(principalResolver);
}

export function requireRealm(realm: AuthenticationRealm) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const principal = req.principal;
    if (!principal) {
      next(
        new AppError({
          statusCode: 401,
          code: "UNAUTHENTICATED",
          message: "Authentication is required.",
        }),
      );
      return;
    }
    const matches =
      (realm === "PLATFORM" && principal.principalType === "PLATFORM_ADMIN") ||
      (realm === "TENANT" && principal.principalType === "TENANT_USER");

    if (!matches) {
      next(
        new AppError({
          statusCode: 403,
          code: "REALM_MISMATCH",
          message: `This endpoint is restricted to the ${realm} authentication realm.`,
        }),
      );
      return;
    }
    next();
  };
}

export function requirePlatformMembership(
  allowedRoles: readonly PlatformRole[] = [
    "PLATFORM_OWNER",
    "PLATFORM_ADMIN",
    "PLATFORM_SUPPORT",
    "PLATFORM_BILLING",
    "PLATFORM_AUDITOR",
  ],
) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const decision = evaluatePlatformAuthorization(req.principal, allowedRoles, req.originalUrl);
    if (!decision.allowed) {
      next(
        new AppError({
          statusCode: 403,
          code: "UNAUTHORIZED",
          message: decision.reason,
        }),
      );
      return;
    }
    next();
  };
}

export function requireTenantMembership() {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const principal = req.principal;
    if (!principal || principal.principalType !== "TENANT_USER") {
      next(
        new AppError({
          statusCode: 403,
          code: "UNAUTHORIZED",
          message: "Active tenant membership is required.",
        }),
      );
      return;
    }
    if (principal.membership.status !== "active") {
      next(
        new AppError({
          statusCode: 403,
          code: "MEMBERSHIP_INACTIVE",
          message: "Tenant membership is inactive or suspended.",
        }),
      );
      return;
    }
    next();
  };
}

export function requireCompanyMembership() {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const principal = req.principal;
    if (!principal || principal.principalType !== "TENANT_USER" || !principal.activeCompanyId) {
      next(
        new AppError({
          statusCode: 403,
          code: "COMPANY_SELECTION_REQUIRED",
          message: "An active company context is required.",
        }),
      );
      return;
    }
    const cm = principal.membership.companyMemberships.find(
      (c) => c.companyId === principal.activeCompanyId && c.status === "active",
    );
    if (!cm) {
      next(
        new AppError({
          statusCode: 403,
          code: "MEMBERSHIP_INACTIVE",
          message: "Active company membership is required.",
        }),
      );
      return;
    }
    next();
  };
}

export function requirePermission(
  permission: string,
  resolveScope: (req: Request) => ResourceScope,
) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const decision = evaluateTenantAuthorization(req.principal, permission, resolveScope(req));
    if (!decision.allowed) {
      next(
        new AppError({
          statusCode: 403,
          code: "UNAUTHORIZED",
          message: decision.reason,
        }),
      );
      return;
    }
    next();
  };
}

export function requireModuleMiddleware(
  pool: Pool,
  moduleCode: ModuleCode,
  requiredPermission: string,
  resolveScope: (req: Request) => ResourceScope,
) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      const principal = req.principal;
      if (!principal || principal.principalType !== "TENANT_USER") {
        throw new AppError({
          statusCode: 403,
          code: "UNAUTHORIZED",
          message: "Tenant user authentication required.",
        });
      }
      await requireModule(pool, {
        tenantId: principal.activeTenantId,
        moduleCode,
        principal,
        requiredPermission,
        targetScope: resolveScope(req),
      });
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function requireRecentAuthentication(config: ServerConfig, maxAgeMinutes?: number) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const principal = req.principal;
    if (!principal || !principal.authenticatedAt) {
      next(
        new AppError({
          statusCode: 401,
          code: "UNAUTHENTICATED",
          message: "Authentication is required.",
        }),
      );
      return;
    }
    const windowMin =
      maxAgeMinutes ??
      (principal.principalType === "PLATFORM_ADMIN"
        ? config.PLATFORM_REAUTH_MINUTES
        : config.TENANT_REAUTH_MINUTES);
    const latestMs = Math.max(
      new Date(principal.authenticatedAt).getTime(),
      principal.lastReauthenticatedAt ? new Date(principal.lastReauthenticatedAt).getTime() : 0,
    );
    if (Date.now() - latestMs > windowMin * 60 * 1000) {
      next(
        new AppError({
          statusCode: 403,
          code: "REAUTHENTICATION_REQUIRED",
          message: "Recent password verification is required for this security action.",
        }),
      );
      return;
    }
    next();
  };
}

export function requireMfa() {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const principal = req.principal;
    if (!principal) {
      next(
        new AppError({
          statusCode: 401,
          code: "UNAUTHENTICATED",
          message: "Authentication is required.",
        }),
      );
      return;
    }
    if (
      principal.authenticationLevel !== "MFA_VERIFIED" &&
      principal.authenticationLevel !== "REAUTHENTICATED"
    ) {
      next(
        new AppError({
          statusCode: 403,
          code: "MFA_REQUIRED",
          message: "Multi-factor authentication verification is required.",
        }),
      );
      return;
    }
    next();
  };
}
