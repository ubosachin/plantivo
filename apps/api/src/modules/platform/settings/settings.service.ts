import type { ServerConfig } from "@plantivo/config/server";
import type {
  PaginatedResult,
  PlanCode,
  PlatformRole,
  PlatformSettingHistoryItem,
  PlatformSettingsState,
} from "@plantivo/contracts";
import { recordAuditEvent, sanitizeAuditMetadata, withUserTransaction } from "@plantivo/database";
import type { updatePlatformSettingsSchema, z } from "@plantivo/validation";
import type { Pool } from "pg";

import { AppError } from "../../../common/errors.js";
import { resolvePlatformAuthPolicy } from "../../auth/platform/platform-auth.policy.js";

export type UpdatePlatformSettingsInput = z.infer<typeof updatePlatformSettingsSchema>;

const DEFAULT_GENERAL_SETTINGS: PlatformSettingsState["general"] = {
  productDisplayName: "Plantivo",
  supportEmail: "support@plantivo.local",
  supportPhone: "+91-000-000-0000",
  defaultTimezone: "Asia/Kolkata",
  defaultLanguage: "en",
  defaultCurrency: "INR",
  dateDisplayFormat: "MEDIUM_TEXT",
};

const DEFAULT_ORGANIZATION_DEFAULTS: PlatformSettingsState["organizationDefaults"] = {
  defaultTrialPlanCode: "STARTER" as PlanCode,
  defaultTrialDays: 14,
  usageWarningThresholdPercent: 80,
  defaultLanguage: "en",
  defaultTimezone: "Asia/Kolkata",
};

const DEFAULT_NOTIFICATION_SETTINGS: PlatformSettingsState["notifications"] = {
  trialReminderDaysBefore: 5,
  subscriptionExpiryReminderDaysBefore: 14,
  usageWarningThresholdPercent: 80,
  notifyOnJobFailures: true,
  notifyOnSecurityEvents: true,
};

export async function getPlatformSettingsState(params: {
  platformPool: Pool;
  config: ServerConfig;
  actorUserId: string;
}): Promise<PlatformSettingsState> {
  return withUserTransaction(params.platformPool, params.actorUserId, async ({ client }) => {
    const [settingsRes, policy] = await Promise.all([
      client.query<{
        setting_key: string;
        setting_value: Record<string, unknown>;
        version: number;
      }>(`SELECT setting_key, setting_value, version FROM platform.platform_settings`),
      resolvePlatformAuthPolicy(client, params.config),
    ]);

    const byKey = new Map<string, { value: Record<string, unknown>; version: number }>();
    for (const row of settingsRes.rows) {
      byKey.set(row.setting_key, { value: row.setting_value ?? {}, version: row.version });
    }

    const gen = byKey.get("general");
    const org = byKey.get("organization_defaults");
    const notif = byKey.get("notifications");

    return {
      general: {
        ...DEFAULT_GENERAL_SETTINGS,
        ...(gen?.value as Partial<PlatformSettingsState["general"]> | undefined),
      },
      organizationDefaults: {
        ...DEFAULT_ORGANIZATION_DEFAULTS,
        ...(org?.value as Partial<PlatformSettingsState["organizationDefaults"]> | undefined),
      },
      notifications: {
        ...DEFAULT_NOTIFICATION_SETTINGS,
        ...(notif?.value as Partial<PlatformSettingsState["notifications"]> | undefined),
      },
      securitySummary: {
        platformMfaRequired: policy.mfaMandatory,
        platformSessionIdleMinutes: policy.sessionIdleMinutes,
        platformSessionAbsoluteHours: policy.sessionAbsoluteHours,
        platformReauthMinutes: policy.reauthMinutes,
        minPasswordLength: policy.minPasswordLength,
        loginFailureThreshold: policy.failedLoginThreshold,
        loginRestrictionMinutes: policy.restrictionMinutes,
      },
      versions: {
        general: gen?.version ?? 1,
        organizationDefaults: org?.version ?? 1,
        notifications: notif?.version ?? 1,
      },
    };
  });
}

