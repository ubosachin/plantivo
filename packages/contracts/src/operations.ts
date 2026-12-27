export type AuditEventType =
  | "TENANT_CREATED"
  | "TENANT_UPDATED"
  | "TENANT_SUSPENDED"
  | "TENANT_REACTIVATED"
  | "DOMAIN_REGISTERED"
  | "SUBSCRIPTION_ASSIGNED"
  | "ENTITLEMENT_CHANGED"
  | "USAGE_LIMIT_CHANGED"
  | "MODULE_ACCESS_DENIED"
  | "TENANT_ACCESS_DENIED"
  | "DATABASE_MIGRATION_COMPLETED"
  | "WORKER_JOB_FAILED"
  | "AUTH_LOGIN_SUCCESS"
  | "AUTH_LOGIN_FAILURE"
  | "AUTH_LOGIN_RESTRICTED"
  | "AUTH_LOGOUT"
  | "AUTH_LOGOUT_ALL"
  | "AUTH_ACCOUNT_ACTIVATED"
  | "AUTH_PASSWORD_CHANGED"
  | "AUTH_PASSWORD_RESET_REQUESTED"
  | "AUTH_PASSWORD_RESET_COMPLETED"
  | "AUTH_MFA_ENROLLED"
  | "AUTH_MFA_VERIFIED"
  | "AUTH_MFA_FAILED"
  | "AUTH_MFA_REPLACED"
  | "AUTH_MFA_DISABLED"
  | "AUTH_RECOVERY_CODE_USED"
  | "AUTH_MFA_RECOVERY_REGENERATED"
  | "AUTH_SESSION_CREATED"
  | "AUTH_SESSION_REVOKED"
  | "AUTH_SESSION_EXPIRED"
  | "AUTH_REAUTHENTICATED"
  | "AUTH_TENANT_SELECTED"
  | "AUTH_TENANT_SWITCHED"
  | "AUTH_COMPANY_SELECTED"
  | "AUTH_COMPANY_SWITCHED"
  | "AUTH_ACCESS_DENIED"
  | "AUTH_MEMBERSHIP_INACTIVE"
  | "AUTH_PLATFORM_OWNER_BOOTSTRAPPED"
  | "AUTH_TENANT_ADMIN_PROVISIONED"
  | "AUTH_EMAIL_DISPATCHED"
  | "AUTH_EMAIL_FAILED";

export type AuditOutcome = "success" | "denied" | "failure";

export type AuditActorType = "TENANT_USER" | "PLATFORM_ADMIN" | "SYSTEM" | "WORKER";

export interface AuditRecordInput {
  scope: "PLATFORM" | "TENANT";
  tenantId?: string | null;
  companyId?: string | null;
  actorUserId?: string | null;
  actorType: AuditActorType;
  eventType: AuditEventType;
  entityType: string;
  entityId: string;
  requestId: string;
  outcome: AuditOutcome;
  safeMetadata?: Record<string, unknown>;
}

export type StorageDriver = "local" | "s3";

export type StorageCategory = "branding" | "documents" | "drawings" | "invoices" | "exports";

export interface StorageObjectReference {
  tenantId: string;
  companyId: string | null;
  category: StorageCategory;
  objectKey: string;
  contentType: string;
  sizeBytes: number;
}

export interface SignedDownloadTokenPayload {
  tenantId: string;
  companyId: string | null;
  objectKey: string;
  expiresAtEpochMs: number;
}

export interface HealthLiveResponse {
  status: "ok";
  service: "plantivo-api";
  version: string;
  uptimeSeconds: number;
}

export interface HealthReadyResponse {
  status: "ready" | "degraded" | "unavailable";
  database: {
    status: "connected" | "unavailable";
    latencyMs: number | null;
  };
  migrations: {
    status: "ready" | "pending" | "unavailable";
    appliedCount: number;
  };
  worker: {
    status: "operational" | "stale" | "unavailable";
    activeWorkers: number;
    lastHeartbeatAt: string | null;
  };
}

export interface SystemStatusResponse {
  productName: "Plantivo";
  tagline: "One Platform. Every Operation.";
  environment: string;
  version: string;
  apiStatus: "operational";
  database: HealthReadyResponse["database"];
  migrations: HealthReadyResponse["migrations"];
  worker: HealthReadyResponse["worker"];
  tenancy: {
    resolvedHost: string;
    hostKind: string;
    tenantSlug: string | null;
    tenantDisplayName: string | null;
    tenantStatus: string | null;
    resolutionReason: string;
  };
  checkedAt: string;
}

export interface VerificationJobRequest {
  note?: string;
  idempotencyKey?: string;
  tenantSlug?: string;
}

export interface VerificationJobResponse {
  queued: boolean;
  jobId: string;
  idempotencyKey: string;
  tenantId: string | null;
  queueName: string;
}
