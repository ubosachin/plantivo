import type { ServerConfig } from "@plantivo/config/server";
import {
  DEFAULT_PLANTIVO_BRANDING,
  type BrandingOverviewItem,
  type DomainRegistryItem,
  type DomainVerificationStatus,
} from "@plantivo/contracts";
import { recordAuditEvent, withUserTransaction } from "@plantivo/database";
import {
  type registerDomainSchema,
  validatePlatformSubdomainSlug,
  type z,
} from "@plantivo/validation";
import type { Pool } from "pg";

import { AppError } from "../../../common/errors.js";

export type RegisterDomainInput = z.infer<typeof registerDomainSchema>;

export async function listPlatformDomains(params: {
  platformPool: Pool;
  actorUserId: string;
  tenantId?: string | undefined;
  verificationStatus?: DomainVerificationStatus | undefined;
  domainType?: "SUBDOMAIN" | "CUSTOM_DOMAIN" | undefined;
  search?: string | undefined;
}): Promise<DomainRegistryItem[]> {
  return withUserTransaction(params.platformPool, params.actorUserId, async ({ client }) => {
    const res = await client.query<{
      id: string;
      tenant_id: string;
      tenant_name: string;
      tenant_code: string;
      hostname: string;
      domain_type: "SUBDOMAIN" | "CUSTOM_DOMAIN";
      verification_status: DomainVerificationStatus;
      verified_at: Date | null;
      is_primary: boolean;
      created_at: Date;
      updated_at: Date;
    }>(
      `SELECT td.*, t.display_name AS tenant_name, t.tenant_code
       FROM platform.tenant_domains td
       INNER JOIN platform.tenants t ON t.id = td.tenant_id
       WHERE ($1::uuid IS NULL OR td.tenant_id = $1::uuid)
       ORDER BY td.is_primary DESC, td.created_at DESC`,
      [params.tenantId ?? null],
    );

    let items: DomainRegistryItem[] = res.rows.map((r) => ({
      domainId: r.id,
      tenantId: r.tenant_id,
      tenantName: r.tenant_name,
      tenantCode: r.tenant_code,
      hostname: r.hostname,
      domainType: r.domain_type,
      verificationStatus: r.verification_status,
      verifiedAt: r.verified_at ? new Date(r.verified_at).toISOString() : null,
      isPrimary: r.is_primary,
      createdAt: new Date(r.created_at).toISOString(),
      updatedAt: new Date(r.updated_at).toISOString(),
    }));

    if (params.verificationStatus) {
      items = items.filter((d) => d.verificationStatus === params.verificationStatus);
    }
    if (params.domainType) {
      items = items.filter((d) => d.domainType === params.domainType);
    }
    if (params.search) {
      const q = params.search.trim().toLowerCase();
      items = items.filter(
        (d) =>
          d.hostname.toLowerCase().includes(q) ||
          d.tenantName.toLowerCase().includes(q) ||
          d.tenantCode.toLowerCase().includes(q),
      );
    }
    return items;
  });
}

export async function getDomainDetail(params: {
  platformPool: Pool;
  actorUserId: string;
  domainId: string;
}): Promise<DomainRegistryItem> {
  const all = await listPlatformDomains({
    platformPool: params.platformPool,
    actorUserId: params.actorUserId,
  });
  const dom = all.find((d) => d.domainId === params.domainId);
  if (!dom) {
    throw new AppError({
      statusCode: 404,
      code: "NOT_FOUND",
      message: "Registered domain was not found.",
    });
  }
  return dom;
}

