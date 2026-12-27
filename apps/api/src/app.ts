import cookieParser from "cookie-parser";
import express, { type Express } from "express";

import { AppError } from "./common/errors.js";
import { createDocsRouter } from "./documentation/openapi.js";
import { createErrorHandler } from "./middleware/error-handler.js";
import { createRequestContextMiddleware } from "./middleware/request-context.js";
import { createPlatformAuthRouter } from "./modules/auth/platform/platform-auth.routes.js";
import { createTenantAuthRouter } from "./modules/auth/tenant/tenant-auth.routes.js";
import { createBrandingRouter } from "./modules/branding/branding.routes.js";
import { createHealthRouter } from "./modules/health/health.routes.js";
import { createPlatformConsoleRouter } from "./modules/platform/console/console.routes.js";
import { createSystemRouter } from "./modules/platform/system.routes.js";
import { createTenantFoundationRouter } from "./modules/tenancy/tenant.routes.js";
import { createTenantWorkspaceRouter } from "./modules/tenant/workspace.routes.js";
import { createSecurityMiddleware } from "./security/headers-and-limits.js";
import type { ApiDependencies } from "./types/request.js";

export function createApiApp(deps: ApiDependencies): Express {
  const app = express();
  app.disable("x-powered-by");

  const { helmetMiddleware, corsMiddleware, rateLimitMiddleware } = createSecurityMiddleware(
    deps.config,
  );

  app.use(createRequestContextMiddleware(deps.config, deps.logger));
  app.use(helmetMiddleware);
  app.use(corsMiddleware);
  app.use(rateLimitMiddleware);
  app.use(cookieParser());
  app.use("/api/v1/tenant/profile/photo", express.json({ limit: "4mb" }));
  app.use(express.json({ limit: "1mb" }));

  const v1 = express.Router();
  v1.use(createHealthRouter(deps.pool, deps.config));
  v1.use(createBrandingRouter(deps.pool, deps.config));
  v1.use(createSystemRouter(deps.pool, deps.config, deps.enqueueVerificationJob));

  // Separated authentication realms mounted before tenant foundation gate
  v1.use(
    "/platform/auth",
    createPlatformAuthRouter({
      platformPool: deps.platformPool ?? deps.pool,
      config: deps.config,
      enqueueEmailJob: deps.enqueueAuthEmailJob,
    }),
  );
  v1.use(
    "/platform",
    createPlatformConsoleRouter({
      platformPool: deps.platformPool ?? deps.pool,
      config: deps.config,
      enqueueEmailJob: deps.enqueueAuthEmailJob,
    }),
  );
  v1.use(
    "/tenant/auth",
    createTenantAuthRouter({
      tenantPool: deps.pool,
      config: deps.config,
      enqueueEmailJob: deps.enqueueAuthEmailJob,
    }),
  );

  v1.use(createTenantWorkspaceRouter({ tenantPool: deps.pool, config: deps.config }));
  v1.use(createTenantFoundationRouter(deps.pool, deps.principalResolver));
  v1.use(createDocsRouter(deps.config));

  app.use("/api/v1", v1);

  app.use((req, _res, next) => {
    next(
      new AppError({
        statusCode: 404,
        code: "VALIDATION_ERROR",
        message: `Route '${req.method} ${req.originalUrl}' was not found.`,
      }),
    );
  });

  app.use(createErrorHandler(deps.logger));

  return app;
}
