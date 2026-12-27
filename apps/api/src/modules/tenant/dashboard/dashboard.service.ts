import {
  WORKSPACE_DASHBOARD_WIDGETS,
  type DashboardTemplateCategory,
  type DashboardWidgetDefinition,
  type DashboardWidgetLayoutItem,
  type WorkspaceDashboardLayoutResponse,
  type WorkspaceDashboardRangePreset,
  type WorkspaceDashboardSummaryResponse,
  type WorkspaceOverviewResponse,
  type WorkspaceTaskAnalyticsResponse,
  type WorkspaceTaskPriority,
  type WorkspaceTaskStatus,
} from "@plantivo/contracts";
import { recordAuditEvent } from "@plantivo/database";
import type { dashboardLayoutUpdateSchema, z } from "@plantivo/validation";
import type { Pool } from "pg";

import { AppError } from "../../../common/errors.js";
import { listWorkspaceCalendarEvents } from "../calendar/calendar.service.js";
import { listWorkspaceNotes } from "../notes/notes.service.js";
import { listWorkspaceNotifications } from "../notifications/notifications.service.js";
import { getOrInitPreferencesInTx } from "../preferences/preferences.service.js";
import {
  hasAllPermissions,
  hasEffectivePermission,
  isTenantWideOrCompanyAdmin,
  runWorkspaceTx,
  type TenantWorkspaceRequestContext,
} from "../shared/workspace-guard.js";
import { listWorkspaceTasks } from "../tasks/tasks.service.js";

function resolveCapabilityTemplate(ctx: TenantWorkspaceRequestContext): DashboardTemplateCategory {
  if (isTenantWideOrCompanyAdmin(ctx.session.principal)) {
    return "DIRECTOR";
  }
  if (hasEffectivePermission(ctx.session.principal, "production.work_order.read")) {
    return "FACTORY";
  }
  if (hasEffectivePermission(ctx.session.principal, "inventory.stock.read")) {
    return "INVENTORY";
  }
  return "GENERAL";
}

function isWidgetAuthorized(
  def: DashboardWidgetDefinition,
  ctx: TenantWorkspaceRequestContext,
): boolean {
  if (def.availabilityStatus !== "AVAILABLE") return false;
  if (!ctx.entitlements.modules[def.requiredModule]?.allowed) return false;
  if (!hasAllPermissions(ctx.session.principal, def.requiredPermissions)) return false;
  if (
    def.widgetId === "subscription-notice" &&
    !isTenantWideOrCompanyAdmin(ctx.session.principal)
  ) {
    return false;
  }
  return true;
}

export function getAuthorizedWidgetDefinitions(
  ctx: TenantWorkspaceRequestContext,
): DashboardWidgetDefinition[] {
  return WORKSPACE_DASHBOARD_WIDGETS.filter((w) => isWidgetAuthorized(w, ctx)).sort(
    (a, b) => a.defaultPosition - b.defaultPosition,
  );
}

function buildDefaultLayoutItems(ctx: TenantWorkspaceRequestContext): DashboardWidgetLayoutItem[] {
  return getAuthorizedWidgetDefinitions(ctx).map((w, idx) => ({
    widgetId: w.widgetId,
    order: idx,
    size: w.defaultSize,
    visible: true,
  }));
}

function resolveRangeBounds(
  preset: WorkspaceDashboardRangePreset,
  fromParam?: string,
  toParam?: string,
): { fromDate: string; toDate: string } {
  const now = new Date();
  const todayIso = now.toISOString().slice(0, 10);

  if (preset === "custom" && fromParam && toParam) {
    return { fromDate: fromParam.slice(0, 10), toDate: toParam.slice(0, 10) };
  }
  if (preset === "today") {
    return { fromDate: todayIso, toDate: todayIso };
  }
  if (preset === "week") {
    const start = new Date(now.getTime() - 6 * 24 * 60 * 60 * 1000);
    return { fromDate: start.toISOString().slice(0, 10), toDate: todayIso };
  }
  const start = new Date(now.getTime() - 29 * 24 * 60 * 60 * 1000);
  return { fromDate: start.toISOString().slice(0, 10), toDate: todayIso };
}

