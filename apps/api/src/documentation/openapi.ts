import type { ServerConfig } from "@plantivo/config/server";
import { Router } from "express";
import swaggerUi from "swagger-ui-express";

import { AppError } from "../common/errors.js";

export function buildOpenApiDocument(config: ServerConfig) {
  return {
    openapi: "3.1.0",
    info: {
      title: "Plantivo ERP Platform API",
      version: config.APP_VERSION,
      description:
        "Phase 1 Multi-Tenant SaaS Foundation API for Plantivo (One Platform. Every Operation.).",
    },
    servers: [
      {
        url: "/api/v1",
        description: "Plantivo REST API v1",
      },
    ],
    paths: {
      "/health/live": {
        get: {
          tags: ["Health"],
          summary: "Liveness probe",
          responses: { "200": { description: "API process is alive" } },
        },
      },
      "/health/ready": {
        get: {
          tags: ["Health"],
          summary: "Readiness probe (PostgreSQL, migrations, worker heartbeat)",
          responses: {
            "200": { description: "API and PostgreSQL ready" },
            "503": { description: "Database unavailable" },
          },
        },
      },
      "/version": {
        get: {
          tags: ["Health"],
          summary: "Service version metadata",
          responses: { "200": { description: "Version info" } },
        },
      },
      "/public/branding": {
        get: {
          tags: ["Branding"],
          summary: "Resolve sanitized public branding for validated request hostname",
          responses: { "200": { description: "Public branding response with Plantivo fallback" } },
        },
      },
      "/system/status": {
        get: {
          tags: ["Diagnostics"],
          summary: "Phase 1 development system & tenant resolution status",
          responses: {
            "200": { description: "Telemetry status" },
            "403": { description: "Disabled in production" },
          },
        },
      },
      "/system/verification-job": {
        post: {
          tags: ["Diagnostics"],
          summary: "Enqueue an idempotent worker verification job (development only)",
          responses: {
            "202": { description: "Verification job queued" },
            "403": { description: "Disabled in production" },
          },
        },
      },
      "/tenant/context": {
        get: {
          tags: ["Tenant Foundation"],
          summary: "Return authenticated tenant/company principal context (Phase 2 auth protected)",
          responses: {
            "200": { description: "Authenticated tenant context" },
            "401": { description: "Unauthenticated" },
          },
        },
      },
      "/tenant/entitlements": {
        get: {
          tags: ["Tenant Foundation"],
          summary: "Evaluate tenant module entitlements (Phase 2 auth protected)",
          responses: {
            "200": { description: "Tenant module entitlements" },
            "401": { description: "Unauthenticated" },
          },
        },
      },
      "/tenant/usage": {
        get: {
          tags: ["Tenant Foundation"],
          summary: "Evaluate tenant usage and resource limits (Phase 2 auth protected)",
          responses: {
            "200": { description: "Tenant usage limits summary" },
            "401": { description: "Unauthenticated" },
          },
        },
      },
    },
  };
}

export function createDocsRouter(config: ServerConfig): Router {
  const router = Router();
  const isProd = config.NODE_ENV === "production" || config.APP_ENV === "production";
  const spec = buildOpenApiDocument(config);

  router.use((_req, _res, next) => {
    if (isProd) {
      next(
        new AppError({
          statusCode: 403,
          code: "ENDPOINT_DISABLED",
          message: "API documentation is disabled in production.",
        }),
      );
      return;
    }
    next();
  });

  router.get("/openapi.json", (_req, res) => {
    res.json(spec);
  });

  router.use("/docs", swaggerUi.serve, swaggerUi.setup(spec));
  return router;
}
