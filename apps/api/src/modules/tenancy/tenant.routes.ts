import { evaluateTenantAuthorization } from "@plantivo/authorization";
import { withTenantTransaction } from "@plantivo/database";
import { Router } from "express";
import type { Pool } from "pg";

import { AppError, okEnvelope } from "../../common/errors.js";
import { createAuthRequiredMiddleware } from "../../middleware/request-context.js";
import type { PrincipalResolver } from "../../types/request.js";
import { resolveTenantEntitlements } from "../entitlements/entitlements.service.js";
import { getTenantUsageSummary } from "../usage/usage.service.js";

export function createTenantFoundationRouter(
  pool: Pool,
  principalResolver: PrincipalResolver,
): Router {
  const router = Router();
  const requireAuth = createAuthRequiredMiddleware(principalResolver);

  router.use("/tenant", requireAuth);

  router.get("/tenant/context", async (req, res, next) => {
    try {
      const principal = req.principal;
      if (!principal || principal.principalType !== "TENANT_USER") {
        throw new AppError({
          statusCode: 403,
          code: "UNAUTHORIZED",
          message: "Tenant principal is required for tenant context access.",
        });
      }

      const authDecision = evaluateTenantAuthorization(principal, "core.tenant.read", {
        scopeType: "TENANT",
        tenantId: principal.activeTenantId,
      });
      if (!authDecision.allowed) {
        throw new AppError({
          statusCode: 403,
          code: "UNAUTHORIZED",
          message: authDecision.reason,
        });
      }

      const tenantRow = await withTenantTransaction(
        pool,
        {
          tenantId: principal.activeTenantId,
          companyId: principal.activeCompanyId,
          userId: principal.userId,
          plantId: principal.activePlantId,
          scopeLevel: principal.activeCompanyId ? "COMPANY" : "TENANT",
        },
        async ({ client }) => {
          const result = await client.query<{
            id: string;
            tenant_code: string;
            slug: string;
            display_name: string;
            status: string;
            default_timezone: string;
            default_currency: string;
            default_language: string;
          }>(
            `SELECT id, tenant_code, slug, display_name, status, default_timezone, default_currency, default_language
             FROM platform.tenants WHERE id = $1 LIMIT 1`,
            [principal.activeTenantId],
          );
          return result.rows[0] ?? null;
        },
      );

      if (!tenantRow) {
        throw new AppError({
          statusCode: 404,
          code: "TENANT_NOT_FOUND",
          message: "Tenant context could not be loaded.",
        });
      }

      res.json(
        okEnvelope(req.requestId, {
          tenant: {
            tenantId: tenantRow.id,
            tenantCode: tenantRow.tenant_code,
            slug: tenantRow.slug,
            displayName: tenantRow.display_name,
            status: tenantRow.status,
            defaultTimezone: tenantRow.default_timezone,
            defaultCurrency: tenantRow.default_currency,
            defaultLanguage: tenantRow.default_language,
          },
          principal: {
            userId: principal.userId,
            activeCompanyId: principal.activeCompanyId,
            activePlantId: principal.activePlantId,
            membershipType: principal.membership.membershipType,
          },
        }),
      );
    } catch (err) {
      next(err);
    }
  });

  router.get("/tenant/entitlements", async (req, res, next) => {
    try {
      const principal = req.principal;
      if (!principal || principal.principalType !== "TENANT_USER") {
        throw new AppError({
          statusCode: 403,
          code: "UNAUTHORIZED",
          message: "Tenant principal is required to evaluate entitlements.",
        });
      }

      const authDecision = evaluateTenantAuthorization(principal, "core.tenant.read", {
        scopeType: "TENANT",
        tenantId: principal.activeTenantId,
      });
      if (!authDecision.allowed) {
        throw new AppError({
          statusCode: 403,
          code: "UNAUTHORIZED",
          message: authDecision.reason,
        });
      }

      const summary = await resolveTenantEntitlements(pool, principal.activeTenantId);
      if (summary.accessMode === "BLOCKED") {
        throw new AppError({
          statusCode: 403,
          code: "SUBSCRIPTION_REQUIRED",
          message: "Your organization subscription is suspended or inactive.",
        });
      }
      res.json(okEnvelope(req.requestId, summary));
    } catch (err) {
      next(err);
    }
  });

  router.get("/tenant/usage", async (req, res, next) => {
    try {
      const principal = req.principal;
      if (!principal || principal.principalType !== "TENANT_USER") {
        throw new AppError({
          statusCode: 403,
          code: "UNAUTHORIZED",
          message: "Tenant principal is required to inspect resource usage.",
        });
      }

      const authDecision = evaluateTenantAuthorization(principal, "core.tenant.read", {
        scopeType: "TENANT",
        tenantId: principal.activeTenantId,
      });
      if (!authDecision.allowed) {
        throw new AppError({
          statusCode: 403,
          code: "UNAUTHORIZED",
          message: authDecision.reason,
        });
      }

      const usage = await getTenantUsageSummary(pool, principal.activeTenantId);
      res.json(okEnvelope(req.requestId, usage));
    } catch (err) {
      next(err);
    }
  });

  return router;
}
