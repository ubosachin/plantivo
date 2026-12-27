export type TenantStatus = "PROVISIONING" | "TRIAL" | "ACTIVE" | "SUSPENDED" | "ARCHIVED";

export type DomainType = "SUBDOMAIN" | "CUSTOM_DOMAIN";

export type DomainVerificationStatus = "PENDING" | "VERIFIED" | "FAILED" | "REVOKED";

export type HostKind =
  "PLATFORM_ROOT" | "PLATFORM_ADMIN" | "PLATFORM_API" | "CUSTOMER_APP" | "TENANT";

export const RESERVED_SUBDOMAINS = [
  "admin",
  "api",
  "app",
  "www",
  "mail",
  "support",
  "billing",
  "status",
  "docs",
  "assets",
  "cdn",
  "auth",
] as const;

export type ReservedSubdomain = (typeof RESERVED_SUBDOMAINS)[number];

export interface TenantContext {
  tenantId: string;
  tenantCode: string;
  slug: string;
  displayName: string;
  status: TenantStatus;
  defaultTimezone: string;
  defaultCurrency: string;
  defaultLanguage: string;
}

export interface CompanyContext {
  companyId: string;
  tenantId: string;
  companyCode: string;
  legalName: string;
  displayName: string;
  status: "active" | "inactive";
}

export interface ResolvedHostContext {
  normalizedHost: string;
  hostKind: HostKind;
  tenant: TenantContext | null;
  domainId: string | null;
  domainType: DomainType | null;
  verificationStatus: DomainVerificationStatus | null;
  reason:
    | "RESOLVED_TENANT_SUBDOMAIN"
    | "RESOLVED_CUSTOM_DOMAIN"
    | "PLATFORM_HOST"
    | "UNKNOWN_HOST"
    | "UNVERIFIED_DOMAIN"
    | "RESERVED_SUBDOMAIN"
    | "INACTIVE_TENANT"
    | "INVALID_HOSTNAME";
}

export interface TenantBrandingConfig {
  displayName: string;
  tagline: string;
  logoObjectKey: string | null;
  faviconObjectKey: string | null;
  loginImageObjectKey: string | null;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  supportEmail: string | null;
  supportPhone: string | null;
}

export interface PublicBrandingResponse {
  resolved: boolean;
  hostKind: HostKind;
  tenantSlug: string | null;
  tenantStatus: TenantStatus | null;
  branding: TenantBrandingConfig;
}

export const DEFAULT_PLANTIVO_BRANDING: TenantBrandingConfig = {
  displayName: "Plantivo",
  tagline: "One Platform. Every Operation.",
  logoObjectKey: null,
  faviconObjectKey: null,
  loginImageObjectKey: null,
  primaryColor: "#123B36",
  secondaryColor: "#0C302C",
  accentColor: "#14B88A",
  supportEmail: null,
  supportPhone: null,
};
