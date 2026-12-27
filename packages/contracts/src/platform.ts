import type { AuthenticationRealm, PlatformPermissionCode, PlatformRole } from "./authorization.js";
import type {
  BillingCycle,
  EntitlementType,
  ModuleCode,
  PlanCode,
  SubscriptionAccessMode,
  SubscriptionStatus,
  UsageResourceType,
  UsageUnit,
} from "./entitlements.js";
import type {
  DomainType,
  DomainVerificationStatus,
  TenantBrandingConfig,
  TenantStatus,
} from "./tenancy.js";

export type DateRangePreset = "today" | "7d" | "30d" | "90d" | "fy" | "custom";

export interface PlatformDashboardKpis {
  totalOrganizations: number;
  activeOrganizations: number;
  trialOrganizations: number;
  suspendedOrganizations: number;
  expiredSubscriptions: number;
  activeSubscriptions: number;
  totalCompanies: number;
  manufacturingPlants: number;
  activeUserMemberships: number;
  storageUsageBytes: number;
  subscriptionsExpiringSoon: number;
  pendingAdminInvitations: number;
}

export interface PlatformDashboardSummaryResponse {
  range: {
    preset: DateRangePreset;
    from: string;
    to: string;
    comparisonNote: string;
  };
  kpis: PlatformDashboardKpis;
  recentOrganizations: OrganizationListItem[];
  trialsEndingSoon: SubscriptionOverviewItem[];
  expiringSubscriptions: SubscriptionOverviewItem[];
  approachingUsageLimits: UsageOverviewItem[];
  pendingInvitations: ClientAdministratorItem[];
  recentActivity: PlatformAuditLogItem[];
  jobsNeedingAttention: PlatformBackgroundJobItem[];
  lastUpdatedAt: string;
}

export interface PlatformDashboardTrendPoint {
  date: string;
  organizationsCreated: number;
  activeOrganizations: number;
  storageBytes: number;
}

export interface PlatformDashboardTrendsResponse {
  points: PlatformDashboardTrendPoint[];
  upcomingExpirations: Array<{ bucket: string; count: number }>;
  industryDistribution: Array<{ industry: string; count: number }>;
  comparisonAvailable: boolean;
}

export interface PlanDistributionItem {
  planCode: PlanCode;
  planName: string;
  organizationCount: number;
  activeCount: number;
  trialCount: number;
}

export interface ModuleAdoptionItem {
  moduleCode: ModuleCode;
  moduleName: string;
  category: string;
  isCore: boolean;
  isImplemented: boolean;
  licensedTenantCount: number;
  overrideEnableCount: number;
  overrideDisableCount: number;
}

export interface OrganizationListItem {
  tenantId: string;
  tenantCode: string;
  slug: string;
  displayName: string;
  legalName: string | null;
  industry: string;
  country: string | null;
  status: TenantStatus;
  primaryDomain: string | null;
  domainStatus: DomainVerificationStatus | null;
  planCode: PlanCode | null;
  planName: string | null;
  subscriptionStatus: SubscriptionStatus | null;
  activeMemberships: number;
  companyCount: number;
  plantCount: number;
  storageUsedBytes: number;
  storageLimitBytes: number | null;
  usagePeakPercent: number | null;
  periodEnd: string | null;
  trialEndsAt: string | null;
  version: number;
  createdAt: string;
}

export interface TenantCompanyMetadataItem {
  companyId: string;
  companyCode: string;
  legalName: string;
  displayName: string;
  status: "active" | "inactive";
  branchCount: number;
  plantCount: number;
  warehouseCount: number;
  activeMembershipCount: number;
}

export interface TenantSecuritySummary {
  activeSessionsCount: number;
  mfaEnabledAdminsCount: number;
  totalAdminsCount: number;
  failedLoginsLast24h: number;
  pendingInvitationsCount: number;
  recentEvents: Array<{
    id: string;
    eventType: string;
    severity: string;
    createdAt: string;
    requestId: string;
  }>;
}

export interface TenantStatusHistoryItem {
  id: string;
  previousStatus: TenantStatus;
  newStatus: TenantStatus;
  reason: string;
  referenceCode: string | null;
  actorName: string | null;
  actorEmail: string | null;
  requestId: string;
  createdAt: string;
}

export interface OrganizationDetailResponse {
  organization: OrganizationListItem & {
    defaultTimezone: string;
    defaultCurrency: string;
    defaultLanguage: string;
    primaryContactEmail: string | null;
    primaryContactPhone: string | null;
    suspendedAt: string | null;
    suspensionReason: string | null;
    suspensionReference: string | null;
    archivedAt: string | null;
    archiveReason: string | null;
  };
  branding: TenantBrandingConfig;
  statusHistory: TenantStatusHistoryItem[];
  companies: TenantCompanyMetadataItem[];
  administrators: ClientAdministratorItem[];
  subscription: SubscriptionOverviewItem | null;
  modules: TenantEffectiveModuleItem[];
  usage: UsageOverviewItem[];
  domains: DomainRegistryItem[];
  securitySummary: TenantSecuritySummary;
  recentActivity: PlatformAuditLogItem[];
}