export async function getWorkspaceDashboardSummary(
  pool: Pool,
  ctx: TenantWorkspaceRequestContext,
  params: {
    preset: WorkspaceDashboardRangePreset;
    from?: string | undefined;
    to?: string | undefined;
  },
): Promise<WorkspaceDashboardSummaryResponse> {
  const range = resolveRangeBounds(params.preset, params.from, params.to);

  const [metrics, recentTasksRes, upcomingEvents, subNoticeData] = await Promise.all([
    runWorkspaceTx(
      pool,
      ctx,
      async ({ client }) => {
        const prefs = await getOrInitPreferencesInTx(client, {
          tenantId: ctx.tenantId,
          userId: ctx.userId,
          defaultTimezone: ctx.session.tenantTimezone,
        });
        const tz = prefs.timezone || ctx.session.tenantTimezone || "UTC";

        const [taskKpis, eventKpis, notifKpis] = await Promise.all([
          ctx.companyId
            ? client.query<{
                open_tasks: string;
                due_today: string;
                overdue_tasks: string;
                completed_tasks: string;
              }>(
                `SELECT
                   count(*) FILTER (WHERE status IN ('TODO', 'IN_PROGRESS'))::text AS open_tasks,
                   count(*) FILTER (
                     WHERE status IN ('TODO', 'IN_PROGRESS')
                       AND due_date = (now() AT TIME ZONE $4)::date
                   )::text AS due_today,
                   count(*) FILTER (
                     WHERE status IN ('TODO', 'IN_PROGRESS')
                       AND (
                         (due_at IS NOT NULL AND due_at < now())
                         OR (due_at IS NULL AND due_date IS NOT NULL AND due_date < (now() AT TIME ZONE $4)::date)
                       )
                   )::text AS overdue_tasks,
                   count(*) FILTER (
                     WHERE status = 'COMPLETED'
                       AND COALESCE(completed_at, updated_at)::date BETWEEN $5::date AND $6::date
                   )::text AS completed_tasks
                 FROM workspace.tasks
                 WHERE tenant_id = $1 AND company_id = $2 AND owner_user_id = $3 AND archived_at IS NULL`,
                [ctx.tenantId, ctx.companyId, ctx.userId, tz, range.fromDate, range.toDate],
              )
            : Promise.resolve({
                rows: [
                  { open_tasks: "0", due_today: "0", overdue_tasks: "0", completed_tasks: "0" },
                ],
              }),
          ctx.companyId
            ? client.query<{ upcoming_events: string }>(
                `SELECT count(*)::text AS upcoming_events
                 FROM workspace.calendar_events
                 WHERE tenant_id = $1 AND company_id = $2 AND owner_user_id = $3 AND status = 'SCHEDULED'
                   AND (
                     (all_day = false AND starts_at >= now() AND starts_at <= now() + interval '14 days')
                     OR (all_day = true AND end_date >= (now() AT TIME ZONE $4)::date AND start_date <= (now() AT TIME ZONE $4)::date + 14)
                   )`,
                [ctx.tenantId, ctx.companyId, ctx.userId, tz],
              )
            : Promise.resolve({ rows: [{ upcoming_events: "0" }] }),
          client.query<{ unread_notifications: string }>(
            `SELECT count(*)::text AS unread_notifications
             FROM workspace.notifications
             WHERE tenant_id = $1 AND recipient_user_id = $2
               AND (company_id IS NULL OR company_id = $3)
               AND read_at IS NULL`,
            [ctx.tenantId, ctx.userId, ctx.companyId],
          ),
        ]);

        const tk = taskKpis.rows[0]!;
        return {
          openTasks: Number(tk.open_tasks ?? "0"),
          tasksDueToday: Number(tk.due_today ?? "0"),
          overdueTasks: Number(tk.overdue_tasks ?? "0"),
          completedTasks: Number(tk.completed_tasks ?? "0"),
          upcomingEvents: Number(eventKpis.rows[0]?.upcoming_events ?? "0"),
          unreadNotifications: Number(notifKpis.rows[0]?.unread_notifications ?? "0"),
        };
      },
      { scopeLevel: "COMPANY" },
    ),
    ctx.companyId
      ? listWorkspaceTasks(pool, ctx, {
          status: "OPEN",
          priority: "ALL",
          viewFilter: "all",
          includeArchived: false,
          sortBy: "dueDate",
          sortOrder: "asc",
          page: 1,
          pageSize: 6,
        })
      : Promise.resolve({ items: [], total: 0, page: 1, pageSize: 6, totalPages: 1 }),
    ctx.companyId
      ? listWorkspaceCalendarEvents(pool, ctx, {
          from: new Date().toISOString().slice(0, 10),
          includeCancelled: false,
        })
      : Promise.resolve([]),
    runWorkspaceTx(
      pool,
      ctx,
      async ({ client }) => {
        if (!isTenantWideOrCompanyAdmin(ctx.session.principal)) {
          return null;
        }
        const subRes = await client.query<{
          subscription_status: string;
          current_period_end: Date;
          trial_ends_at: Date | null;
        }>(
          `SELECT subscription_status, current_period_end, trial_ends_at
           FROM platform.subscriptions
           WHERE tenant_id = $1
           ORDER BY created_at DESC LIMIT 1`,
          [ctx.tenantId],
        );
        return subRes.rows[0] ?? null;
      },
      { scopeLevel: "TENANT", ignorePlantFilter: true },
    ),
  ]);

  const idleRemainingMs = new Date(ctx.session.idleExpiresAt).getTime() - Date.now();
  const sessionExpiringSoon = idleRemainingMs > 0 && idleRemainingMs < 15 * 60 * 1000;
  const mfaRequiredPending = Boolean(
    ctx.session.principal.mfaRequiredByPolicy && !ctx.session.principal.mfaEnabled,
  );
  const mfaRecommended = !ctx.session.principal.mfaEnabled && !mfaRequiredPending;

  let securityMessage: string | null = null;
  if (mfaRequiredPending) {
    securityMessage =
      "Organization policy requires multi-factor authentication setup on your account.";
  } else if (sessionExpiringSoon) {
    securityMessage = "Your current session idle window is nearing expiration.";
  } else if (mfaRecommended) {
    securityMessage =
      "Protect your workspace with TOTP multi-factor authentication in Account Security.";
  }

  let daysRemaining: number | null = null;
  let subMsg: string | null = null;
  const subEligible = Boolean(subNoticeData && isTenantWideOrCompanyAdmin(ctx.session.principal));
  if (subEligible && subNoticeData) {
    const endDt = subNoticeData.trial_ends_at ?? subNoticeData.current_period_end;
    daysRemaining = Math.max(0, Math.ceil((new Date(endDt).getTime() - Date.now()) / 86_400_000));
    if (ctx.accessMode === "TRIAL") {
      subMsg = `Trial workspace active (${daysRemaining} day${daysRemaining === 1 ? "" : "s"} remaining).`;
    } else if (ctx.accessMode === "GRACE_READ_ONLY") {
      subMsg = "Subscription is in a temporary read-only grace period pending billing renewal.";
    } else {
      subMsg = `Subscription active (${subNoticeData.subscription_status.toLowerCase()}).`;
    }
  }

  return {
    range: {
      preset: params.preset,
      from: range.fromDate,
      to: range.toDate,
    },
    kpis: metrics,
    recentTasks: recentTasksRes.items,
    upcomingEvents: upcomingEvents.slice(0, 6),
    securityNotice: {
      showNotice: mfaRequiredPending || sessionExpiringSoon || mfaRecommended,
      mfaRequiredPending,
      mfaRecommended,
      sessionExpiringSoon,
      message: securityMessage,
    },
    subscriptionNotice: {
      eligible: subEligible,
      accessMode: ctx.accessMode,
      subscriptionStatus: ctx.entitlements.subscriptionStatus,
      daysRemaining,
      message: subMsg,
    },
  };
}

