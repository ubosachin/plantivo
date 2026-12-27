import { evaluateTenantAuthorization } from "@plantivo/authorization";
import type { ServerConfig } from "@plantivo/config/server";
import type {
  AuthenticatedPrincipal,
  ModuleCode,
  SubscriptionAccessMode,
  TenantEntitlementsSummary,
} from "@plantivo/contracts";
import { withTenantTransaction } from "@plantivo/database";
import type { NextFunction, Request, Response } from "express";
import type { Pool, PoolClient } from "pg";

import { AppError } from "../../../common/errors.js";
import {
  assertAllowedRealmOrigin,
  validateCsrfTokenForRequest,
} from "../../auth/shared/csrf/csrf.service.js";
import {
  resolveTenantSessionFromRequest,
  type LoadedTenantSession,
} from "../../auth/shared/sessions/session.service.js";
import { resolveTenantEntitlements } from "../../entitlements/entitlements.service.js";

export interface TenantWorkspaceRequestContext {
  session: LoadedTenantSession;
  entitlements: TenantEntitlementsSummary;
  tenantId: string;
  companyId: string | null;
  plantId: string | null;
  userId: string;
  accessMode: SubscriptionAccessMode;
}

export function hasEffectivePermission(
  principal: AuthenticatedPrincipal,
  permission: string,
): boolean {
  const scopesToTry: Array<Parameters<typeof evaluateTenantAuthorization>[2]> = [
    { scopeType: "TENANT", tenantId: principal.activeTenantId },
  ];
  if (principal.activeCompanyId) {
    scopesToTry.push({
      scopeType: "COMPANY",
      tenantId: principal.activeTenantId,
      companyId: principal.activeCompanyId,
    });
    if (principal.activePlantId) {
      scopesToTry.push({
        scopeType: "PLANT",
        tenantId: principal.activeTenantId,
        companyId: principal.activeCompanyId,
        plantId: principal.activePlantId,
      });
    }
  }
  return scopesToTry.some(
    (scope) => evaluateTenantAuthorization(principal, permission, scope).allowed,
  );
}

export function hasAllPermissions(
  principal: AuthenticatedPrincipal,
  requiredPermissions: readonly string[],
): boolean {
  return requiredPermissions.every((perm) => hasEffectivePermission(principal, perm));
}

export function isTenantWideOrCompanyAdmin(principal: AuthenticatedPrincipal): boolean {
  if (
    principal.membership.membershipType === "OWNER" ||
    principal.membership.membershipType === "ADMIN"
  ) {
    return true;
  }
  return (
    evaluateTenantAuthorization(principal, "core.company.read", {
      scopeType: "TENANT",
      tenantId: principal.activeTenantId,
    }).allowed ||
    (Boolean(principal.activeCompanyId) &&
      evaluateTenantAuthorization(principal, "core.company.read", {
        scopeType: "COMPANY",
        tenantId: principal.activeTenantId,
        companyId: principal.activeCompanyId!,
      }).allowed)
  );
}

