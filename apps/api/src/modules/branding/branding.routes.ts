import type { ServerConfig } from "@plantivo/config/server";
import { resolvePublicBranding } from "@plantivo/tenancy";
import { Router } from "express";
import type { Pool } from "pg";

import { okEnvelope } from "../../common/errors.js";

export function createBrandingRouter(pool: Pool, config: ServerConfig): Router {
  const router = Router();

  router.get("/public/branding", async (req, res, next) => {
    try {
      const branding = await resolvePublicBranding(pool, req.effectiveHost, config);
      res.json(okEnvelope(req.requestId, branding));
    } catch (err) {
      next(err);
    }
  });

  return router;
}
