import type { ServerConfig } from "@plantivo/config/server";
import cors from "cors";
import type { RequestHandler } from "express";
import { rateLimit } from "express-rate-limit";
import helmet from "helmet";

import { errorEnvelope } from "../common/errors.js";

export function createSecurityMiddleware(config: ServerConfig): {
  helmetMiddleware: RequestHandler;
  corsMiddleware: RequestHandler;
  rateLimitMiddleware: RequestHandler;
} {
  const isProd = config.NODE_ENV === "production" || config.APP_ENV === "production";

  const helmetMiddleware = helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", "'unsafe-inline'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", "data:"],
      },
    },
    crossOriginResourcePolicy: { policy: "same-site" },
    hsts: isProd ? { maxAge: 31536000, includeSubDomains: true } : false,
  });

  const allowedOrigins = new Set(config.CORS_ALLOWED_ORIGINS);

  const corsMiddleware = cors({
    origin(origin, callback) {
      if (!origin) {
        callback(null, true);
        return;
      }
      if (allowedOrigins.has(origin)) {
        callback(null, true);
        return;
      }
      if (!isProd && config.TENANT_SUBDOMAINS_ENABLED) {
        try {
          const parsed = new URL(origin);
          if (
            parsed.hostname.endsWith(`.${config.PLATFORM_BASE_DOMAIN}`) &&
            (parsed.protocol === "http:" || parsed.protocol === "https:")
          ) {
            callback(null, true);
            return;
          }
        } catch {
          // Reject malformed origin below
        }
      }
      callback(new Error(`Origin '${origin}' is not allowed by Plantivo CORS policy.`));
    },
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "X-Request-Id", "X-CSRF-Token", "X-Auth-Challenge"],
  });

  const rateLimitMiddleware = rateLimit({
    windowMs: config.RATE_LIMIT_WINDOW_MS,
    limit: config.RATE_LIMIT_MAX,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    handler(req, res) {
      res.status(429).json(
        errorEnvelope({
          requestId: req.requestId ?? "rate-limit",
          code: "RATE_LIMIT_EXCEEDED",
          message: "Too many requests. Please retry after a short interval.",
        }),
      );
    },
  });

  return { helmetMiddleware, corsMiddleware, rateLimitMiddleware };
}
