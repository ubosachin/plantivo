import net from "node:net";

import type { ServerConfig } from "@plantivo/config/server";
import {
  RESERVED_SUBDOMAINS,
  type DomainType,
  type DomainVerificationStatus,
  type HostKind,
  type ResolvedHostContext,
  type TenantStatus,
} from "@plantivo/contracts";
import { normalizedHostnameSchema, tenantSlugSchema } from "@plantivo/validation";
import type { Pool } from "pg";

export function normalizeHostname(rawHost: string | null | undefined): string | null {
  if (!rawHost) {
    return null;
  }
  const firstHost = rawHost.split(",")[0]?.trim() ?? "";
  const parsed = normalizedHostnameSchema.safeParse(firstHost);
  return parsed.success ? parsed.data : null;
}

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  let num = 0;
  for (const part of parts) {
    const byte = Number(part);
    if (!Number.isInteger(byte) || byte < 0 || byte > 255) return null;
    num = (num << 8) + byte;
  }
  return num >>> 0;
}

function normalizeRemoteIp(remoteAddress: string | undefined): string {
  if (!remoteAddress) return "";
  if (remoteAddress.startsWith("::ffff:")) {
    return remoteAddress.slice(7);
  }
  return remoteAddress;
}

export function isTrustedProxyIp(
  remoteAddress: string | undefined,
  trustedCidrs: readonly string[],
): boolean {
  const ip = normalizeRemoteIp(remoteAddress);
  if (!ip || net.isIP(ip) === 0) {
    return false;
  }

  for (const cidr of trustedCidrs) {
    const [networkRaw, prefixRaw] = cidr.split("/");
    const network = networkRaw?.trim() ?? "";
    if (!network) continue;

    if (cidr === ip) return true;
    if (ip === "::1" && (network === "::1" || network === "127.0.0.1")) return true;

    if (net.isIPv4(ip) && net.isIPv4(network)) {
      const prefix = prefixRaw ? Number(prefixRaw) : 32;
      if (!Number.isInteger(prefix) || prefix < 0 || prefix > 32) continue;
      const ipInt = ipv4ToInt(ip);
      const netInt = ipv4ToInt(network);
      if (ipInt === null || netInt === null) continue;
      const mask = prefix === 0 ? 0 : (~0 << (32 - prefix)) >>> 0;
      if ((ipInt & mask) === (netInt & mask)) {
        return true;
      }
    }
  }
  return false;
}

export function extractEffectiveHost(params: {
  hostHeader?: string | undefined;
  forwardedHostHeader?: string | undefined;
  remoteAddress?: string | undefined;
  trustedProxyCidrs: readonly string[];
}): string | null {
  const canTrustProxy = isTrustedProxyIp(params.remoteAddress, params.trustedProxyCidrs);
  if (canTrustProxy && params.forwardedHostHeader) {
    const forwarded = normalizeHostname(params.forwardedHostHeader);
    if (forwarded) return forwarded;
  }
  return normalizeHostname(params.hostHeader);
}

export function isReservedSubdomain(label: string): boolean {
  return (RESERVED_SUBDOMAINS as readonly string[]).includes(label.toLowerCase());
}

export function validateTenantDomainCandidate(params: {
  hostname: string;
  domainType: DomainType;
  platformBaseDomain: string;
}): { valid: boolean; normalizedHostname?: string; reason?: string } {
  const normalized = normalizeHostname(params.hostname);
  if (!normalized) {
    return { valid: false, reason: "Invalid hostname format." };
  }

  const base = params.platformBaseDomain.toLowerCase();
  if (params.domainType === "SUBDOMAIN") {
    const suffix = `.${base}`;
    if (!normalized.endsWith(suffix)) {
      return {
        valid: false,
        reason: `Subdomain must end with '${suffix}'.`,
      };
    }
    const label = normalized.slice(0, -suffix.length);
    if (isReservedSubdomain(label)) {
      return {
        valid: false,
        reason: `Subdomain '${label}' is reserved by the Plantivo platform.`,
      };
    }
    const slugValid = tenantSlugSchema.safeParse(label);
    if (!slugValid.success) {
      return {
        valid: false,
        reason: slugValid.error.issues[0]?.message ?? "Invalid tenant subdomain label.",
      };
    }
    return { valid: true, normalizedHostname: normalized };
  }

  if (normalized === base || normalized.endsWith(`.${base}`)) {
    return {
      valid: false,
      reason: "Custom domains cannot use the platform base domain.",
    };
  }

  return { valid: true, normalizedHostname: normalized };
}

export function classifyHostKind(
  normalizedHost: string,
  config: Pick<ServerConfig, "PLATFORM_BASE_DOMAIN" | "PLATFORM_ADMIN_HOST">,
): { hostKind: HostKind; subdomainLabel: string | null } {
  const base = config.PLATFORM_BASE_DOMAIN.toLowerCase();
  const adminHost = config.PLATFORM_ADMIN_HOST.toLowerCase();

  if (normalizedHost === adminHost || normalizedHost === `admin.${base}`) {
    return { hostKind: "PLATFORM_ADMIN", subdomainLabel: "admin" };
  }
  if (normalizedHost === `api.${base}`) {
    return { hostKind: "PLATFORM_API", subdomainLabel: "api" };
  }
  if (normalizedHost === `app.${base}`) {
    return { hostKind: "CUSTOMER_APP", subdomainLabel: "app" };
  }
  if (
    normalizedHost === base ||
    normalizedHost === `www.${base}` ||
    normalizedHost === "127.0.0.1"
  ) {
    return {
      hostKind: "PLATFORM_ROOT",
      subdomainLabel: normalizedHost === `www.${base}` ? "www" : null,
    };
  }

  const suffix = `.${base}`;
  if (normalizedHost.endsWith(suffix)) {
    const label = normalizedHost.slice(0, -suffix.length);
    if (isReservedSubdomain(label)) {
      return { hostKind: "PLATFORM_ROOT", subdomainLabel: label };
    }
    return { hostKind: "TENANT", subdomainLabel: label };
  }

  return { hostKind: "TENANT", subdomainLabel: null };
}