export async function registerTenantDomain(params: {
  platformPool: Pool;
  config: ServerConfig;
  actorUserId: string;
  tenantId: string;
  input: RegisterDomainInput;
  requestId: string;
}): Promise<DomainRegistryItem> {
  let hostname = "";
  let verificationStatus: DomainVerificationStatus = "PENDING";
  let verifiedAt: string | null = null;

  if (params.input.domainType === "SUBDOMAIN") {
    if (!params.input.subdomainSlug) {
      throw new AppError({
        statusCode: 400,
        code: "VALIDATION_ERROR",
        message: "subdomainSlug is required for SUBDOMAIN registration.",
      });
    }
    if (!validatePlatformSubdomainSlug(params.input.subdomainSlug)) {
      throw new AppError({
        statusCode: 400,
        code: "RESERVED_SUBDOMAIN",
        message: "Subdomain slug is reserved by Plantivo.",
      });
    }
    hostname = `${params.input.subdomainSlug}.${params.config.PLATFORM_BASE_DOMAIN}`;
    verificationStatus = "VERIFIED";
    verifiedAt = new Date().toISOString();
  } else {
    if (!params.input.hostname) {
      throw new AppError({
        statusCode: 400,
        code: "VALIDATION_ERROR",
        message: "hostname is required for CUSTOM_DOMAIN registration.",
      });
    }
    hostname = params.input.hostname;
    // Never falsely verify unverified custom domains
    verificationStatus = "PENDING";
    verifiedAt = null;
  }

  const domainId = await withUserTransaction(
    params.platformPool,
    params.actorUserId,
    async ({ client }) => {
      const tenantCheck = await client.query<{ id: string }>(
        `SELECT id FROM platform.tenants WHERE id = $1 AND status <> 'ARCHIVED' LIMIT 1`,
        [params.tenantId],
      );
      if (tenantCheck.rows.length === 0) {
        throw new AppError({
          statusCode: 404,
          code: "TENANT_NOT_FOUND",
          message: "Organization was not found or is archived.",
        });
      }

      const dupCheck = await client.query<{ id: string }>(
        `SELECT id FROM platform.tenant_domains WHERE lower(hostname) = lower($1) LIMIT 1`,
        [hostname],
      );
      if (dupCheck.rows.length > 0) {
        throw new AppError({
          statusCode: 409,
          code: "DOMAIN_CONFLICT",
          message: `Hostname '${hostname}' is already registered.`,
        });
      }

      if (params.input.isPrimary && verificationStatus !== "VERIFIED") {
        throw new AppError({
          statusCode: 400,
          code: "DOMAIN_UNVERIFIED",
          message: "Only verified domains can be set as primary workspace domain.",
        });
      }

      if (params.input.isPrimary) {
        await client.query(
          `UPDATE platform.tenant_domains SET is_primary = false, updated_at = now()
           WHERE tenant_id = $1 AND is_primary = true`,
          [params.tenantId],
        );
      }

      const insRes = await client.query<{ id: string }>(
        `INSERT INTO platform.tenant_domains (
          tenant_id, hostname, domain_type, verification_status, verified_at, is_primary
        ) VALUES ($1, $2, $3, $4, $5, $6)
        RETURNING id`,
        [
          params.tenantId,
          hostname,
          params.input.domainType,
          verificationStatus,
          verifiedAt,
          params.input.isPrimary && verificationStatus === "VERIFIED",
        ],
      );
      const id = insRes.rows[0]!.id;

      await recordAuditEvent(client, {
        scope: "PLATFORM",
        tenantId: params.tenantId,
        actorUserId: params.actorUserId,
        actorType: "PLATFORM_ADMIN",
        eventType: "DOMAIN_REGISTERED",
        entityType: "tenant_domain",
        entityId: id,
        requestId: params.requestId,
        outcome: "success",
        safeMetadata: {
          hostname,
          domainType: params.input.domainType,
          verificationStatus,
        },
      });
      return id;
    },
  );

  return getDomainDetail({
    platformPool: params.platformPool,
    actorUserId: params.actorUserId,
    domainId,
  });
}

export async function setPrimaryTenantDomain(params: {
  platformPool: Pool;
  actorUserId: string;
  domainId: string;
  requestId: string;
}): Promise<DomainRegistryItem> {
  await withUserTransaction(params.platformPool, params.actorUserId, async ({ client }) => {
    const res = await client.query<{
      id: string;
      tenant_id: string;
      hostname: string;
      verification_status: DomainVerificationStatus;
    }>(`SELECT * FROM platform.tenant_domains WHERE id = $1 FOR UPDATE`, [params.domainId]);
    const row = res.rows[0];
    if (!row) {
      throw new AppError({ statusCode: 404, code: "NOT_FOUND", message: "Domain not found." });
    }
    if (row.verification_status !== "VERIFIED") {
      throw new AppError({
        statusCode: 400,
        code: "DOMAIN_UNVERIFIED",
        message: "Unverified domains cannot become the primary workspace domain.",
      });
    }

    await client.query(
      `UPDATE platform.tenant_domains SET is_primary = false, updated_at = now()
       WHERE tenant_id = $1 AND is_primary = true`,
      [row.tenant_id],
    );
    await client.query(
      `UPDATE platform.tenant_domains SET is_primary = true, updated_at = now() WHERE id = $1`,
      [row.id],
    );

    await recordAuditEvent(client, {
      scope: "PLATFORM",
      tenantId: row.tenant_id,
      actorUserId: params.actorUserId,
      actorType: "PLATFORM_ADMIN",
      eventType: "DOMAIN_UPDATED",
      entityType: "tenant_domain",
      entityId: row.id,
      requestId: params.requestId,
      outcome: "success",
      safeMetadata: { hostname: row.hostname, isPrimary: true },
    });
  });

  return getDomainDetail({
    platformPool: params.platformPool,
    actorUserId: params.actorUserId,
    domainId: params.domainId,
  });
}