export function attachTenantWorkspaceGuard(params: { tenantPool: Pool; config: ServerConfig }) {
  return function guard(options?: {
    requireCompany?: boolean;
    requireWritable?: boolean;
    requiredModule?: ModuleCode;
    requiredPermission?: string;
    scopeType?: "TENANT" | "COMPANY" | "PLANT";
  }) {
    return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
      try {
        const loaded = await resolveTenantSessionFromRequest({
          req,
          tenantPool: params.tenantPool,
          config: params.config,
        });
        if (!loaded) {
          throw new AppError({
            statusCode: 401,
            code: "UNAUTHENTICATED",
            message: "Customer ERP workspace authentication is required.",
          });
        }

        if (req.method !== "GET" && req.method !== "HEAD" && req.method !== "OPTIONS") {
          await assertAllowedRealmOrigin({
            req,
            realm: "TENANT",
            pool: params.tenantPool,
            config: params.config,
          });
          validateCsrfTokenForRequest({
            req,
            realm: "TENANT",
            config: params.config,
            activeSession: {
              sessionId: loaded.principal.sessionId!,
              csrfTokenHash: loaded.csrfTokenHash,
            },
          });
        }

        const entitlements = await resolveTenantEntitlements(
          params.tenantPool,
          loaded.principal.activeTenantId,
        );

        if (entitlements.accessMode === "BLOCKED") {
          throw new AppError({
            statusCode: 403,
            code: "SUBSCRIPTION_REQUIRED",
            message: "Your organization subscription is suspended or inactive.",
          });
        }
        if (entitlements.accessMode === "EXPIRED_RESTRICTED") {
          throw new AppError({
            statusCode: 403,
            code: "SUBSCRIPTION_EXPIRED",
            message: "Your organization subscription has expired. Workspace features are locked.",
          });
        }
        if (options?.requireWritable && entitlements.accessMode === "GRACE_READ_ONLY") {
          throw new AppError({
            statusCode: 403,
            code: "SUBSCRIPTION_EXPIRED",
            message:
              "Your subscription is in read-only grace mode. Editing workspace records is restricted.",
          });
        }

        if (options?.requiredModule) {
          const decision = entitlements.modules[options.requiredModule];
          if (!decision?.allowed) {
            throw new AppError({
              statusCode: 403,
              code: "MODULE_NOT_LICENSED",
              message:
                decision?.reason ?? `Module '${options.requiredModule}' is not currently enabled.`,
            });
          }
        }

        const companyId = loaded.principal.activeCompanyId;
        if (options?.requireCompany && !companyId) {
          throw new AppError({
            statusCode: 400,
            code: "COMPANY_SELECTION_REQUIRED",
            message: "An active company context is required for this workspace operation.",
          });
        }

        const permission = options?.requiredPermission ?? "core.tenant.read";
        if (options?.scopeType) {
          const auth = evaluateTenantAuthorization(loaded.principal, permission, {
            scopeType: options.scopeType === "COMPANY" && !companyId ? "TENANT" : options.scopeType,
            tenantId: loaded.principal.activeTenantId,
            ...(companyId && options.scopeType !== "TENANT" ? { companyId } : {}),
            ...(loaded.principal.activePlantId && options.scopeType === "PLANT"
              ? { plantId: loaded.principal.activePlantId }
              : {}),
          });
          if (!auth.allowed) {
            throw new AppError({
              statusCode: 403,
              code: "UNAUTHORIZED",
              message: auth.reason,
            });
          }
        } else if (!hasEffectivePermission(loaded.principal, permission)) {
          throw new AppError({
            statusCode: 403,
            code: "UNAUTHORIZED",
            message: `Missing required workspace permission '${permission}'.`,
          });
        }

        req.principal = loaded.principal;
        (req as Request & { workspaceCtx?: TenantWorkspaceRequestContext }).workspaceCtx = {
          session: loaded,
          entitlements,
          tenantId: loaded.principal.activeTenantId,
          companyId,
          plantId: loaded.principal.activePlantId,
          userId: loaded.principal.userId,
          accessMode: entitlements.accessMode,
        };
        next();
      } catch (err) {
        next(err);
      }
    };
  };
}

export function getWorkspaceContext(req: Request): TenantWorkspaceRequestContext {
  const ctx = (req as Request & { workspaceCtx?: TenantWorkspaceRequestContext }).workspaceCtx;
  if (!ctx) {
    throw new AppError({
      statusCode: 401,
      code: "UNAUTHENTICATED",
      message: "Workspace authentication context is missing.",
    });
  }
  return ctx;
}

export async function runWorkspaceTx<T>(
  pool: Pool,
  ctx: TenantWorkspaceRequestContext,
  fn: (tx: { client: PoolClient }) => Promise<T>,
  options?: { scopeLevel?: "TENANT" | "COMPANY"; ignorePlantFilter?: boolean },
): Promise<T> {
  const scopeLevel = options?.scopeLevel ?? (ctx.companyId ? "COMPANY" : "TENANT");
  return withTenantTransaction(
    pool,
    {
      tenantId: ctx.tenantId,
      companyId: ctx.companyId,
      userId: ctx.userId,
      plantId: options?.ignorePlantFilter ? null : ctx.plantId,
      scopeLevel,
    },
    async ({ client }) => fn({ client }),
  );
}

export async function ensureCompanyScope(ctx: TenantWorkspaceRequestContext): Promise<string> {
  if (!ctx.companyId) {
    throw new AppError({
      statusCode: 400,
      code: "COMPANY_SELECTION_REQUIRED",
      message: "Select an active company before performing this operation.",
    });
  }
  return ctx.companyId;
}