export async function resolveTenantFromHost(
  pool: Pool,
  rawHost: string | null | undefined,
  config: Pick<
    ServerConfig,
    | "PLATFORM_BASE_DOMAIN"
    | "PLATFORM_ADMIN_HOST"
    | "TENANT_SUBDOMAINS_ENABLED"
    | "CUSTOM_DOMAINS_ENABLED"
  >,
): Promise<ResolvedHostContext> {
  const normalizedHost = normalizeHostname(rawHost);
  if (!normalizedHost) {
    return {
      normalizedHost: rawHost ?? "",
      hostKind: "PLATFORM_ROOT",
      tenant: null,
      domainId: null,
      domainType: null,
      verificationStatus: null,
      reason: "INVALID_HOSTNAME",
    };
  }

  const classification = classifyHostKind(normalizedHost, config);
  if (classification.hostKind !== "TENANT") {
    const isReservedOnly =
      classification.subdomainLabel !== null &&
      classification.hostKind === "PLATFORM_ROOT" &&
      classification.subdomainLabel !== "www" &&
      isReservedSubdomain(classification.subdomainLabel);

    return {
      normalizedHost,
      hostKind: classification.hostKind,
      tenant: null,
      domainId: null,
      domainType: null,
      verificationStatus: null,
      reason: isReservedOnly ? "RESERVED_SUBDOMAIN" : "PLATFORM_HOST",
    };
  }

  const isSubdomain = normalizedHost.endsWith(`.${config.PLATFORM_BASE_DOMAIN.toLowerCase()}`);
  if (isSubdomain && !config.TENANT_SUBDOMAINS_ENABLED) {
    return {
      normalizedHost,
      hostKind: "TENANT",
      tenant: null,
      domainId: null,
      domainType: "SUBDOMAIN",
      verificationStatus: null,
      reason: "UNKNOWN_HOST",
    };
  }
  if (!isSubdomain && !config.CUSTOM_DOMAINS_ENABLED) {
    // Still check registration status for diagnostics, but custom domains disabled cannot resolve
    const stateRes = await pool.query<{
      domain_type: DomainType;
      verification_status: DomainVerificationStatus;
    }>(`SELECT domain_type, verification_status FROM platform.get_domain_registration_state($1)`, [
      normalizedHost,
    ]);
    return {
      normalizedHost,
      hostKind: "TENANT",
      tenant: null,
      domainId: null,
      domainType: stateRes.rows[0]?.domain_type ?? "CUSTOM_DOMAIN",
      verificationStatus: stateRes.rows[0]?.verification_status ?? null,
      reason:
        stateRes.rows[0]?.verification_status === "PENDING" ? "UNVERIFIED_DOMAIN" : "UNKNOWN_HOST",
    };
  }

  const res = await pool.query<{
    tenant_id: string;
    tenant_code: string;
    slug: string;
    display_name: string;
    status: TenantStatus;
    default_timezone: string;
    default_currency: string;
    default_language: string;
    domain_id: string;
    domain_type: DomainType;
    verification_status: DomainVerificationStatus;
  }>(
    `SELECT
       tenant_id,
       tenant_code,
       slug,
       display_name,
       status,
       default_timezone,
       default_currency,
       default_language,
       domain_id,
       domain_type,
       verification_status
     FROM platform.resolve_tenant_by_hostname($1)`,
    [normalizedHost],
  );

  const row = res.rows[0];
  if (!row) {
    const stateRes = await pool.query<{
      domain_type: DomainType;
      verification_status: DomainVerificationStatus;
    }>(`SELECT domain_type, verification_status FROM platform.get_domain_registration_state($1)`, [
      normalizedHost,
    ]);
    const state = stateRes.rows[0];
    return {
      normalizedHost,
      hostKind: "TENANT",
      tenant: null,
      domainId: null,
      domainType: state?.domain_type ?? null,
      verificationStatus: state?.verification_status ?? null,
      reason:
        state && state.verification_status !== "VERIFIED" ? "UNVERIFIED_DOMAIN" : "UNKNOWN_HOST",
    };
  }

  const tenant = {
    tenantId: row.tenant_id,
    tenantCode: row.tenant_code,
    slug: row.slug,
    displayName: row.display_name,
    status: row.status,
    defaultTimezone: row.default_timezone,
    defaultCurrency: row.default_currency,
    defaultLanguage: row.default_language,
  };

  if (row.status === "SUSPENDED" || row.status === "PROVISIONING") {
    return {
      normalizedHost,
      hostKind: "TENANT",
      tenant,
      domainId: row.domain_id,
      domainType: row.domain_type,
      verificationStatus: row.verification_status,
      reason: "INACTIVE_TENANT",
    };
  }

  return {
    normalizedHost,
    hostKind: "TENANT",
    tenant,
    domainId: row.domain_id,
    domainType: row.domain_type,
    verificationStatus: row.verification_status,
    reason:
      row.domain_type === "CUSTOM_DOMAIN" ? "RESOLVED_CUSTOM_DOMAIN" : "RESOLVED_TENANT_SUBDOMAIN",
  };
}