export async function getWorkspaceTaskAnalytics(
  pool: Pool,
  ctx: TenantWorkspaceRequestContext,
  params: {
    preset: WorkspaceDashboardRangePreset;
    from?: string | undefined;
    to?: string | undefined;
  },
): Promise<WorkspaceTaskAnalyticsResponse> {
  if (!ctx.companyId) {
    return {
      statusBreakdown: [],
      priorityBreakdown: [],
      completionTrend: [],
      overdueCount: 0,
      hasHistoricalRecords: false,
    };
  }

  const range = resolveRangeBounds(params.preset, params.from, params.to);
  return runWorkspaceTx(
    pool,
    ctx,
    async ({ client }) => {
      const prefs = await getOrInitPreferencesInTx(client, {
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        defaultTimezone: ctx.session.tenantTimezone,
      });
      const tz = prefs.timezone || ctx.session.tenantTimezone || "UTC";

      const [statusRes, priorityRes, trendRes, overdueRes] = await Promise.all([
        client.query<{ status: WorkspaceTaskStatus; count: string }>(
          `SELECT status, count(*)::text AS count
           FROM workspace.tasks
           WHERE tenant_id = $1 AND company_id = $2 AND owner_user_id = $3 AND archived_at IS NULL
           GROUP BY status`,
          [ctx.tenantId, ctx.companyId, ctx.userId],
        ),
        client.query<{ priority: WorkspaceTaskPriority; count: string }>(
          `SELECT priority, count(*)::text AS count
           FROM workspace.tasks
           WHERE tenant_id = $1 AND company_id = $2 AND owner_user_id = $3
             AND archived_at IS NULL AND status IN ('TODO', 'IN_PROGRESS')
           GROUP BY priority`,
          [ctx.tenantId, ctx.companyId, ctx.userId],
        ),
        client.query<{ day_key: string; created_count: string; completed_count: string }>(
          `WITH days AS (
             SELECT generate_series($4::date, $5::date, interval '1 day')::date AS d
           )
           SELECT
             to_char(days.d, 'YYYY-MM-DD') AS day_key,
             COALESCE((
               SELECT count(*) FROM workspace.tasks t
               WHERE t.tenant_id = $1 AND t.company_id = $2 AND t.owner_user_id = $3
                 AND (t.created_at AT TIME ZONE $6)::date = days.d
             ), 0)::text AS created_count,
             COALESCE((
               SELECT count(*) FROM workspace.task_history th
               INNER JOIN workspace.tasks t ON t.id = th.task_id AND t.tenant_id = th.tenant_id AND t.company_id = th.company_id
               WHERE th.tenant_id = $1 AND th.company_id = $2 AND t.owner_user_id = $3
                 AND th.action = 'COMPLETED'
                 AND (th.created_at AT TIME ZONE $6)::date = days.d
             ), 0)::text AS completed_count
           FROM days
           ORDER BY days.d ASC`,
          [ctx.tenantId, ctx.companyId, ctx.userId, range.fromDate, range.toDate, tz],
        ),
        client.query<{ count: string }>(
          `SELECT count(*)::text AS count
           FROM workspace.tasks
           WHERE tenant_id = $1 AND company_id = $2 AND owner_user_id = $3
             AND archived_at IS NULL AND status IN ('TODO', 'IN_PROGRESS')
             AND ((due_at IS NOT NULL AND due_at < now()) OR (due_at IS NULL AND due_date IS NOT NULL AND due_date < (now() AT TIME ZONE $4)::date))`,
          [ctx.tenantId, ctx.companyId, ctx.userId, tz],
        ),
      ]);

      const statusLabels: Record<WorkspaceTaskStatus, string> = {
        TODO: "To Do",
        IN_PROGRESS: "In Progress",
        COMPLETED: "Completed",
        CANCELLED: "Cancelled",
      };
      const statusCounts = new Map(statusRes.rows.map((r) => [r.status, Number(r.count)]));
      const statusBreakdown = (["TODO", "IN_PROGRESS", "COMPLETED", "CANCELLED"] as const).map(
        (status) => ({
          status,
          label: statusLabels[status],
          count: statusCounts.get(status) ?? 0,
        }),
      );

      const priorityLabels: Record<WorkspaceTaskPriority, string> = {
        URGENT: "Urgent",
        HIGH: "High",
        MEDIUM: "Medium",
        LOW: "Low",
      };
      const priorityCounts = new Map(priorityRes.rows.map((r) => [r.priority, Number(r.count)]));
      const priorityBreakdown = (["URGENT", "HIGH", "MEDIUM", "LOW"] as const).map((priority) => ({
        priority,
        label: priorityLabels[priority],
        count: priorityCounts.get(priority) ?? 0,
      }));

      const completionTrend = trendRes.rows.map((r) => ({
        date: r.day_key,
        created: Number(r.created_count),
        completed: Number(r.completed_count),
      }));

      const hasHistoricalRecords =
        statusBreakdown.some((s) => s.count > 0) ||
        completionTrend.some((p) => p.created > 0 || p.completed > 0);

      return {
        statusBreakdown,
        priorityBreakdown,
        completionTrend,
        overdueCount: Number(overdueRes.rows[0]?.count ?? "0"),
        hasHistoricalRecords,
      };
    },
    { scopeLevel: "COMPANY" },
  );
}

