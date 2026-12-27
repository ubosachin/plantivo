export type AuditEventType =
  | "TENANT_CREATED"
  | "TENANT_UPDATED"
  | "TENANT_SUSPENDED"
  | "TENANT_REACTIVATED"
  | "TENANT_ARCHIVED"
  | "TENANT_ADMIN_INVITED"
  | "TENANT_ADMIN_INVITE_RESENT"
  | "TENANT_ADMIN_INVITE_REVOKED"
  | "TENANT_ADMIN_SUSPENDED"
  | "TENANT_ADMIN_REACTIVATED"
  | "PLATFORM_STAFF_INVITED"
  | "PLATFORM_ROLE_CHANGED"
  | "PLATFORM_MEMBERSHIP_SUSPENDED"
  | "PLATFORM_MEMBERSHIP_REACTIVATED"
  | "SUBSCRIPTION_ASSIGNED"
  | "ENTITLEMENT_CHANGED"
  | "MODULE_ENTITLEMENT_ENABLED"
  | "MODULE_ENTITLEMENT_DISABLED"
  | "MODULE_ENTITLEMENT_REVOKED"
  | "USAGE_LIMIT_CHANGED"
  | "USAGE_LIMIT_MODIFIED"
  | "DOMAIN_REGISTERED"
  | "DOMAIN_UPDATED"
  | "DOMAIN_REMOVED"
  | "PLATFORM_SETTINGS_CHANGED"
  | "PLATFORM_REPORT_EXPORTED"
  | "PLATFORM_SESSION_REVOKED"
  | "MODULE_ACCESS_DENIED"
  | "TENANT_ACCESS_DENIED"
  | "DATABASE_MIGRATION_COMPLETED"
  | "WORKER_JOB_FAILED"
  | "WORKER_JOB_RETRIED"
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
  | "AUTH_EMAIL_FAILED"
  | "WORKSPACE_PLANT_SELECTED"
  | "WORKSPACE_PREFERENCES_UPDATED"
  | "WORKSPACE_PREFERENCES_RESET"
  | "WORKSPACE_DASHBOARD_LAYOUT_UPDATED"
  | "WORKSPACE_DASHBOARD_LAYOUT_RESET"
  | "WORKSPACE_TASK_CREATED"
  | "WORKSPACE_TASK_UPDATED"
  | "WORKSPACE_TASK_STATUS_CHANGED"
  | "WORKSPACE_TASK_ARCHIVED"
  | "WORKSPACE_EVENT_CREATED"
  | "WORKSPACE_EVENT_UPDATED"
  | "WORKSPACE_EVENT_CANCELLED"
  | "WORKSPACE_NOTE_CREATED"
  | "WORKSPACE_NOTE_UPDATED"
  | "WORKSPACE_NOTE_ARCHIVED"
  | "WORKSPACE_FAVORITES_UPDATED"
  | "WORKSPACE_PROFILE_UPDATED"
  | "WORKSPACE_PROFILE_PHOTO_UPDATED"
  | "WORKSPACE_PROFILE_PHOTO_REMOVED";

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

export type StorageCategory =
  "branding" | "avatars" | "documents" | "drawings" | "invoices" | "exports";

export interface StorageObjectReference {
  tenantId: string;
  companyId: string | null;
  userId?: string | null | undefined;
  category: StorageCategory;
  objectKey: string;
  contentType: string;
  sizeBytes: number;
}

export interface SignedDownloadTokenPayload {
  tenantId: string;
  companyId: string | null;
  userId?: string | null | undefined;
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
