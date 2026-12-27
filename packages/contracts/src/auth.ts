import type {
  AuthenticationLevel,
  AuthenticationRealm,
  PlatformPermissionCode,
  PlatformRole,
} from "./authorization.js";
import type { ModuleCode, SubscriptionAccessMode } from "./entitlements.js";
import type { TenantBrandingConfig, TenantStatus } from "./tenancy.js";

export type UserLifecycleStatus = "invited" | "active" | "inactive" | "suspended" | "disabled";

export type MembershipLifecycleStatus =
  "invited" | "active" | "inactive" | "suspended" | "disabled";

export type ChallengeType =
  | "MFA_LOGIN"
  | "MFA_ENROLLMENT"
  | "TENANT_SELECTION"
  | "COMPANY_SELECTION"
  | "REAUTHENTICATION"
  | "ACCOUNT_ACTIVATION"
  | "PASSWORD_CHANGE_REQUIRED"
  | "TENANT_HANDOFF";

export type AuthSecuritySeverity = "info" | "warning" | "high" | "critical";

export type AuthNextStep =
  | "AUTHENTICATED"
  | "MFA_REQUIRED"
  | "MFA_ENROLLMENT_REQUIRED"
  | "PASSWORD_CHANGE_REQUIRED"
  | "TENANT_SELECTION_REQUIRED"
  | "COMPANY_SELECTION_REQUIRED"
  | "SUBSCRIPTION_EXPIRED"
  | "ACCOUNT_RESTRICTED";

export interface CsrfTokenResponse {
  csrfToken: string;
  realm: AuthenticationRealm;
}

export interface EligibleTenantOption {
  tenantId: string;
  tenantCode: string;
  slug: string;
  displayName: string;
  status: TenantStatus;
  primaryHostname: string | null;
  logoObjectKey: string | null;
  roleSummary: string;
  companyCount: number;
  mfaRequired: boolean;
  accessMode: SubscriptionAccessMode;
  accessible: boolean;
  restrictionReason: string | null;
}

export interface EligibleCompanyOption {
  companyId: string;
  companyCode: string;
  legalName: string;
  displayName: string;
  status: "active" | "inactive";
  employeeCode: string | null;
  roleSummary: string;
  plantSummary: string | null;
}

export interface AuthorizedPlantOption {
  plantId: string;
  companyId: string;
  plantCode: string;
  name: string;
  branchId: string | null;
  branchCode: string | null;
  branchName: string | null;
  status: "active" | "inactive";
}

export interface AuthStepResponse {
  step: AuthNextStep;
  realm: AuthenticationRealm;
  challengeToken?: string | undefined;
  challengeExpiresAt?: string | undefined;
  redirectTo: string;
  redirectHostUrl?: string | undefined;
  handoffToken?: string | undefined;
  organizations?: EligibleTenantOption[] | undefined;
  companies?: EligibleCompanyOption[] | undefined;
  mfaSetup?: MfaSetupChallengePayload | undefined;
  message?: string | undefined;
}

export interface PlatformMeResponse {
  realm: "PLATFORM";
  userId: string;
  displayName: string;
  normalizedEmail: string;
  status: UserLifecycleStatus;
  platformRole: PlatformRole;
  permissions: PlatformPermissionCode[];
  mfaEnabled: boolean;
  mfaMandatory: true;
  recoveryCodesRemaining: number;
  passwordChangedAt: string | null;
  mustChangePassword: boolean;
  lastLoginAt: string | null;
  session: {
    sessionId: string;
    authenticationLevel: AuthenticationLevel;
    deviceLabel: string;
    browserFamily: string;
    operatingSystem: string;
    networkReference: string;
    authenticatedAt: string;
    lastActivityAt: string;
    lastReauthenticatedAt: string | null;
    idleExpiresAt: string;
    absoluteExpiresAt: string;
  };
}

