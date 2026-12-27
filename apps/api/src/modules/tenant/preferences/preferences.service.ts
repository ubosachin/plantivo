import type {
  WorkspacePreferencesDto,
  CalendarViewMode,
  DateDisplayFormat,
  DensityMode,
  NumberDisplayFormat,
  TablePreferenceState,
  TaskViewMode,
  ThemeMode,
  TimeDisplayFormat,
} from "@plantivo/contracts";
import { recordAuditEvent } from "@plantivo/database";
import type { updatePreferencesSchema, z } from "@plantivo/validation";
import type { Pool, PoolClient } from "pg";

import { AppError } from "../../../common/errors.js";
import {
  isTenantWideOrCompanyAdmin,
  runWorkspaceTx,
  type TenantWorkspaceRequestContext,
} from "../shared/workspace-guard.js";

interface RawPrefRow {
  tenant_id: string;
  user_id: string;
  default_company_id: string | null;
  default_plant_id: string | null;
  preferred_display_name: string | null;
  avatar_object_key: string | null;
  avatar_content_type: string | null;
  avatar_size_bytes: number | null;
  theme: ThemeMode;
  density: DensityMode;
  reduced_motion: boolean;
  sidebar_collapsed: boolean;
  timezone: string;
  date_format: DateDisplayFormat;
  time_format: TimeDisplayFormat;
  number_format: NumberDisplayFormat;
  language: "en";
  default_landing_page: string;
  default_task_view: TaskViewMode;
  default_calendar_view: CalendarViewMode;
  table_page_size: number;
  workspace_section_order: string[];
  table_preferences: Record<string, TablePreferenceState>;
  task_reminders_enabled: boolean;
  calendar_reminders_enabled: boolean;
  app_notifications_enabled: boolean;
  email_notifications_enabled: boolean;
  version: number;
  updated_at: Date;
}

