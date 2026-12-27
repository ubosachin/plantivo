export type PlantivoErrorCode =
  | "VALIDATION_ERROR"
  | "UNAUTHENTICATED"
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "TENANT_NOT_FOUND"
  | "TENANT_SUSPENDED"
  | "TENANT_ARCHIVED"
  | "INVALID_DOMAIN"
  | "RESERVED_SUBDOMAIN"
  | "DOMAIN_UNVERIFIED"
  | "DOMAIN_CONFLICT"
  | "MODULE_NOT_LICENSED"
  | "SUBSCRIPTION_REQUIRED"
  | "SUBSCRIPTION_EXPIRED"
  | "USAGE_LIMIT_EXCEEDED"
  | "CROSS_TENANT_ACCESS_DENIED"
  | "CROSS_COMPANY_ACCESS_DENIED"
  | "STORAGE_ACCESS_DENIED"
  | "INVALID_FILE_TYPE"
  | "FILE_TOO_LARGE"
  | "ENDPOINT_DISABLED"
  | "RATE_LIMIT_EXCEEDED"
  | "DATABASE_UNAVAILABLE"
  | "INTERNAL_ERROR";

export interface ApiMeta {
  requestId: string;
  timestamp: string;
}

export interface ApiSuccessResponse<T> {
  success: true;
  data: T;
  meta: ApiMeta;
}

export interface ApiErrorDetail {
  code: PlantivoErrorCode;
  message: string;
  details?: Record<string, unknown>;
}

export interface ApiErrorResponse {
  success: false;
  error: ApiErrorDetail;
  meta: ApiMeta;
}

export type ApiResponse<T> = ApiSuccessResponse<T> | ApiErrorResponse;
