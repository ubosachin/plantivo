import { Router } from "express";

import { createConsoleCommercialRouter } from "./console-commercial.routes.js";
import { createConsoleOperationsRouter } from "./console-operations.routes.js";
import {
  createConsoleOrganizationsRouter,
  type ConsoleRouterDeps,
} from "./console-organizations.routes.js";

export function createPlatformConsoleRouter(deps: ConsoleRouterDeps): Router {
  const router = Router();
  router.use(createConsoleOrganizationsRouter(deps));
  router.use(createConsoleCommercialRouter(deps));
  router.use(createConsoleOperationsRouter(deps));
  return router;
}