export interface TenantEffectiveModuleItem {
  moduleId: string;
  moduleCode: ModuleCode;
  moduleName: string;
  category: string;
  description: string | null;
  isCore: boolean;
  isActive: boolean;
  implementationState: "AVAILABLE" | "UNDER_DEVELOPMENT" | "REGISTERED" | "DISABLED";
  includedInPlan: boolean;
  overrideType: EntitlementType | null;
  overrideId: string | null;
  overrideReason: string | null;
  effectiveFrom: string | null;
  effectiveUntil: string | null;
  effectiveAllowed: boolean;
  accessMode: SubscriptionAccessMode;
  dependencies: ModuleCode[];
}

export interface ProvisionTenantRequest {
  idempotencyKey: string;
  displayName: string;
  legalName?: string | undefined;
  tenantCode: string;
  slug: string;
  industry: string;
  country?: string | undefined;
  defaultTimezone: string;
  defaultCurrency: string;
  defaultLanguage: string;
  primaryContactEmail: string;
  primaryContactPhone?: string | undefined;
  subdomainSlug: string;
  initialCompanyName: string;
  initialCompanyCode: string;
  organizationStatus: "TRIAL" | "ACTIVE";
  planVersionId: string;
  subscriptionStatus: "TRIALING" | "ACTIVE";
  billingCycle: BillingCycle;
  startsAt?: string | undefined;
  trialEndsAt?: string | undefined;
  periodEnd: string;
  initialAdminName: string;
  initialAdminEmail: string;
  initialAdminEmployeeCode: string;
  initialAdminRole: "OWNER" | "ADMIN";
  sendInvitation: boolean;
}

export interface ProvisionTenantResult {
  tenantId: string;
  tenantCode: string;
  slug: string;
  displayName: string;
  companyId: string;
  companyCode: string;
  subscriptionId: string;
  domainHostname: string;
  initialAdminUserId: string;
  invitationId: string | null;
  emailStatus: "sent" | "queued" | "failed" | "skipped";
  idempotentReplay: boolean;
}

export interface ClientAdministratorItem {
  tenantMembershipId: string;
  userId: string;
  tenantId: string;
  tenantName: string;
  tenantCode: string;
  displayName: string;
  normalizedEmail: string;
  membershipType: "OWNER" | "ADMIN";
  membershipStatus: "invited" | "active" | "inactive" | "suspended" | "disabled";
  userStatus: "invited" | "active" | "inactive" | "suspended" | "disabled";
  mfaEnabled: boolean;
  latestInvitationId: string | null;
  invitationStatus: "pending" | "accepted" | "revoked" | "expired" | "none";
  invitationExpiresAt: string | null;
  invitedAt: string | null;
  acceptedAt: string | null;
}

export interface PlanCatalogItem {
  planId: string;
  planCode: PlanCode;
  name: string;
  description: string | null;
  status: string;
  versions: Array<{
    planVersionId: string;
    version: number;
    status: string;
    effectiveFrom: string;
    moduleCodes: ModuleCode[];
    limits: Array<{
      resourceType: UsageResourceType;
      unit: UsageUnit;
      limitValue: number | null;
      isUnlimited: boolean;
    }>;
  }>;
}

export interface SubscriptionOverviewItem {
  subscriptionId: string;
  tenantId: string;
  tenantName: string;
  tenantCode: string;
  planId: string;
  planCode: PlanCode;
  planName: string;
  planVersionId: string;
  planVersion: number;
  billingCycle: BillingCycle;
  subscriptionStatus: SubscriptionStatus;
  startsAt: string;
  trialEndsAt: string | null;
  currentPeriodStart: string;
  currentPeriodEnd: string;
  gracePeriodEndsAt: string | null;
  daysRemaining: number | null;
  cancelAtPeriodEnd: boolean;
  createdAt: string;
}

export interface ModuleRegistryOverviewItem {
  moduleId: string;
  moduleCode: ModuleCode;
  name: string;
  description: string | null;
  category: string;
  isCore: boolean;
  isActive: boolean;
  implementationState: "AVAILABLE" | "UNDER_DEVELOPMENT" | "REGISTERED" | "DISABLED";
  licensedTenantCount: number;
  activeOverrideCount: number;
  associatedPlanVersions: Array<{
    planVersionId: string;
    planCode: PlanCode;
    planName: string;
    version: number;
  }>;
  dependencies: ModuleCode[];
  dependents: ModuleCode[];
}

