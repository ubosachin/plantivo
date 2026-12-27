import type {
  ApiErrorResponse,
  ApiMeta,
  ApiSuccessResponse,
  PlantivoErrorCode,
} from "@plantivo/contracts";

export class AppError extends Error {
  readonly statusCode: number;
  readonly code: PlantivoErrorCode;
  readonly details: Record<string, unknown> | undefined;

  constructor(params: {
    statusCode: number;
    code: PlantivoErrorCode;
    message: string;
    details?: Record<string, unknown>;
  }) {
    super(params.message);
    this.name = "AppError";
    this.statusCode = params.statusCode;
    this.code = params.code;
    this.details = params.details;
  }
}

export function buildApiMeta(requestId: string): ApiMeta {
  return {
    requestId,
    timestamp: new Date().toISOString(),
  };
}

export function okEnvelope<T>(requestId: string, data: T): ApiSuccessResponse<T> {
  return {
    success: true,
    data,
    meta: buildApiMeta(requestId),
  };
}

export function errorEnvelope(params: {
  requestId: string;
  code: PlantivoErrorCode;
  message: string;
  details?: Record<string, unknown>;
}): ApiErrorResponse {
  return {
    success: false,
    error: {
      code: params.code,
      message: params.message,
      ...(params.details ? { details: params.details } : {}),
    },
    meta: buildApiMeta(params.requestId),
  };
}