export async function getWorkspaceDashboardLayout(
  pool: Pool,
  ctx: TenantWorkspaceRequestContext,
): Promise<WorkspaceDashboardLayoutResponse> {
  const availableWidgets = getAuthorizedWidgetDefinitions(ctx);
  const authorizedIdSet = new Set(availableWidgets.map((w) => w.widgetId));

  return runWorkspaceTx(
    pool,
    ctx,
    async ({ client }) => {
      const existing = await client.query<{
        template_key: DashboardTemplateCategory;
        layout_version: number;
        version: number;
        widget_configuration: DashboardWidgetLayoutItem[];
      }>(
        `SELECT template_key, layout_version, version, widget_configuration
         FROM workspace.dashboard_layouts
         WHERE tenant_id = $1 AND user_id = $2
           AND (company_id IS NOT DISTINCT FROM $3)
         LIMIT 1`,
        [ctx.tenantId, ctx.userId, ctx.companyId],
      );

      if (!existing.rows[0]) {
        return {
          templateKey: resolveCapabilityTemplate(ctx),
          layoutVersion: 1,
          version: 1,
          widgets: buildDefaultLayoutItems(ctx),
          availableWidgets,
        };
      }

      const row = existing.rows[0];
      const savedList = Array.isArray(row.widget_configuration) ? row.widget_configuration : [];
      const filteredSaved = savedList
        .filter((w) => authorizedIdSet.has(w.widgetId))
        .sort((a, b) => a.order - b.order);

      // Append any newly authorized available widgets not yet in saved layout
      const savedIds = new Set(filteredSaved.map((w) => w.widgetId));
      const merged = [...filteredSaved];
      for (const def of availableWidgets) {
        if (!savedIds.has(def.widgetId)) {
          merged.push({
            widgetId: def.widgetId,
            order: merged.length,
            size: def.defaultSize,
            visible: true,
          });
        }
      }

      return {
        templateKey: row.template_key,
        layoutVersion: row.layout_version,
        version: row.version,
        widgets: merged.map((item, idx) => ({ ...item, order: idx })),
        availableWidgets,
      };
    },
    { scopeLevel: "COMPANY", ignorePlantFilter: true },
  );
}