export async function updatePlatformSettingsState(params: {
  platformPool: Pool;
  config: ServerConfig;
  actorUserId: string;
  actorRole: PlatformRole;
  input: UpdatePlatformSettingsInput;
  requestId: string;
}): Promise<PlatformSettingsState> {
  if (params.actorRole !== "PLATFORM_OWNER") {
    throw new AppError({
      statusCode: 403,
      code: "UNAUTHORIZED",
      message: "Only Platform Owners may modify global platform settings.",
    });
  }

  if (!params.input.general && !params.input.organizationDefaults && !params.input.notifications) {
    throw new AppError({
      statusCode: 400,
      code: "VALIDATION_ERROR",
      message: "Provide at least one platform settings section to update.",
    });
  }

  await withUserTransaction(params.platformPool, params.actorUserId, async ({ client }) => {
    const sections: Array<{
      key: "general" | "organization_defaults" | "notifications";
      nextValue: Record<string, unknown>;
    }> = [];

    if (params.input.general) {
      sections.push({
        key: "general",
        nextValue: params.input.general as unknown as Record<string, unknown>,
      });
    }
    if (params.input.organizationDefaults) {
      sections.push({
        key: "organization_defaults",
        nextValue: params.input.organizationDefaults as unknown as Record<string, unknown>,
      });
    }
    if (params.input.notifications) {
      sections.push({
        key: "notifications",
        nextValue: params.input.notifications as unknown as Record<string, unknown>,
      });
    }

    for (const section of sections) {
      const existingRes = await client.query<{
        setting_value: Record<string, unknown>;
        version: number;
      }>(
        `SELECT setting_value, version
         FROM platform.platform_settings
         WHERE setting_key = $1
         FOR UPDATE`,
        [section.key],
      );

      const previousValue = existingRes.rows[0]?.setting_value ?? null;
      await client.query(
        `INSERT INTO platform.platform_settings (
          setting_key, setting_value, version, updated_by, updated_at
        ) VALUES ($1, $2::jsonb, 1, $3, now())
        ON CONFLICT (setting_key)
        DO UPDATE SET
          setting_value = EXCLUDED.setting_value,
          version = platform.platform_settings.version + 1,
          updated_by = EXCLUDED.updated_by,
          updated_at = now()`,
        [section.key, JSON.stringify(section.nextValue), params.actorUserId],
      );

      const safePrev = previousValue ? sanitizeAuditMetadata(previousValue) : null;
      const safeNext = sanitizeAuditMetadata(section.nextValue);

      await client.query(
        `INSERT INTO platform.platform_setting_history (
          setting_key, previous_safe_value, new_safe_value, actor_id, reason, request_id
        ) VALUES ($1, $2::jsonb, $3::jsonb, $4, $5, $6)`,
        [
          section.key,
          safePrev ? JSON.stringify(safePrev) : null,
          JSON.stringify(safeNext),
          params.actorUserId,
          params.input.reason,
          params.requestId,
        ],
      );
    }

    await recordAuditEvent(client, {
      scope: "PLATFORM",
      actorUserId: params.actorUserId,
      actorType: "PLATFORM_ADMIN",
      eventType: "PLATFORM_SETTINGS_CHANGED",
      entityType: "platform_settings",
      entityId: "platform_global",
      requestId: params.requestId,
      outcome: "success",
      safeMetadata: {
        updatedSections: sections.map((s) => s.key),
        reason: params.input.reason,
      },
    });
  });

  return getPlatformSettingsState({
    platformPool: params.platformPool,
    config: params.config,
    actorUserId: params.actorUserId,
  });
}

export async function listPlatformSettingsHistory(params: {
  platformPool: Pool;
  actorUserId: string;
  settingKey?: string | undefined;
  page?: number | undefined;
  pageSize?: number | undefined;
}): Promise<PaginatedResult<PlatformSettingHistoryItem>> {
  return withUserTransaction(params.platformPool, params.actorUserId, async ({ client }) => {
    const conditions: string[] = [];
    const values: unknown[] = [];
    if (params.settingKey && params.settingKey !== "all") {
      values.push(params.settingKey);
      conditions.push(`h.setting_key = $${values.length}`);
    }
    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
    const page = params.page ?? 1;
    const pageSize = params.pageSize ?? 25;
    const offset = (page - 1) * pageSize;

    const countRes = await client.query<{ cnt: string }>(
      `SELECT count(*)::text AS cnt FROM platform.platform_setting_history h ${whereClause}`,
      values,
    );
    const total = Number(countRes.rows[0]?.cnt ?? "0");

    values.push(pageSize, offset);
    const rowsRes = await client.query<{
      id: string;
      setting_key: string;
      previous_safe_value: Record<string, unknown> | null;
      new_safe_value: Record<string, unknown>;
      actor_name: string | null;
      actor_email: string | null;
      reason: string | null;
      request_id: string;
      created_at: Date;
    }>(
      `SELECT
         h.id, h.setting_key, h.previous_safe_value, h.new_safe_value,
         u.display_name AS actor_name, u.normalized_email AS actor_email,
         h.reason, h.request_id, h.created_at
       FROM platform.platform_setting_history h
       LEFT JOIN identity.users u ON u.id = h.actor_id
       ${whereClause}
       ORDER BY h.created_at DESC
       LIMIT $${values.length - 1} OFFSET $${values.length}`,
      values,
    );

    return {
      items: rowsRes.rows.map((r) => ({
        id: r.id,
        settingKey: r.setting_key,
        previousSafeValue: r.previous_safe_value
          ? sanitizeAuditMetadata(r.previous_safe_value)
          : null,
        newSafeValue: sanitizeAuditMetadata(r.new_safe_value ?? {}),
        actorName: r.actor_name,
        actorEmail: r.actor_email,
        reason: r.reason,
        requestId: r.request_id,
        createdAt: new Date(r.created_at).toISOString(),
      })),
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  });
}
