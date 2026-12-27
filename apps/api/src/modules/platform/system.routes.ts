import crypto from "node:crypto";

import type { ServerConfig } from "@plantivo/config/server";
import type { SystemStatusResponse, VerificationJobResponse } from "@plantivo/contracts";
import { resolveTenantFromHost } from "@plantivo/tenancy";
import { verificationJobRequestSchema } from "@plantivo/validation";
import { Router } from "express";
import type { Pool } from "pg";

import { AppError, okEnvelope } from "../../common/errors.js";
import type { ApiDependencies } from "../../types/request.js";
import { probeSystemReadiness } from "../health/health.routes.js";

export function createSystemRouter(
  pool: Pool,
  config: ServerConfig,
  enqueueVerificationJob: ApiDependencies["enqueueVerificationJob"],
): Router {
  const router = Router();
  const isProd = config.NODE_ENV === "production" || config.APP_ENV === "production";

  router.get("/system/status", async (req, res, next) => {
    try {
      if (isProd) {
        throw new AppError({
          statusCode: 403,
          code: "ENDPOINT_DISABLED",
          message: "Detailed system diagnostics are disabled in public production mode.",
        });
      }

      const [readiness, hostResolution] = await Promise.all([
        probeSystemReadiness(pool, config),
        resolveTenantFromHost(pool, req.effectiveHost, config),
      ]);

      const response: SystemStatusResponse = {
        productName: "Plantivo",
        tagline: "One Platform. Every Operation.",
        environment: config.APP_ENV,
        version: config.APP_VERSION,
        apiStatus: "operational",
        database: readiness.database,
        migrations: readiness.migrations,
        worker: readiness.worker,
        tenancy: {
          resolvedHost: hostResolution.normalizedHost,
          hostKind: hostResolution.hostKind,
          tenantSlug: hostResolution.tenant?.slug ?? null,
          tenantDisplayName: hostResolution.tenant?.displayName ?? null,
          tenantStatus: hostResolution.tenant?.status ?? null,
          resolutionReason: hostResolution.reason,
        },
        checkedAt: new Date().toISOString(),
      };

      res.json(okEnvelope(req.requestId, response));
    } catch (err) {
      next(err);
    }
  });

  router.post("/system/verification-job", async (req, res, next) => {
    try {
      if (isProd) {
        throw new AppError({
          statusCode: 403,
          code: "ENDPOINT_DISABLED",
          message: "Development verification mutation endpoints are disabled in production.",
        });
      }

      const parsed = verificationJobRequestSchema.parse(req.body ?? {});
      let tenantId: string | null = null;

      if (parsed.tenantSlug) {
        const candidateHost = `${parsed.tenantSlug}.${config.PLATFORM_BASE_DOMAIN}`;
        const resolution = await resolveTenantFromHost(pool, candidateHost, config);
        if (!resolution.tenant) {
          throw new AppError({
            statusCode: 404,
            code: "TENANT_NOT_FOUND",
            message: `Tenant '${parsed.tenantSlug}' could not be resolved.`,
          });
        }
        tenantId = resolution.tenant.tenantId;
      } else {
        const resolution = await resolveTenantFromHost(pool, req.effectiveHost, config);
        tenantId = resolution.tenant?.tenantId ?? null;
      }

      const idempotencyKey = parsed.idempotencyKey ?? `verify-${crypto.randomUUID()}`;
      const jobId = await enqueueVerificationJob({
        idempotencyKey,
        note: parsed.note,
        tenantId,
        requestId: req.requestId,
      });

      const payload: VerificationJobResponse = {
        queued: true,
        jobId,
        idempotencyKey,
        tenantId,
        queueName: "tenant-verification",
      };

      res.status(202).json(okEnvelope(req.requestId, payload));
    } catch (err) {
      next(err);
    }
  });

  return router;
}
