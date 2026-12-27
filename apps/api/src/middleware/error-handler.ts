import {
  AuthorizationDeniedError,
  ModuleNotLicensedError,
  UsageLimitExceededError,
} from "@plantivo/entitlements";
import type { Logger } from "@plantivo/logger";
import { StorageSecurityError } from "@plantivo/tenancy";
import { ZodError } from "@plantivo/validation";
import type { NextFunction, Request, Response } from "express";

import { AppError, errorEnvelope } from "../common/errors.js";

export function createErrorHandler(logger: Logger) {
  return (err: unknown, req: Request, res: Response, _next: NextFunction): void => {
    const requestId = req.requestId ?? "unknown";

    if (err instanceof AppError) {
      res.status(err.statusCode).json(
        errorEnvelope({
          requestId,
          code: err.code,
          message: err.message,
          ...(err.details ? { details: err.details } : {}),
        }),
      );
      return;
    }

    if (err instanceof ModuleNotLicensedError) {
      res.status(403).json(
        errorEnvelope({
          requestId,
          code: "MODULE_NOT_LICENSED",
          message: "This module is unavailable for your subscription.",
          details: { moduleCode: err.decision.moduleCode, source: err.decision.source },
        }),
      );
      return;
    }

    if (err instanceof AuthorizationDeniedError) {
      res.status(403).json(
        errorEnvelope({
          requestId,
          code: "UNAUTHORIZED",
          message: err.message,
        }),
      );
      return;
    }

    if (err instanceof UsageLimitExceededError) {
      res.status(403).json(
        errorEnvelope({
          requestId,
          code: "USAGE_LIMIT_EXCEEDED",
          message: err.message,
          details: {
            resourceType: err.decision.resourceType,
            limit: err.decision.limit,
            currentUsage: err.decision.currentUsage,
          },
        }),
      );
      return;
    }

    if (err instanceof StorageSecurityError) {
      res.status(err.code === "FILE_TOO_LARGE" ? 413 : 403).json(
        errorEnvelope({
          requestId,
          code: err.code,
          message: err.message,
        }),
      );
      return;
    }

    if (err instanceof ZodError) {
      res.status(400).json(
        errorEnvelope({
          requestId,
          code: "VALIDATION_ERROR",
          message: "Request validation failed.",
          details: {
            issues: err.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
          },
        }),
      );
      return;
    }

    if (err instanceof SyntaxError && "body" in err) {
      res.status(400).json(
        errorEnvelope({
          requestId,
          code: "VALIDATION_ERROR",
          message: "Malformed JSON request payload.",
        }),
      );
      return;
    }

    if (err instanceof Error && err.message.includes("not allowed by Plantivo CORS policy")) {
      res.status(403).json(
        errorEnvelope({
          requestId,
          code: "FORBIDDEN",
          message: err.message,
        }),
      );
      return;
    }

    logger.error(
      {
        requestId,
        errorName: err instanceof Error ? err.name : "UnknownError",
        errorMessage: err instanceof Error ? err.message : String(err),
      },
      "Unhandled API error",
    );

    res.status(500).json(
      errorEnvelope({
        requestId,
        code: "INTERNAL_ERROR",
        message: "An unexpected internal error occurred.",
      }),
    );
  };
}
