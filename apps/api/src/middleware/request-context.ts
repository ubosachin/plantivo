import crypto from "node:crypto";

import type { ServerConfig } from "@plantivo/config/server";
import type { Logger } from "@plantivo/logger";
import { extractEffectiveHost } from "@plantivo/tenancy";
import type { NextFunction, Request, Response } from "express";

import { AppError } from "../common/errors.js";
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