export interface TenantMeResponse {
  realm: "TENANT";
  userId: string;
  displayName: string;
  preferredDisplayName?: string | null | undefined;
  avatarUrl?: string | null | undefined;
  normalizedEmail: string;
  status: UserLifecycleStatus;
  employeeCode: string | null;
  tenant: {
    tenantId: string;
    tenantCode: string;
    slug: string;
    displayName: string;
    status: TenantStatus;
    defaultTimezone: string;
    accessMode: SubscriptionAccessMode;
  };
  branding: TenantBrandingConfig;
  activeCompany: EligibleCompanyOption | null;
  availableCompanies: EligibleCompanyOption[];
  activePlant?: AuthorizedPlantOption | null | undefined;
  availablePlants?: AuthorizedPlantOption[] | undefined;
  consolidatedPlantViewAllowed?: boolean | undefined;
  roleCodes: string[];
  permissions: string[];
  enabledModules: ModuleCode[];
  mfaEnabled: boolean;
  mfaRequiredByPolicy: boolean;
  mfaCanDisable: boolean;
  recoveryCodesRemaining: number;
  passwordChangedAt: string | null;
  mustChangePassword: boolean;
  lastLoginAt: string | null;
  session: {
    sessionId: string;
    authenticationLevel: AuthenticationLevel;
    deviceLabel: string;
    browserFamily: string;
    operatingSystem: string;
    networkReference: string;
    authenticatedAt: string;
    lastActivityAt: string;
    lastReauthenticatedAt: string | null;
    idleExpiresAt: string;
    absoluteExpiresAt: string;
  };
}

export interface SessionDeviceSummary {
  sessionId: string;
  deviceLabel: string;
  browserFamily: string;
  operatingSystem: string;
  networkReference: string;
  authenticationLevel: AuthenticationLevel;
  activeCompanyId: string | null;
  activeCompanyName: string | null;
  authenticatedAt: string;
  lastActivityAt: string;
  idleExpiresAt: string;
  absoluteExpiresAt: string;
  status: "active" | "revoked" | "expired";
  isCurrent: boolean;
}

export interface LoginAttemptHistoryItem {
  id: string;
  attemptedAt: string;
  authenticationRealm: AuthenticationRealm;
  applicationLabel: string;
  browserFamily: string;
  operatingSystem: string;
  deviceLabel: string;
  outcome: "success" | "failure" | "restricted";
  failureCategory: string | null;
  networkReference: string;
  eventType: string;
}

export interface SecurityEventItem {
  id: string;
  createdAt: string;
  authenticationRealm: AuthenticationRealm;
  eventType: string;
  severity: AuthSecuritySeverity;
  requestId: string;
  safeMetadata: Record<string, unknown>;
}

export interface PaginatedResult<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface MfaSetupChallengePayload {
  issuer: string;
  accountLabel: string;
  manualKey: string;
  qrCodeDataUri: string;
  keyVersion: string;
  challengeToken?: string | undefined;
}

export interface MfaConfirmResult {
  enabled: boolean;
  recoveryCodes: string[];
  recoveryCodesRemaining: number;
  rotatedSession?: boolean | undefined;
  stepResult?: AuthStepResponse | undefined;
}

export interface InvitationVerificationResponse {
  valid: boolean;
  realm: AuthenticationRealm;
  maskedEmail: string;
  displayName: string;
  organizationName: string | null;
  companyName: string | null;
  roleSummary: string;
  requiresPasswordCreation: boolean;
  requiresMfaEnrollment: boolean;
  expiresAt: string;
}

export type AuthEmailTemplateKey =
  | "PLATFORM_INVITATION"
  | "TENANT_INVITATION"
  | "ACCOUNT_ACTIVATED"
  | "PASSWORD_RESET"
  | "PASSWORD_CHANGED"
  | "NEW_DEVICE_SIGNIN"
  | "MFA_ENABLED"
  | "MFA_REPLACED"
  | "RECOVERY_CODE_CONSUMED"
  | "SECURITY_NOTIFICATION";

export interface LocalMailboxMessage {
  id: string;
  templateKey: AuthEmailTemplateKey;
  realm: AuthenticationRealm;
  tenantId: string | null;
  to: string;
  subject: string;
  html: string;
  text: string;
  createdAt: string;
  providerMessageId: string;
}
