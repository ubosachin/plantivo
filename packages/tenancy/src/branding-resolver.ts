import type { ServerConfig } from "@plantivo/config/server";
import {
  DEFAULT_PLANTIVO_BRANDING,
  type PublicBrandingResponse,
  type TenantBrandingConfig,
} from "@plantivo/contracts";
import { withTenantTransaction } from "@plantivo/database";
import {
  hexColorSchema,
  safeBrandingAssetKeySchema,
  safeDisplayTextSchema,
} from "@plantivo/validation";
import type { Pool } from "pg";

import { resolveTenantFromHost } from "./domain-resolver.js";

function sanitizeColor(value: string | null | undefined, fallback: string): string {
  if (!value) return fallback;
  const parsed = hexColorSchema.safeParse(value);
  return parsed.success ? parsed.data : fallback;
}

function sanitizeAssetKey(
  value: string | null | undefined,
  expectedTenantId: string,
): string | null {
  if (!value) return null;
  const parsed = safeBrandingAssetKeySchema.safeParse(value);
  if (!parsed.success) return null;
  if (!parsed.data.startsWith(`tenants/${expectedTenantId}/branding/`)) {
    return null;
  }
  return parsed.data;
}

function sanitizeDisplayName(value: string | null | undefined, fallback: string): string {
  if (!value) return fallback;
  const parsed = safeDisplayTextSchema.safeParse(value);
  return parsed.success ? parsed.data : fallback;
}

export function isDevelopmentEmailAddress(email: string): boolean {
  return /(@|\.)?(plantivo-dev\.test|example\.com|\.test|\.local|\.invalid)$/i.test(email.trim());
}

export function sanitizeTenantBranding(
  raw: {
    displayName?: string | null;
    logoObjectKey?: string | null;
    faviconObjectKey?: string | null;
    loginImageObjectKey?: string | null;
    primaryColor?: string | null;
    secondaryColor?: string | null;
    accentColor?: string | null;
    supportEmail?: string | null;
    supportPhone?: string | null;
  },
  tenantId: string,
  options?: { suppressDevEmail?: boolean },
): TenantBrandingConfig {
  const rawSupportEmail =
    raw.supportEmail && !/[<>]/.test(raw.supportEmail) ? raw.supportEmail.trim() : null;
  const supportEmail =
    rawSupportEmail && !(options?.suppressDevEmail && isDevelopmentEmailAddress(rawSupportEmail))
      ? rawSupportEmail
      : null;

  return {
    displayName: sanitizeDisplayName(raw.displayName, DEFAULT_PLANTIVO_BRANDING.displayName),
    tagline: DEFAULT_PLANTIVO_BRANDING.tagline,
    logoObjectKey: sanitizeAssetKey(raw.logoObjectKey, tenantId),
    faviconObjectKey: sanitizeAssetKey(raw.faviconObjectKey, tenantId),
    loginImageObjectKey: sanitizeAssetKey(raw.loginImageObjectKey, tenantId),
    primaryColor: sanitizeColor(raw.primaryColor, DEFAULT_PLANTIVO_BRANDING.primaryColor),
    secondaryColor: sanitizeColor(raw.secondaryColor, DEFAULT_PLANTIVO_BRANDING.secondaryColor),
    accentColor: sanitizeColor(raw.accentColor, DEFAULT_PLANTIVO_BRANDING.accentColor),
    supportEmail,
    supportPhone: raw.supportPhone && !/[<>]/.test(raw.supportPhone) ? raw.supportPhone : null,
  };
}

export async function resolvePublicBranding(
  pool: Pool,
  rawHost: string | null | undefined,
  config: Pick<
    ServerConfig,
    | "PLATFORM_BASE_DOMAIN"
    | "PLATFORM_ADMIN_HOST"
    | "TENANT_SUBDOMAINS_ENABLED"
    | "CUSTOM_DOMAINS_ENABLED"
  > & { NODE_ENV?: string | undefined; APP_ENV?: string | undefined },
): Promise<PublicBrandingResponse> {
  const hostResolution = await resolveTenantFromHost(pool, rawHost, config);
  const tenant = hostResolution.tenant;

  if (!tenant || (tenant.status !== "ACTIVE" && tenant.status !== "TRIAL")) {
    return {
      resolved: false,
      hostKind: hostResolution.hostKind,
      tenantSlug: null,
      tenantStatus: tenant?.status ?? null,
      branding: DEFAULT_PLANTIVO_BRANDING,
    };
  }

  const branding = await withTenantTransaction(
    pool,
    { tenantId: tenant.tenantId, scopeLevel: "TENANT" },
    async ({ client }) => {
      const res = await client.query<{
        display_name: string;
        logo_object_key: string | null;
        favicon_object_key: string | null;
        login_image_object_key: string | null;
        primary_color: string;
        secondary_color: string;
        accent_color: string;
        support_email: string | null;
        support_phone: string | null;
      }>(
        `SELECT
           display_name,
           logo_object_key,
           favicon_object_key,
           login_image_object_key,
           primary_color,
           secondary_color,
           accent_color,
           support_email,
           support_phone
         FROM platform.tenant_branding
         WHERE tenant_id = $1
         LIMIT 1`,
        [tenant.tenantId],
      );

      const row = res.rows[0];
      if (!row) {
        return {
          ...DEFAULT_PLANTIVO_BRANDING,
          displayName: sanitizeDisplayName(
            tenant.displayName,
            DEFAULT_PLANTIVO_BRANDING.displayName,
          ),
        };
      }

      const suppressDevEmail = config.APP_ENV === "production" || config.NODE_ENV === "production";

      return sanitizeTenantBranding(
        {
          displayName: row.display_name,
          logoObjectKey: row.logo_object_key,
          faviconObjectKey: row.favicon_object_key,
          loginImageObjectKey: row.login_image_object_key,
          primaryColor: row.primary_color,
          secondaryColor: row.secondary_color,
          accentColor: row.accent_color,
          supportEmail: row.support_email,
          supportPhone: row.support_phone,
        },
        tenant.tenantId,
        { suppressDevEmail },
      );
    },
  );

  return {
    resolved: true,
    hostKind: hostResolution.hostKind,
    tenantSlug: tenant.slug,
    tenantStatus: tenant.status,
    branding,
  };
}