export function mapPreferencesRow(row: RawPrefRow): WorkspacePreferencesDto {
  return {
    tenantId: row.tenant_id,
    userId: row.user_id,
    defaultCompanyId: row.default_company_id,
    defaultPlantId: row.default_plant_id,
    preferredDisplayName: row.preferred_display_name,
    avatarUrl: row.avatar_object_key
      ? `/api/v1/tenant/profile/photo/image?v=${encodeURIComponent(new Date(row.updated_at).toISOString())}`
      : null,
    theme: row.theme,
    density: row.density,
    reducedMotion: row.reduced_motion,
    sidebarCollapsed: row.sidebar_collapsed,
    timezone: row.timezone,
    dateFormat: row.date_format,
    timeFormat: row.time_format,
    numberFormat: row.number_format,
    language: row.language,
    defaultLandingPage: row.default_landing_page,
    defaultTaskView: row.default_task_view,
    defaultCalendarView: row.default_calendar_view,
    tablePageSize: row.table_page_size,
    workspaceSectionOrder: Array.isArray(row.workspace_section_order)
      ? row.workspace_section_order
      : ["tasks", "schedule", "favorites", "recent", "notes", "notifications", "modules"],
    tablePreferences:
      row.table_preferences && typeof row.table_preferences === "object"
        ? row.table_preferences
        : {},
    taskRemindersEnabled: row.task_reminders_enabled,
    calendarRemindersEnabled: row.calendar_reminders_enabled,
    appNotificationsEnabled: row.app_notifications_enabled,
    emailNotificationsEnabled: row.email_notifications_enabled,
    version: row.version,
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

export async function getOrInitPreferencesInTx(
  client: PoolClient,
  params: { tenantId: string; userId: string; defaultTimezone: string },
): Promise<RawPrefRow> {
  const existing = await client.query<RawPrefRow>(
    `SELECT * FROM workspace.user_preferences WHERE tenant_id = $1 AND user_id = $2 LIMIT 1`,
    [params.tenantId, params.userId],
  );
  if (existing.rows[0]) {
    return existing.rows[0];
  }

  const inserted = await client.query<RawPrefRow>(
    `INSERT INTO workspace.user_preferences (tenant_id, user_id, timezone)
     VALUES ($1, $2, $3)
     ON CONFLICT (tenant_id, user_id) DO UPDATE SET updated_at = workspace.user_preferences.updated_at
     RETURNING *`,
    [params.tenantId, params.userId, params.defaultTimezone || "Asia/Kolkata"],
  );
  return inserted.rows[0]!;
}

export async function getUserPreferences(
  pool: Pool,
  ctx: TenantWorkspaceRequestContext,
): Promise<WorkspacePreferencesDto> {
  return runWorkspaceTx(
    pool,
    ctx,
    async ({ client }) => {
      const row = await getOrInitPreferencesInTx(client, {
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        defaultTimezone: ctx.session.tenantTimezone,
      });
      return mapPreferencesRow(row);
    },
    { scopeLevel: "TENANT", ignorePlantFilter: true },
  );
}

export async function updateUserPreferences(
  pool: Pool,
  ctx: TenantWorkspaceRequestContext,
  input: z.infer<typeof updatePreferencesSchema>,
  requestId: string,
): Promise<WorkspacePreferencesDto> {
  return runWorkspaceTx(
    pool,
    ctx,
    async ({ client }) => {
      const current = await getOrInitPreferencesInTx(client, {
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        defaultTimezone: ctx.session.tenantTimezone,
      });

      if (input.expectedVersion !== undefined && current.version !== input.expectedVersion) {
        throw new AppError({
          statusCode: 409,
          code: "CONFLICT",
          message: "Preferences were updated in another tab. Refresh before saving.",
        });
      }

      const nextCompanyId =
        input.defaultCompanyId !== undefined ? input.defaultCompanyId : current.default_company_id;
      let nextPlantId =
        input.defaultPlantId !== undefined ? input.defaultPlantId : current.default_plant_id;

      if (input.defaultCompanyId === null) {
        nextPlantId = null;
      }

      if (nextCompanyId) {
        const companyRes = await client.query<{ company_id: string }>(
          `SELECT c.id AS company_id
           FROM core.companies c
           INNER JOIN identity.company_memberships cm
             ON cm.tenant_id = c.tenant_id AND cm.company_id = c.id AND cm.user_id = $2
           WHERE c.tenant_id = $1 AND c.id = $3 AND c.status = 'active' AND cm.status = 'active'
           LIMIT 1`,
          [ctx.tenantId, ctx.userId, nextCompanyId],
        );
        if (!companyRes.rows[0]) {
          throw new AppError({
            statusCode: 403,
            code: "CROSS_COMPANY_ACCESS_DENIED",
            message: "Default company must be an active company assigned to your account.",
          });
        }
      }

      if (nextPlantId) {
        const effectiveCompanyForPlant = nextCompanyId ?? ctx.companyId;
        if (!effectiveCompanyForPlant) {
          throw new AppError({
            statusCode: 400,
            code: "VALIDATION_ERROR",
            message: "Select a default company before saving a default plant.",
          });
        }

        const plantRes = await client.query<{ id: string }>(
          `SELECT id FROM core.plants
           WHERE tenant_id = $1 AND company_id = $2 AND id = $3 AND status = 'active'
           LIMIT 1`,
          [ctx.tenantId, effectiveCompanyForPlant, nextPlantId],
        );
        if (!plantRes.rows[0]) {
          throw new AppError({
            statusCode: 403,
            code: "UNAUTHORIZED",
            message: "Selected default plant is not active inside that company.",
          });
        }

        const hasBroad = isTenantWideOrCompanyAdmin(ctx.session.principal);
        const hasExplicitPlant = ctx.session.principal.membership.roleAssignments.some(
          (ra) =>
            ra.scopeType === "PLANT" &&
            ra.companyId === effectiveCompanyForPlant &&
            ra.plantId === nextPlantId,
        );
        if (!hasBroad && !hasExplicitPlant) {
          throw new AppError({
            statusCode: 403,
            code: "UNAUTHORIZED",
            message: "You are not authorized for the selected default plant.",
          });
        }
      }

      const finalCompanyId = nextPlantId ? (nextCompanyId ?? ctx.companyId) : nextCompanyId;
      const mergedTables = input.tablePreferences
        ? { ...(current.table_preferences ?? {}), ...input.tablePreferences }
        : current.table_preferences;

      const updated = await client.query<RawPrefRow>(
        `UPDATE workspace.user_preferences
         SET default_company_id = $1,
             default_plant_id = $2,
             theme = $3,
             density = $4,
             reduced_motion = $5,
             sidebar_collapsed = $6,
             timezone = $7,
             date_format = $8,
             time_format = $9,
             number_format = $10,
             language = $11,
             default_landing_page = $12,
             default_task_view = $13,
             default_calendar_view = $14,
             table_page_size = $15,
             workspace_section_order = $16::jsonb,
             table_preferences = $17::jsonb,
             task_reminders_enabled = $18,
             calendar_reminders_enabled = $19,
             app_notifications_enabled = $20,
             email_notifications_enabled = $21,
             updated_at = now(),
             version = version + 1
         WHERE tenant_id = $22 AND user_id = $23
         RETURNING *`,
        [
          finalCompanyId,
          nextPlantId,
          input.theme ?? current.theme,
          input.density ?? current.density,
          input.reducedMotion ?? current.reduced_motion,
          input.sidebarCollapsed ?? current.sidebar_collapsed,
          input.timezone ?? current.timezone,
          input.dateFormat ?? current.date_format,
          input.timeFormat ?? current.time_format,
          input.numberFormat ?? current.number_format,
          input.language ?? current.language,
          input.defaultLandingPage ?? current.default_landing_page,
          input.defaultTaskView ?? current.default_task_view,
          input.defaultCalendarView ?? current.default_calendar_view,
          input.tablePageSize ?? current.table_page_size,
          JSON.stringify(input.workspaceSectionOrder ?? current.workspace_section_order),
          JSON.stringify(mergedTables ?? {}),
          input.taskRemindersEnabled ?? current.task_reminders_enabled,
          input.calendarRemindersEnabled ?? current.calendar_reminders_enabled,
          input.appNotificationsEnabled ?? current.app_notifications_enabled,
          input.emailNotificationsEnabled ?? current.email_notifications_enabled,
          ctx.tenantId,
          ctx.userId,
        ],
      );

      await recordAuditEvent(client, {
        scope: "TENANT",
        tenantId: ctx.tenantId,
        companyId: ctx.companyId,
        actorUserId: ctx.userId,
        actorType: "TENANT_USER",
        eventType: "WORKSPACE_PREFERENCES_UPDATED",
        entityType: "user_preferences",
        entityId: ctx.userId,
        requestId,
        outcome: "success",
        safeMetadata: {
          theme: updated.rows[0]!.theme,
          density: updated.rows[0]!.density,
          timezone: updated.rows[0]!.timezone,
        },
      });

      return mapPreferencesRow(updated.rows[0]!);
    },
    { scopeLevel: "TENANT", ignorePlantFilter: true },
  );
}

export async function resetUserPreferences(
  pool: Pool,
  ctx: TenantWorkspaceRequestContext,
  requestId: string,
): Promise<WorkspacePreferencesDto> {
  return runWorkspaceTx(
    pool,
    ctx,
    async ({ client }) => {
      await getOrInitPreferencesInTx(client, {
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        defaultTimezone: ctx.session.tenantTimezone,
      });

      const updated = await client.query<RawPrefRow>(
        `UPDATE workspace.user_preferences
         SET default_company_id = NULL,
             default_plant_id = NULL,
             theme = 'system',
             density = 'comfortable',
             reduced_motion = false,
             sidebar_collapsed = false,
             timezone = $1,
             date_format = 'DD MMM YYYY',
             time_format = '24h',
             number_format = 'en-IN',
             language = 'en',
             default_landing_page = '/dashboard',
             default_task_view = 'list',
             default_calendar_view = 'month',
             table_page_size = 25,
             workspace_section_order = '["tasks","schedule","favorites","recent","notes","notifications","modules"]'::jsonb,
             table_preferences = '{}'::jsonb,
             task_reminders_enabled = true,
             calendar_reminders_enabled = true,
             app_notifications_enabled = true,
             email_notifications_enabled = false,
             updated_at = now(),
             version = version + 1
         WHERE tenant_id = $2 AND user_id = $3
         RETURNING *`,
        [ctx.session.tenantTimezone || "Asia/Kolkata", ctx.tenantId, ctx.userId],
      );

      await recordAuditEvent(client, {
        scope: "TENANT",
        tenantId: ctx.tenantId,
        companyId: ctx.companyId,
        actorUserId: ctx.userId,
        actorType: "TENANT_USER",
        eventType: "WORKSPACE_PREFERENCES_RESET",
        entityType: "user_preferences",
        entityId: ctx.userId,
        requestId,
        outcome: "success",
      });

      return mapPreferencesRow(updated.rows[0]!);
    },
    { scopeLevel: "TENANT", ignorePlantFilter: true },
  );
}
