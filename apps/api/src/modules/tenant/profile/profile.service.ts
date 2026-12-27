import type { ServerConfig } from "@plantivo/config/server";
import type { WorkspaceProfileResponse } from "@plantivo/contracts";
import { recordAuditEvent } from "@plantivo/database";
import {
  StorageSecurityError,
  createStorageAdapter,
  validateImageMagicBytes,
} from "@plantivo/tenancy";
import type { Pool } from "pg";

import { AppError } from "../../../common/errors.js";
import { getOrInitPreferencesInTx } from "../preferences/preferences.service.js";
import { runWorkspaceTx, type TenantWorkspaceRequestContext } from "../shared/workspace-guard.js";

const MAX_AVATAR_BYTES = 2 * 1024 * 1024; // 2 MB

export async function getWorkspaceProfile(
  pool: Pool,
  ctx: TenantWorkspaceRequestContext,
): Promise<WorkspaceProfileResponse> {
  return runWorkspaceTx(
    pool,
    ctx,
    async ({ client }) => {
      const [pref, tenantRes] = await Promise.all([
        getOrInitPreferencesInTx(client, {
          tenantId: ctx.tenantId,
          userId: ctx.userId,
          defaultTimezone: ctx.session.tenantTimezone,
        }),
        client.query<{
          id: string;
          tenant_code: string;
          display_name: string;
          industry: string;
          default_timezone: string;
          default_currency: string;
        }>(
          `SELECT id, tenant_code, display_name, industry, default_timezone, default_currency
           FROM platform.tenants WHERE id = $1 LIMIT 1`,
          [ctx.tenantId],
        ),
      ]);

      const t = tenantRes.rows[0]!;
      const companyRow = ctx.companyId
        ? ((
            await client.query<{
              id: string;
              company_code: string;
              legal_name: string;
              display_name: string;
            }>(
              `SELECT id, company_code, legal_name, display_name
               FROM core.companies WHERE tenant_id = $1 AND id = $2 LIMIT 1`,
              [ctx.tenantId, ctx.companyId],
            )
          ).rows[0] ?? null)
        : null;

      return {
        userId: ctx.userId,
        displayName: ctx.session.principal.displayName,
        preferredDisplayName: pref.preferred_display_name,
        effectiveDisplayName: pref.preferred_display_name ?? ctx.session.principal.displayName,
        normalizedEmail: ctx.session.principal.normalizedEmail,
        employeeCode: ctx.session.principal.employeeCode ?? null,
        membershipType: ctx.session.principal.membership.membershipType,
        status: "active",
        avatarUrl: pref.avatar_object_key
          ? `/api/v1/tenant/profile/photo/image?v=${encodeURIComponent(new Date(pref.updated_at).toISOString())}`
          : null,
        avatarContentType: pref.avatar_content_type,
        avatarSizeBytes: pref.avatar_size_bytes,
        organization: {
          tenantId: t.id,
          tenantCode: t.tenant_code,
          displayName: t.display_name,
          industry: t.industry,
          defaultTimezone: t.default_timezone,
          defaultCurrency: t.default_currency,
        },
        activeCompany: companyRow
          ? {
              companyId: companyRow.id,
              companyCode: companyRow.company_code,
              legalName: companyRow.legal_name,
              displayName: companyRow.display_name,
            }
          : null,
        authorizedCompaniesCount: ctx.session.principal.membership.companyMemberships.filter(
          (cm) => cm.status === "active",
        ).length,
        activePlant: ctx.session.activePlant,
        roleCodes: Array.from(
          new Set(ctx.session.principal.membership.roleAssignments.map((r) => r.roleCode)),
        ),
        mfaEnabled: Boolean(ctx.session.principal.mfaEnabled),
        lastLoginAt: ctx.session.lastLoginAt,
      };
    },
    { scopeLevel: "TENANT", ignorePlantFilter: true },
  );
}