export async function saveWorkspaceDashboardLayout(
  pool: Pool,
  ctx: TenantWorkspaceRequestContext,
  input: z.infer<typeof dashboardLayoutUpdateSchema>,
  requestId: string,
): Promise<WorkspaceDashboardLayoutResponse> {
  const availableWidgets = getAuthorizedWidgetDefinitions(ctx);
  const authorizedIdSet = new Set(availableWidgets.map((w) => w.widgetId));

  for (const w of input.widgets) {
    if (!authorizedIdSet.has(w.widgetId)) {
      throw new AppError({
        statusCode: 403,
        code: "UNAUTHORIZED",
        message: `Widget '${w.widgetId}' is not authorized for your current role or subscription.`,
      });
    }
  }

  return runWorkspaceTx(
    pool,
    ctx,
    async ({ client }) => {
      const existing = await client.query<{ id: string; version: number }>(
        `SELECT id, version FROM workspace.dashboard_layouts
         WHERE tenant_id = $1 AND user_id = $2
           AND (company_id IS NOT DISTINCT FROM $3)
         LIMIT 1`,
        [ctx.tenantId, ctx.userId, ctx.companyId],
      );

      if (
        existing.rows[0] &&
        input.expectedVersion !== undefined &&
        existing.rows[0].version !== input.expectedVersion
      ) {
        throw new AppError({
          statusCode: 409,
          code: "CONFLICT",
          message: "Dashboard layout changed concurrently. Refresh before saving.",
        });
      }

      const normalizedWidgets = [...input.widgets]
        .sort((a, b) => a.order - b.order)
        .map((w, idx) => ({ ...w, order: idx }));

      const saved = await client.query<{
        id: string;
        template_key: DashboardTemplateCategory;
        layout_version: number;
        version: number;
      }>(
        `INSERT INTO workspace.dashboard_layouts (
          tenant_id, company_id, user_id, layout_version, template_key, widget_configuration
        ) VALUES ($1, $2, $3, 1, $4, $5::jsonb)
        ON CONFLICT (tenant_id, company_id, user_id)
        DO UPDATE SET
          template_key = EXCLUDED.template_key,
          widget_configuration = EXCLUDED.widget_configuration,
          updated_at = now(),
          version = workspace.dashboard_layouts.version + 1
        RETURNING id, template_key, layout_version, version`,
        [
          ctx.tenantId,
          ctx.companyId,
          ctx.userId,
          input.templateKey,
          JSON.stringify(normalizedWidgets),
        ],
      );

      await recordAuditEvent(client, {
        scope: "TENANT",
        tenantId: ctx.tenantId,
        companyId: ctx.companyId,
        actorUserId: ctx.userId,
        actorType: "TENANT_USER",
        eventType: "WORKSPACE_DASHBOARD_LAYOUT_UPDATED",
        entityType: "dashboard_layout",
        entityId: saved.rows[0]!.id,
        requestId,
        outcome: "success",
        safeMetadata: { widgetCount: normalizedWidgets.length, templateKey: input.templateKey },
      });

      return {
        templateKey: saved.rows[0]!.template_key,
        layoutVersion: saved.rows[0]!.layout_version,
        version: saved.rows[0]!.version,
        widgets: normalizedWidgets,
        availableWidgets,
      };
    },
    { scopeLevel: "COMPANY", ignorePlantFilter: true },
  );
}