export async function removePendingTenantDomain(params: {
  platformPool: Pool;
  actorUserId: string;
  domainId: string;
  requestId: string;
}) {
  return withUserTransaction(params.platformPool, params.actorUserId, async ({ client }) => {
    const res = await client.query<{
      id: string;
      tenant_id: string;
      hostname: string;
      verification_status: DomainVerificationStatus;
      is_primary: boolean;
    }>(`SELECT * FROM platform.tenant_domains WHERE id = $1 FOR UPDATE`, [params.domainId]);
    const row = res.rows[0];
    if (!row) {
      throw new AppError({ statusCode: 404, code: "NOT_FOUND", message: "Domain not found." });
    }
    if (row.is_primary || row.verification_status === "VERIFIED") {
      throw new AppError({
        statusCode: 400,
        code: "VALIDATION_ERROR",
        message: "Verified or primary domains cannot be removed directly.",
      });
    }

    await client.query(`DELETE FROM platform.tenant_domains WHERE id = $1`, [row.id]);
    await recordAuditEvent(client, {
      scope: "PLATFORM",
      tenantId: row.tenant_id,
      actorUserId: params.actorUserId,
      actorType: "PLATFORM_ADMIN",
      eventType: "DOMAIN_REMOVED",
      entityType: "tenant_domain",
      entityId: row.id,
      requestId: params.requestId,
      outcome: "success",
      safeMetadata: { hostname: row.hostname },
    });
    return { domainId: row.id, removed: true };
  });
}

export async function listBrandingOverview(params: {
  platformPool: Pool;
  actorUserId: string;
  tenantId?: string | undefined;
}): Promise<BrandingOverviewItem[]> {
  return withUserTransaction(params.platformPool, params.actorUserId, async ({ client }) => {
    const res = await client.query<{
      tenant_id: string;
      tenant_name: string;
      tenant_code: string;
      slug: string;
      display_name: string | null;
      logo_object_key: string | null;
      favicon_object_key: string | null;
      login_image_object_key: string | null;
      primary_color: string | null;
      secondary_color: string | null;
      accent_color: string | null;
      support_email: string | null;
      support_phone: string | null;
      updated_at: Date;
    }>(
      `SELECT
         t.id AS tenant_id, t.display_name AS tenant_name, t.tenant_code, t.slug,
         tb.display_name, tb.logo_object_key, tb.favicon_object_key, tb.login_image_object_key,
         tb.primary_color, tb.secondary_color, tb.accent_color, tb.support_email, tb.support_phone,
         COALESCE(tb.updated_at, t.updated_at) AS updated_at
       FROM platform.tenants t
       LEFT JOIN platform.tenant_branding tb ON tb.tenant_id = t.id
       WHERE ($1::uuid IS NULL OR t.id = $1::uuid)
       ORDER BY t.display_name ASC`,
      [params.tenantId ?? null],
    );

    return res.rows.map((r) => {
      const checks = [
        Boolean(r.display_name),
        Boolean(r.primary_color),
        Boolean(r.accent_color),
        Boolean(r.support_email),
        Boolean(r.logo_object_key),
      ];
      const completenessPercent = Math.round((checks.filter(Boolean).length / checks.length) * 100);
      return {
        tenantId: r.tenant_id,
        tenantName: r.tenant_name,
        tenantCode: r.tenant_code,
        slug: r.slug,
        completenessPercent,
        branding: {
          displayName: r.display_name ?? r.tenant_name,
          tagline: DEFAULT_PLANTIVO_BRANDING.tagline,
          logoObjectKey: r.logo_object_key,
          faviconObjectKey: r.favicon_object_key,
          loginImageObjectKey: r.login_image_object_key,
          primaryColor: r.primary_color ?? DEFAULT_PLANTIVO_BRANDING.primaryColor,
          secondaryColor: r.secondary_color ?? DEFAULT_PLANTIVO_BRANDING.secondaryColor,
          accentColor: r.accent_color ?? DEFAULT_PLANTIVO_BRANDING.accentColor,
          supportEmail: r.support_email,
          supportPhone: r.support_phone,
        },
        updatedAt: new Date(r.updated_at).toISOString(),
      };
    });
  });
}