export async function updateWorkspaceProfile(
  pool: Pool,
  ctx: TenantWorkspaceRequestContext,
  input: { preferredDisplayName: string | null },
  requestId: string,
): Promise<WorkspaceProfileResponse> {
  await runWorkspaceTx(
    pool,
    ctx,
    async ({ client }) => {
      await getOrInitPreferencesInTx(client, {
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        defaultTimezone: ctx.session.tenantTimezone,
      });

      await client.query(
        `UPDATE workspace.user_preferences
         SET preferred_display_name = $1, updated_at = now(), version = version + 1
         WHERE tenant_id = $2 AND user_id = $3`,
        [input.preferredDisplayName, ctx.tenantId, ctx.userId],
      );

      await recordAuditEvent(client, {
        scope: "TENANT",
        tenantId: ctx.tenantId,
        companyId: ctx.companyId,
        actorUserId: ctx.userId,
        actorType: "TENANT_USER",
        eventType: "WORKSPACE_PROFILE_UPDATED",
        entityType: "user_profile",
        entityId: ctx.userId,
        requestId,
        outcome: "success",
        safeMetadata: { updatedPreferredName: input.preferredDisplayName !== null },
      });
    },
    { scopeLevel: "TENANT", ignorePlantFilter: true },
  );

  return getWorkspaceProfile(pool, ctx);
}

export async function uploadWorkspaceProfilePhoto(
  pool: Pool,
  config: ServerConfig,
  ctx: TenantWorkspaceRequestContext,
  input: {
    fileName: string;
    contentType: "image/png" | "image/jpeg" | "image/webp";
    base64Data: string;
  },
  requestId: string,
): Promise<WorkspaceProfileResponse> {
  const cleanB64 = input.base64Data.replace(/^data:image\/[a-z]+;base64,/i, "").trim();
  const buffer = Buffer.from(cleanB64, "base64");
  const effectiveMax = Math.min(config.STORAGE_MAX_FILE_SIZE_BYTES, MAX_AVATAR_BYTES);

  if (buffer.byteLength === 0) {
    throw new AppError({
      statusCode: 400,
      code: "INVALID_FILE_TYPE",
      message: "Uploaded photograph file cannot be empty.",
    });
  }
  if (buffer.byteLength > effectiveMax) {
    throw new AppError({
      statusCode: 413,
      code: "FILE_TOO_LARGE",
      message: `Profile photograph exceeds maximum allowed size (${effectiveMax} bytes).`,
    });
  }
  if (!validateImageMagicBytes(buffer, input.contentType)) {
    throw new AppError({
      statusCode: 400,
      code: "INVALID_FILE_TYPE",
      message: "Uploaded file signature does not match an approved PNG, JPEG, or WebP image.",
    });
  }

  const adapter = createStorageAdapter(config);
  let storedKey = "";
  try {
    const stored = await adapter.putObject({
      tenantId: ctx.tenantId,
      companyId: null,
      userId: ctx.userId,
      category: "avatars",
      fileName: input.fileName,
      contentType: input.contentType,
      body: buffer,
    });
    storedKey = stored.objectKey;
  } catch (err) {
    if (err instanceof StorageSecurityError) {
      throw new AppError({
        statusCode: err.code === "FILE_TOO_LARGE" ? 413 : 400,
        code: err.code,
        message: err.message,
      });
    }
    throw err;
  }

  let previousKey: string | null = null;
  await runWorkspaceTx(
    pool,
    ctx,
    async ({ client }) => {
      const pref = await getOrInitPreferencesInTx(client, {
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        defaultTimezone: ctx.session.tenantTimezone,
      });
      previousKey = pref.avatar_object_key;

      await client.query(
        `UPDATE workspace.user_preferences
         SET avatar_object_key = $1,
             avatar_content_type = $2,
             avatar_size_bytes = $3,
             updated_at = now(),
             version = version + 1
         WHERE tenant_id = $4 AND user_id = $5`,
        [storedKey, input.contentType, buffer.byteLength, ctx.tenantId, ctx.userId],
      );

      await recordAuditEvent(client, {
        scope: "TENANT",
        tenantId: ctx.tenantId,
        companyId: ctx.companyId,
        actorUserId: ctx.userId,
        actorType: "TENANT_USER",
        eventType: "WORKSPACE_PROFILE_PHOTO_UPDATED",
        entityType: "user_profile",
        entityId: ctx.userId,
        requestId,
        outcome: "success",
        safeMetadata: { contentType: input.contentType, sizeBytes: buffer.byteLength },
      });
    },
    { scopeLevel: "TENANT", ignorePlantFilter: true },
  );

  if (previousKey && previousKey !== storedKey) {
    await adapter
      .deleteObject({
        objectKey: previousKey,
        tenantId: ctx.tenantId,
        companyId: null,
        userId: ctx.userId,
      })
      .catch(() => undefined);
  }

  return getWorkspaceProfile(pool, ctx);
}