export async function resetWorkspaceDashboardLayout(
  pool: Pool,
  ctx: TenantWorkspaceRequestContext,
  requestId: string,
): Promise<WorkspaceDashboardLayoutResponse> {
  const defaultTemplate = resolveCapabilityTemplate(ctx);
  const defaults = buildDefaultLayoutItems(ctx);
  return saveWorkspaceDashboardLayout(
    pool,
    ctx,
    { templateKey: defaultTemplate, widgets: defaults },
    requestId,
  );
}

export async function getMyWorkspaceOverview(
  pool: Pool,
  ctx: TenantWorkspaceRequestContext,
): Promise<WorkspaceOverviewResponse> {
  const [dashboard, notes, notificationsRes, prefs] = await Promise.all([
    getWorkspaceDashboardSummary(pool, ctx, { preset: "month" }),
    ctx.companyId ? listWorkspaceNotes(pool, ctx, { includeArchived: false }) : Promise.resolve([]),
    listWorkspaceNotifications(pool, ctx, {
      category: "ALL",
      readStatus: "all",
      page: 1,
      pageSize: 8,
    }),
    runWorkspaceTx(
      pool,
      ctx,
      async ({ client }) =>
        getOrInitPreferencesInTx(client, {
          tenantId: ctx.tenantId,
          userId: ctx.userId,
          defaultTimezone: ctx.session.tenantTimezone,
        }),
      { scopeLevel: "TENANT", ignorePlantFilter: true },
    ),
  ]);

  return {
    dashboard,
    recentNotes: notes.slice(0, 6),
    notifications: notificationsRes.items,
    sectionOrder: Array.isArray(prefs.workspace_section_order)
      ? prefs.workspace_section_order
      : ["tasks", "schedule", "favorites", "recent", "notes", "notifications", "modules"],
  };
}