export interface EntitlementOverviewItem {
  entitlementId: string;
  tenantId: string;
  tenantName: string;
  tenantCode: string;
  moduleId: string;
  moduleCode: ModuleCode;
  moduleName: string;
  entitlementType: EntitlementType;
  effectiveFrom: string;
  effectiveUntil: string | null;
  reason: string;
  createdAt: string;
  updatedAt: string;
}

export type UsageStatus =
  | "NORMAL"
  | "APPROACHING_LIMIT"
  | "LIMIT_REACHED"
  | "OVER_LIMIT"
  | "UNLIMITED"
  | "UNAVAILABLE";

export interface UsageOverviewItem {
  tenantId: string;
  tenantName: string;
  tenantCode: string;
  resourceType: UsageResourceType;
  unit: UsageUnit;
  currentUsage: number | null;
  limitValue: number | null;
  isUnlimited: boolean;
  remainingAllowance: number | null;
  consumptionPercent: number | null;
  lastCalculatedAt: string | null;
  status: UsageStatus;
  source: "TENANT_OVERRIDE" | "PLAN_DEFAULT" | "UNLIMITED";
}

export interface DomainRegistryItem {
  domainId: string;
  tenantId: string;
  tenantName: string;
  tenantCode: string;
  hostname: string;
  domainType: DomainType;
  verificationStatus: DomainVerificationStatus;
  verifiedAt: string | null;
  isPrimary: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface BrandingOverviewItem {
  tenantId: string;
  tenantName: string;
  tenantCode: string;
  slug: string;
  completenessPercent: number;
  branding: TenantBrandingConfig;
  updatedAt: string;
}

export interface PlatformTeamMemberItem {
  membershipId: string;
  userId: string;
  displayName: string;
  normalizedEmail: string;
  platformRole: PlatformRole;
  membershipStatus: "invited" | "active" | "inactive" | "suspended" | "disabled";
  userStatus: "invited" | "active" | "inactive" | "suspended" | "disabled";
  mfaEnabled: boolean;
  lastLoginAt: string | null;
  invitationId: string | null;
  invitationStatus: "pending" | "accepted" | "revoked" | "expired" | "none";
  invitationExpiresAt: string | null;
  permissions: PlatformPermissionCode[];
  createdAt: string;
}

export interface PlatformNotificationItem {
  notificationId: string;
  category: string;
  severity: "info" | "warning" | "high" | "critical";
  title: string;
  message: string;
  relatedTenantId: string | null;
  relatedTenantName: string | null;
  relatedResource: string | null;
  isRead: boolean;
  readAt: string | null;
  createdAt: string;
}

export interface GlobalSearchResult {
  query: string;
  groups: {
    organizations: Array<{
      tenantId: string;
      tenantCode: string;
      displayName: string;
      status: TenantStatus;
      href: string;
    }>;
    administrators: Array<{
      userId: string;
      displayName: string;
      email: string;
      tenantId: string;
      tenantName: string;
      href: string;
    }>;
    domains: Array<{
      domainId: string;
      hostname: string;
      tenantId: string;
      tenantName: string;
      verificationStatus: DomainVerificationStatus;
      href: string;
    }>;
    subscriptions: Array<{
      subscriptionId: string;
      tenantId: string;
      tenantName: string;
      planName: string;
      subscriptionStatus: SubscriptionStatus;
      href: string;
    }>;
    modules: Array<{
      moduleId: string;
      moduleCode: ModuleCode;
      name: string;
      category: string;
      href: string;
    }>;
    navigation: Array<{
      title: string;
      section: string;
      href: string;
    }>;
  };
}

export interface PlatformSecurityEventItem {
  id: string;
  createdAt: string;
  eventType: string;
  severity: "info" | "warning" | "high" | "critical";
  actorUserId: string | null;
  actorName: string | null;
  actorEmail: string | null;
  outcome: string;
  authenticationRealm: AuthenticationRealm;
  networkReference: string;
  requestId: string;
  safeMetadata: Record<string, unknown>;
}

export interface PlatformSessionAdminItem {
  sessionId: string;
  userId: string;
  displayName: string;
  normalizedEmail: string;
  platformRole: PlatformRole;
  deviceLabel: string;
  browserFamily: string;
  operatingSystem: string;
  networkReference: string;
  authenticationLevel: string;
  authenticatedAt: string;
  lastActivityAt: string;
  idleExpiresAt: string;
  status: "active" | "revoked" | "expired";
  isCurrent: boolean;
}

export interface PlatformSecuritySummaryResponse {
  activePlatformSessions: number;
  activeStaffCount: number;
  mfaEnrolledStaffCount: number;
  failedLogins24h: number;
  restrictedAccountsCount: number;
  suspendedMembershipsCount: number;
  recentPrivilegeChangesCount: number;
  recentRecoveryEventsCount: number;
}

export interface PlatformAuditLogItem {
  id: string;
  createdAt: string;
  actorUserId: string | null;
  actorName: string | null;
  actorEmail: string | null;
  actorType: string;
  actorRole: string | null;
  eventType: string;
  targetTenantId: string | null;
  targetTenantName: string | null;
  entityType: string;
  entityId: string;
  outcome: "success" | "denied" | "failure";
  requestId: string;
  reason: string | null;
  safeMetadata: Record<string, unknown>;
}

export interface PlatformSystemHealthResponse {
  apiStatus: "operational";
  version: string;
  environment: string;
  checkedAt: string;
  database: {
    status: "connected" | "unavailable";
    latencyMs: number | null;
    poolTotalCount: number | null;
    poolIdleCount: number | null;
    poolWaitingCount: number | null;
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
  emailService: {
    driver: "local" | "smtp";
    status: "configured" | "not_configured";
    sentLast24h: number;
    failedLast24h: number;
  };
  storageAdapter: {
    driver: "local" | "s3";
    status: "ready" | "not_configured";
  };
  queues: Array<{
    queueName: string;
    activeCount: number;
    retryCount: number;
    failedCount: number;
    completedCount: number;
  }>;
  metricsAvailability: {
    cpuUsage: string;
    memoryUsage: string;
    networkThroughput: string;
    lastBackupTimestamp: string | null;
  };
}

export interface PlatformBackgroundJobItem {
  jobId: string;
  queueName: string;
  jobCategory: string;
  tenantId: string | null;
  tenantName: string | null;
  status: string;
  attemptCount: number;
  retryLimit: number;
  canRetry: boolean;
  safeFailureCategory: string | null;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
}

export interface PlatformSettingsState {
  general: {
    productDisplayName: string;
    supportEmail: string;
    supportPhone: string;
    defaultTimezone: string;
    defaultLanguage: string;
    defaultCurrency: string;
    dateDisplayFormat: "YYYY-MM-DD" | "DD/MM/YYYY" | "MM/DD/YYYY" | "MEDIUM_TEXT";
  };
  organizationDefaults: {
    defaultTrialPlanCode: PlanCode;
    defaultTrialDays: number;
    usageWarningThresholdPercent: number;
    defaultLanguage: string;
    defaultTimezone: string;
  };
  notifications: {
    trialReminderDaysBefore: number;
    subscriptionExpiryReminderDaysBefore: number;
    usageWarningThresholdPercent: number;
    notifyOnJobFailures: boolean;
    notifyOnSecurityEvents: boolean;
  };
  securitySummary: {
    platformMfaRequired: true;
    platformSessionIdleMinutes: number;
    platformSessionAbsoluteHours: number;
    platformReauthMinutes: number;
    minPasswordLength: number;
    loginFailureThreshold: number;
    loginRestrictionMinutes: number;
  };
  versions: {
    general: number;
    organizationDefaults: number;
    notifications: number;
  };
}

export interface PlatformSettingHistoryItem {
  id: string;
  settingKey: string;
  previousSafeValue: Record<string, unknown> | null;
  newSafeValue: Record<string, unknown>;
  actorName: string | null;
  actorEmail: string | null;
  reason: string | null;
  requestId: string;
  createdAt: string;
}

export interface OperationalReportCatalogItem {
  reportCode:
    | "ORGANIZATION_DIRECTORY"
    | "ACTIVE_SUSPENDED_ORGANIZATIONS"
    | "SUBSCRIPTION_STATUS"
    | "TRIAL_EXPIRY"
    | "MODULE_ADOPTION"
    | "RESOURCE_CONSUMPTION"
    | "PENDING_ADMIN_INVITATIONS"
    | "PLATFORM_ADMIN_ACTIVITY"
    | "PLATFORM_SECURITY_SUMMARY"
    | "BACKGROUND_JOB_SUMMARY";
  title: string;
  description: string;
  category: string;
  requiredPermission: PlatformPermissionCode;
  exportPermission: PlatformPermissionCode;
  canExport: boolean;
}

export interface OperationalReportPreview {
  reportCode: OperationalReportCatalogItem["reportCode"];
  title: string;
  generatedAt: string;
  columns: Array<{ key: string; label: string }>;
  rows: Array<Record<string, string | number | boolean | null>>;
  totalRows: number;
}

export interface OperationalExportRecord {
  exportId: string;
  reportCode: OperationalReportCatalogItem["reportCode"];
  format: "csv" | "xlsx";
  rowCount: number;
  downloadUrl: string;
  expiresAt: string;
  createdAt: string;
}