export async function deleteWorkspaceProfilePhoto(
  pool: Pool,
  config: ServerConfig,
  ctx: TenantWorkspaceRequestContext,
  requestId: string,
): Promise<WorkspaceProfileResponse> {
  let oldKey: string | null = null;
  await runWorkspaceTx(
    pool,
    ctx,
    async ({ client }) => {
      const pref = await getOrInitPreferencesInTx(client, {
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        defaultTimezone: ctx.session.tenantTimezone,
      });
      oldKey = pref.avatar_object_key;

      await client.query(
        `UPDATE workspace.user_preferences
         SET avatar_object_key = NULL,
             avatar_content_type = NULL,
             avatar_size_bytes = NULL,
             updated_at = now(),
             version = version + 1
         WHERE tenant_id = $1 AND user_id = $2`,
        [ctx.tenantId, ctx.userId],
      );

      await recordAuditEvent(client, {
        scope: "TENANT",
        tenantId: ctx.tenantId,
        companyId: ctx.companyId,
        actorUserId: ctx.userId,
        actorType: "TENANT_USER",
        eventType: "WORKSPACE_PROFILE_PHOTO_REMOVED",
        entityType: "user_profile",
        entityId: ctx.userId,
        requestId,
        outcome: "success",
      });
    },
    { scopeLevel: "TENANT", ignorePlantFilter: true },
  );

  if (oldKey) {
    const adapter = createStorageAdapter(config);
    await adapter
      .deleteObject({
        objectKey: oldKey,
        tenantId: ctx.tenantId,
        companyId: null,
        userId: ctx.userId,
      })
      .catch(() => undefined);
  }

  return getWorkspaceProfile(pool, ctx);
}

export async function readOwnWorkspaceProfilePhoto(
  pool: Pool,
  config: ServerConfig,
  ctx: TenantWorkspaceRequestContext,
): Promise<{ body: Buffer; contentType: string }> {
  const meta = await runWorkspaceTx(
    pool,
    ctx,
    async ({ client }) => {
      const pref = await getOrInitPreferencesInTx(client, {
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        defaultTimezone: ctx.session.tenantTimezone,
      });
      return {
        key: pref.avatar_object_key,
        contentType: pref.avatar_content_type ?? "image/png",
      };
    },
    { scopeLevel: "TENANT", ignorePlantFilter: true },
  );

  if (!meta.key) {
    throw new AppError({
      statusCode: 404,
      code: "NOT_FOUND",
      message: "No profile photograph uploaded.",
    });
  }

  const adapter = createStorageAdapter(config);
  try {
    const body = await adapter.readObjectDirect({
      objectKey: meta.key,
      expectedTenantId: ctx.tenantId,
      expectedCompanyId: null,
      expectedUserId: ctx.userId,
    });
    return { body, contentType: meta.contentType };
  } catch (err) {
    if (err instanceof StorageSecurityError) {
      throw new AppError({
        statusCode: 403,
        code: "STORAGE_ACCESS_DENIED",
        message: err.message,
      });
    }
    throw err;
  }
}
