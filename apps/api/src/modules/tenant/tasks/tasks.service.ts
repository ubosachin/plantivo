import type {
  PaginatedResult,
  WorkspaceTaskHistoryItem,
  WorkspaceTaskItem,
  WorkspaceTaskPriority,
  WorkspaceTaskStatus,
} from "@plantivo/contracts";
import { recordAuditEvent } from "@plantivo/database";
import type { createTaskSchema, taskQuerySchema, updateTaskSchema, z } from "@plantivo/validation";
import type { Pool, PoolClient } from "pg";

import { AppError } from "../../../common/errors.js";
import { getOrInitPreferencesInTx } from "../preferences/preferences.service.js";
import {
  ensureCompanyScope,
  runWorkspaceTx,
  type TenantWorkspaceRequestContext,
} from "../shared/workspace-guard.js";

interface RawTaskRow {
  id: string;
  tenant_id: string;
  company_id: string;
  plant_id: string | null;
  plant_name: string | null;
  owner_user_id: string;
  title: string;
  description: string | null;
  priority: WorkspaceTaskPriority;
  status: WorkspaceTaskStatus;
  category: string;
  labels: string[];
  start_date: string | null;
  due_date: string | null;
  due_at: Date | null;
  reminder_at: Date | null;
  completed_at: Date | null;
  cancelled_at: Date | null;
  archived_at: Date | null;
  is_overdue: boolean;
  created_at: Date;
  updated_at: Date;
  version: number;
}

function mapTaskRow(r: RawTaskRow): WorkspaceTaskItem {
  return {
    id: r.id,
    tenantId: r.tenant_id,
    companyId: r.company_id,
    plantId: r.plant_id,
    plantName: r.plant_name,
    ownerUserId: r.owner_user_id,
    title: r.title,
    description: r.description,
    priority: r.priority,
    status: r.status,
    category: r.category,
    labels: r.labels ?? [],
    startDate: r.start_date,
    dueDate: r.due_date,
    dueAt: r.due_at ? new Date(r.due_at).toISOString() : null,
    reminderAt: r.reminder_at ? new Date(r.reminder_at).toISOString() : null,
    completedAt: r.completed_at ? new Date(r.completed_at).toISOString() : null,
    cancelledAt: r.cancelled_at ? new Date(r.cancelled_at).toISOString() : null,
    archivedAt: r.archived_at ? new Date(r.archived_at).toISOString() : null,
    isOverdue: Boolean(r.is_overdue),
    createdAt: new Date(r.created_at).toISOString(),
    updatedAt: new Date(r.updated_at).toISOString(),
    version: r.version,
  };
}

function getLocalTodayIso(timezone: string): string {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(new Date());
    const y = parts.find((p) => p.type === "year")?.value ?? "2026";
    const m = parts.find((p) => p.type === "month")?.value ?? "01";
    const d = parts.find((p) => p.type === "day")?.value ?? "01";
    return `${y}-${m}-${d}`;
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

async function syncTaskReminderInTx(
  client: PoolClient,
  params: {
    tenantId: string;
    companyId: string;
    userId: string;
    taskId: string;
    version: number;
    status: WorkspaceTaskStatus;
    archivedAt: Date | null;
    reminderAt: Date | null;
  },
): Promise<void> {
  await client.query(
    `UPDATE workspace.reminders
     SET status = 'CANCELLED', updated_at = now()
     WHERE tenant_id = $1 AND company_id = $2 AND task_id = $3 AND status = 'PENDING'`,
    [params.tenantId, params.companyId, params.taskId],
  );

  if (
    params.reminderAt &&
    params.archivedAt === null &&
    (params.status === "TODO" || params.status === "IN_PROGRESS")
  ) {
    await client.query(
      `INSERT INTO workspace.reminders (
        tenant_id, company_id, recipient_user_id, task_id, scheduled_at, status, deduplication_key
      ) VALUES ($1, $2, $3, $4, $5, 'PENDING', $6)
      ON CONFLICT (tenant_id, deduplication_key) DO NOTHING`,
      [
        params.tenantId,
        params.companyId,
        params.userId,
        params.taskId,
        params.reminderAt.toISOString(),
        `task:${params.taskId}:v${params.version}`,
      ],
    );
  }
}

function validateTaskPlantOption(
  ctx: TenantWorkspaceRequestContext,
  plantId: string | null | undefined,
): string | null {
  if (plantId === undefined) return ctx.plantId ?? null;
  if (plantId === null) return null;
  const authorized = ctx.session.availablePlants.some((p) => p.plantId === plantId);
  if (!authorized) {
    throw new AppError({
      statusCode: 403,
      code: "UNAUTHORIZED",
      message: "You are not authorized to assign tasks to the specified plant.",
    });
  }
  return plantId;
}

export async function listWorkspaceTasks(
  pool: Pool,
  ctx: TenantWorkspaceRequestContext,
  query: z.infer<typeof taskQuerySchema>,
): Promise<PaginatedResult<WorkspaceTaskItem>> {
  const companyId = await ensureCompanyScope(ctx);

  return runWorkspaceTx(
    pool,
    ctx,
    async ({ client }) => {
      const prefs = await getOrInitPreferencesInTx(client, {
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        defaultTimezone: ctx.session.tenantTimezone,
      });
      const localToday = getLocalTodayIso(prefs.timezone);

      const conditions: string[] = [
        "wt.tenant_id = $1",
        "wt.company_id = $2",
        "wt.owner_user_id = $3",
      ];
      const values: unknown[] = [ctx.tenantId, companyId, ctx.userId];

      if (!query.includeArchived) {
        conditions.push("wt.archived_at IS NULL");
      }

      if (query.status === "OPEN") {
        conditions.push("wt.status IN ('TODO', 'IN_PROGRESS')");
      } else if (query.status !== "ALL") {
        values.push(query.status);
        conditions.push(`wt.status = $${values.length}`);
      }

      if (query.priority !== "ALL") {
        values.push(query.priority);
        conditions.push(`wt.priority = $${values.length}`);
      }

      if (query.viewFilter === "today") {
        values.push(localToday);
        conditions.push(
          `wt.status IN ('TODO', 'IN_PROGRESS') AND wt.due_date = $${values.length}::date`,
        );
      } else if (query.viewFilter === "upcoming") {
        values.push(localToday);
        conditions.push(
          `wt.status IN ('TODO', 'IN_PROGRESS') AND wt.due_date > $${values.length}::date`,
        );
      } else if (query.viewFilter === "overdue") {
        values.push(localToday);
        conditions.push(
          `wt.status IN ('TODO', 'IN_PROGRESS') AND ((wt.due_at IS NOT NULL AND wt.due_at < now()) OR (wt.due_at IS NULL AND wt.due_date < $${values.length}::date))`,
        );
      } else if (query.viewFilter === "completed") {
        conditions.push(`wt.status = 'COMPLETED'`);
      }

      if (query.search && query.search.trim().length > 0) {
        values.push(`%${query.search.trim()}%`);
        conditions.push(
          `(wt.title ILIKE $${values.length} OR COALESCE(wt.description, '') ILIKE $${values.length} OR wt.category ILIKE $${values.length})`,
        );
      }

      const whereSql = conditions.join(" AND ");
      const sortDirection = query.sortOrder === "desc" ? "DESC" : "ASC";
      const orderClause =
        query.sortBy === "priority"
          ? `CASE wt.priority WHEN 'URGENT' THEN 1 WHEN 'HIGH' THEN 2 WHEN 'MEDIUM' THEN 3 ELSE 4 END ${sortDirection}, wt.updated_at DESC`
          : query.sortBy === "title"
            ? `wt.title ${sortDirection}, wt.updated_at DESC`
            : query.sortBy === "createdAt"
              ? `wt.created_at ${sortDirection}`
              : query.sortBy === "updatedAt"
                ? `wt.updated_at ${sortDirection}`
                : `wt.due_date ${sortDirection} NULLS LAST, wt.created_at DESC`;

      const countRes = await client.query<{ total: string }>(
        `SELECT count(*)::text AS total FROM workspace.tasks wt WHERE ${whereSql}`,
        values,
      );
      const total = Number(countRes.rows[0]?.total ?? "0");
      const totalPages = Math.max(1, Math.ceil(total / query.pageSize));
      const offset = (query.page - 1) * query.pageSize;

      const todayParamIdx = values.length + 1;
      const limitParamIdx = values.length + 2;
      const offsetParamIdx = values.length + 3;

      const listRes = await client.query<RawTaskRow>(
        `SELECT
           wt.id, wt.tenant_id, wt.company_id, wt.plant_id, p.name AS plant_name,
           wt.owner_user_id, wt.title, wt.description, wt.priority, wt.status,
           wt.category, wt.labels, wt.start_date::text AS start_date, wt.due_date::text AS due_date,
           wt.due_at, wt.reminder_at, wt.completed_at, wt.cancelled_at, wt.archived_at,
           (
             wt.status IN ('TODO', 'IN_PROGRESS')
             AND wt.archived_at IS NULL
             AND (
               (wt.due_at IS NOT NULL AND wt.due_at < now())
               OR (wt.due_at IS NULL AND wt.due_date IS NOT NULL AND wt.due_date < $${todayParamIdx}::date)
             )
           ) AS is_overdue,
           wt.created_at, wt.updated_at, wt.version
         FROM workspace.tasks wt
         LEFT JOIN core.plants p ON p.tenant_id = wt.tenant_id AND p.company_id = wt.company_id AND p.id = wt.plant_id
         WHERE ${whereSql}
         ORDER BY ${orderClause}
         LIMIT $${limitParamIdx} OFFSET $${offsetParamIdx}`,
        [...values, localToday, query.pageSize, offset],
      );

      return {
        items: listRes.rows.map(mapTaskRow),
        total,
        page: query.page,
        pageSize: query.pageSize,
        totalPages,
      };
    },
    { scopeLevel: "COMPANY" },
  );
}

export async function createWorkspaceTask(
  pool: Pool,
  ctx: TenantWorkspaceRequestContext,
  input: z.infer<typeof createTaskSchema>,
  requestId: string,
): Promise<WorkspaceTaskItem> {
  const companyId = await ensureCompanyScope(ctx);
  if (input.expectedCompanyId && input.expectedCompanyId !== companyId) {
    throw new AppError({
      statusCode: 409,
      code: "CONFLICT",
      message: "Active company context changed. Refresh before creating a task.",
    });
  }
  const resolvedPlantId = validateTaskPlantOption(ctx, input.plantId);

  return runWorkspaceTx(
    pool,
    ctx,
    async ({ client }) => {
      const prefs = await getOrInitPreferencesInTx(client, {
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        defaultTimezone: ctx.session.tenantTimezone,
      });
      const localToday = getLocalTodayIso(prefs.timezone);

      const inserted = await client.query<{ id: string }>(
        `INSERT INTO workspace.tasks (
          tenant_id, company_id, plant_id, created_by, owner_user_id,
          title, description, priority, status, category, labels,
          start_date, due_date, due_at, reminder_at
        ) VALUES ($1, $2, $3, $4, $4, $5, $6, $7, $8, $9, $10::text[], $11, $12, $13, $14)
        RETURNING id`,
        [
          ctx.tenantId,
          companyId,
          resolvedPlantId,
          ctx.userId,
          input.title,
          input.description ?? null,
          input.priority,
          input.status,
          input.category,
          input.labels,
          input.startDate ?? null,
          input.dueDate ?? null,
          input.dueAt ?? null,
          input.reminderAt ?? null,
        ],
      );
      const taskId = inserted.rows[0]!.id;

      await client.query(
        `INSERT INTO workspace.task_history (
          tenant_id, company_id, task_id, actor_user_id, action, from_status, to_status, safe_change_summary
        ) VALUES ($1, $2, $3, $4, 'CREATED', NULL, $5, $6::jsonb)`,
        [
          ctx.tenantId,
          companyId,
          taskId,
          ctx.userId,
          input.status,
          JSON.stringify({ priority: input.priority, dueDate: input.dueDate ?? null }),
        ],
      );

      await syncTaskReminderInTx(client, {
        tenantId: ctx.tenantId,
        companyId,
        userId: ctx.userId,
        taskId,
        version: 1,
        status: input.status,
        archivedAt: null,
        reminderAt: input.reminderAt ? new Date(input.reminderAt) : null,
      });

      await recordAuditEvent(client, {
        scope: "TENANT",
        tenantId: ctx.tenantId,
        companyId,
        actorUserId: ctx.userId,
        actorType: "TENANT_USER",
        eventType: "WORKSPACE_TASK_CREATED",
        entityType: "task",
        entityId: taskId,
        requestId,
        outcome: "success",
        safeMetadata: { priority: input.priority, status: input.status },
      });

      const full = await fetchSingleTaskInTx(client, {
        tenantId: ctx.tenantId,
        companyId,
        userId: ctx.userId,
        taskId,
        localToday,
      });
      return mapTaskRow(full!);
    },
    { scopeLevel: "COMPANY" },
  );
}

async function fetchSingleTaskInTx(
  client: PoolClient,
  params: {
    tenantId: string;
    companyId: string;
    userId: string;
    taskId: string;
    localToday: string;
  },
): Promise<RawTaskRow | null> {
  const res = await client.query<RawTaskRow>(
    `SELECT
       wt.id, wt.tenant_id, wt.company_id, wt.plant_id, p.name AS plant_name,
       wt.owner_user_id, wt.title, wt.description, wt.priority, wt.status,
       wt.category, wt.labels, wt.start_date::text AS start_date, wt.due_date::text AS due_date,
       wt.due_at, wt.reminder_at, wt.completed_at, wt.cancelled_at, wt.archived_at,
       (
         wt.status IN ('TODO', 'IN_PROGRESS')
         AND wt.archived_at IS NULL
         AND (
           (wt.due_at IS NOT NULL AND wt.due_at < now())
           OR (wt.due_at IS NULL AND wt.due_date IS NOT NULL AND wt.due_date < $5::date)
         )
       ) AS is_overdue,
       wt.created_at, wt.updated_at, wt.version
     FROM workspace.tasks wt
     LEFT JOIN core.plants p ON p.tenant_id = wt.tenant_id AND p.company_id = wt.company_id AND p.id = wt.plant_id
     WHERE wt.id = $1 AND wt.tenant_id = $2 AND wt.company_id = $3 AND wt.owner_user_id = $4
     LIMIT 1`,
    [params.taskId, params.tenantId, params.companyId, params.userId, params.localToday],
  );
  return res.rows[0] ?? null;
}

export async function getWorkspaceTaskById(
  pool: Pool,
  ctx: TenantWorkspaceRequestContext,
  taskId: string,
): Promise<WorkspaceTaskItem> {
  const companyId = await ensureCompanyScope(ctx);
  return runWorkspaceTx(
    pool,
    ctx,
    async ({ client }) => {
      const prefs = await getOrInitPreferencesInTx(client, {
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        defaultTimezone: ctx.session.tenantTimezone,
      });
      const row = await fetchSingleTaskInTx(client, {
        tenantId: ctx.tenantId,
        companyId,
        userId: ctx.userId,
        taskId,
        localToday: getLocalTodayIso(prefs.timezone),
      });
      if (!row) {
        throw new AppError({
          statusCode: 404,
          code: "NOT_FOUND",
          message: "Personal task was not found.",
        });
      }
      return mapTaskRow(row);
    },
    { scopeLevel: "COMPANY", ignorePlantFilter: true },
  );
}

export async function updateWorkspaceTask(
  pool: Pool,
  ctx: TenantWorkspaceRequestContext,
  taskId: string,
  input: z.infer<typeof updateTaskSchema>,
  requestId: string,
): Promise<WorkspaceTaskItem> {
  const companyId = await ensureCompanyScope(ctx);
  const resolvedPlantId =
    input.plantId !== undefined ? validateTaskPlantOption(ctx, input.plantId) : undefined;

  return runWorkspaceTx(
    pool,
    ctx,
    async ({ client }) => {
      const prefs = await getOrInitPreferencesInTx(client, {
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        defaultTimezone: ctx.session.tenantTimezone,
      });
      const localToday = getLocalTodayIso(prefs.timezone);

      const existing = await fetchSingleTaskInTx(client, {
        tenantId: ctx.tenantId,
        companyId,
        userId: ctx.userId,
        taskId,
        localToday,
      });
      if (!existing) {
        throw new AppError({
          statusCode: 404,
          code: "NOT_FOUND",
          message: "Personal task was not found.",
        });
      }
      if (existing.version !== input.expectedVersion) {
        throw new AppError({
          statusCode: 409,
          code: "CONFLICT",
          message: "This task was modified concurrently. Refresh to see the latest changes.",
        });
      }

      const nextStatus = input.status ?? existing.status;
      const nextStartDate = input.startDate !== undefined ? input.startDate : existing.start_date;
      const nextDueDate = input.dueDate !== undefined ? input.dueDate : existing.due_date;
      const nextDueAt =
        input.dueAt !== undefined ? (input.dueAt ? new Date(input.dueAt) : null) : existing.due_at;
      const nextReminderAt =
        input.reminderAt !== undefined
          ? input.reminderAt
            ? new Date(input.reminderAt)
            : null
          : existing.reminder_at;

      if (nextStartDate && nextDueDate && nextDueDate < nextStartDate) {
        throw new AppError({
          statusCode: 400,
          code: "VALIDATION_ERROR",
          message: "Due date cannot precede start date.",
        });
      }
      if (nextDueAt && !nextDueDate) {
        throw new AppError({
          statusCode: 400,
          code: "VALIDATION_ERROR",
          message: "Due date is required when due time is specified.",
        });
      }
      if (nextReminderAt && nextDueAt && nextReminderAt.getTime() > nextDueAt.getTime()) {
        throw new AppError({
          statusCode: 400,
          code: "VALIDATION_ERROR",
          message: "Reminder time cannot occur after the task due time.",
        });
      }

      const nextCompletedAt =
        nextStatus === "COMPLETED" ? (existing.completed_at ?? new Date()) : null;
      const nextCancelledAt =
        nextStatus === "CANCELLED" ? (existing.cancelled_at ?? new Date()) : null;

      const updated = await client.query<{ version: number; archived_at: Date | null }>(
        `UPDATE workspace.tasks
         SET title = $1,
             description = $2,
             priority = $3,
             status = $4,
             category = $5,
             labels = $6::text[],
             plant_id = $7,
             start_date = $8,
             due_date = $9,
             due_at = $10,
             reminder_at = $11,
             completed_at = $12,
             cancelled_at = $13,
             updated_at = now(),
             version = version + 1
         WHERE id = $14 AND tenant_id = $15 AND company_id = $16 AND owner_user_id = $17 AND version = $18
         RETURNING version, archived_at`,
        [
          input.title ?? existing.title,
          input.description !== undefined ? input.description : existing.description,
          input.priority ?? existing.priority,
          nextStatus,
          input.category ?? existing.category,
          input.labels ?? existing.labels,
          resolvedPlantId !== undefined ? resolvedPlantId : existing.plant_id,
          nextStartDate,
          nextDueDate,
          nextDueAt ? nextDueAt.toISOString() : null,
          nextReminderAt ? nextReminderAt.toISOString() : null,
          nextCompletedAt ? nextCompletedAt.toISOString() : null,
          nextCancelledAt ? nextCancelledAt.toISOString() : null,
          taskId,
          ctx.tenantId,
          companyId,
          ctx.userId,
          input.expectedVersion,
        ],
      );
      if (!updated.rows[0]) {
        throw new AppError({
          statusCode: 409,
          code: "CONFLICT",
          message: "Task was updated concurrently.",
        });
      }

      const nextVersion = updated.rows[0].version;
      const action =
        nextStatus !== existing.status
          ? nextStatus === "COMPLETED"
            ? "COMPLETED"
            : nextStatus === "CANCELLED"
              ? "CANCELLED"
              : existing.status === "COMPLETED" || existing.status === "CANCELLED"
                ? "REOPENED"
                : "STATUS_CHANGED"
          : "UPDATED";

      await client.query(
        `INSERT INTO workspace.task_history (
          tenant_id, company_id, task_id, actor_user_id, action, from_status, to_status, safe_change_summary
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)`,
        [
          ctx.tenantId,
          companyId,
          taskId,
          ctx.userId,
          action,
          existing.status,
          nextStatus,
          JSON.stringify({ priority: input.priority ?? existing.priority }),
        ],
      );

      await syncTaskReminderInTx(client, {
        tenantId: ctx.tenantId,
        companyId,
        userId: ctx.userId,
        taskId,
        version: nextVersion,
        status: nextStatus,
        archivedAt: updated.rows[0].archived_at,
        reminderAt: nextReminderAt,
      });

      await recordAuditEvent(client, {
        scope: "TENANT",
        tenantId: ctx.tenantId,
        companyId,
        actorUserId: ctx.userId,
        actorType: "TENANT_USER",
        eventType:
          nextStatus !== existing.status
            ? "WORKSPACE_TASK_STATUS_CHANGED"
            : "WORKSPACE_TASK_UPDATED",
        entityType: "task",
        entityId: taskId,
        requestId,
        outcome: "success",
        safeMetadata: { fromStatus: existing.status, toStatus: nextStatus },
      });

      const reloaded = await fetchSingleTaskInTx(client, {
        tenantId: ctx.tenantId,
        companyId,
        userId: ctx.userId,
        taskId,
        localToday,
      });
      return mapTaskRow(reloaded!);
    },
    { scopeLevel: "COMPANY", ignorePlantFilter: true },
  );
}

export async function transitionWorkspaceTaskAction(
  pool: Pool,
  ctx: TenantWorkspaceRequestContext,
  taskId: string,
  action: "complete" | "reopen" | "cancel" | "archive",
  expectedVersion: number | undefined,
  requestId: string,
): Promise<WorkspaceTaskItem> {
  const companyId = await ensureCompanyScope(ctx);

  return runWorkspaceTx(
    pool,
    ctx,
    async ({ client }) => {
      const prefs = await getOrInitPreferencesInTx(client, {
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        defaultTimezone: ctx.session.tenantTimezone,
      });
      const localToday = getLocalTodayIso(prefs.timezone);
      const existing = await fetchSingleTaskInTx(client, {
        tenantId: ctx.tenantId,
        companyId,
        userId: ctx.userId,
        taskId,
        localToday,
      });
      if (!existing) {
        throw new AppError({
          statusCode: 404,
          code: "NOT_FOUND",
          message: "Personal task was not found.",
        });
      }
      if (expectedVersion !== undefined && existing.version !== expectedVersion) {
        throw new AppError({
          statusCode: 409,
          code: "CONFLICT",
          message: "This task changed in another view. Refresh before performing that action.",
        });
      }

      let nextStatus: WorkspaceTaskStatus = existing.status;
      let nextCompletedAt: Date | null = existing.completed_at;
      let nextCancelledAt: Date | null = existing.cancelled_at;
      let nextArchivedAt: Date | null = existing.archived_at;
      let historyAction: WorkspaceTaskHistoryItem["action"] = "UPDATED";

      if (action === "complete") {
        nextStatus = "COMPLETED";
        nextCompletedAt = new Date();
        nextCancelledAt = null;
        historyAction = "COMPLETED";
      } else if (action === "reopen") {
        nextStatus = "TODO";
        nextCompletedAt = null;
        nextCancelledAt = null;
        nextArchivedAt = null;
        historyAction = "REOPENED";
      } else if (action === "cancel") {
        nextStatus = "CANCELLED";
        nextCancelledAt = new Date();
        nextCompletedAt = null;
        historyAction = "CANCELLED";
      } else if (action === "archive") {
        nextArchivedAt = new Date();
        historyAction = "ARCHIVED";
      }

      const updated = await client.query<{ version: number }>(
        `UPDATE workspace.tasks
         SET status = $1,
             completed_at = $2,
             cancelled_at = $3,
             archived_at = $4,
             updated_at = now(),
             version = version + 1
         WHERE id = $5 AND tenant_id = $6 AND company_id = $7 AND owner_user_id = $8 AND version = $9
         RETURNING version`,
        [
          nextStatus,
          nextCompletedAt ? nextCompletedAt.toISOString() : null,
          nextCancelledAt ? nextCancelledAt.toISOString() : null,
          nextArchivedAt ? nextArchivedAt.toISOString() : null,
          taskId,
          ctx.tenantId,
          companyId,
          ctx.userId,
          existing.version,
        ],
      );
      if (!updated.rows[0]) {
        throw new AppError({
          statusCode: 409,
          code: "CONFLICT",
          message: "Task was updated concurrently.",
        });
      }

      await client.query(
        `INSERT INTO workspace.task_history (
          tenant_id, company_id, task_id, actor_user_id, action, from_status, to_status, safe_change_summary
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)`,
        [
          ctx.tenantId,
          companyId,
          taskId,
          ctx.userId,
          historyAction,
          existing.status,
          nextStatus,
          JSON.stringify({ archived: nextArchivedAt !== null }),
        ],
      );

      await syncTaskReminderInTx(client, {
        tenantId: ctx.tenantId,
        companyId,
        userId: ctx.userId,
        taskId,
        version: updated.rows[0].version,
        status: nextStatus,
        archivedAt: nextArchivedAt,
        reminderAt: existing.reminder_at,
      });

      await recordAuditEvent(client, {
        scope: "TENANT",
        tenantId: ctx.tenantId,
        companyId,
        actorUserId: ctx.userId,
        actorType: "TENANT_USER",
        eventType:
          action === "archive" ? "WORKSPACE_TASK_ARCHIVED" : "WORKSPACE_TASK_STATUS_CHANGED",
        entityType: "task",
        entityId: taskId,
        requestId,
        outcome: "success",
        safeMetadata: { action: historyAction, fromStatus: existing.status, toStatus: nextStatus },
      });

      const reloaded = await fetchSingleTaskInTx(client, {
        tenantId: ctx.tenantId,
        companyId,
        userId: ctx.userId,
        taskId,
        localToday,
      });
      return mapTaskRow(reloaded!);
    },
    { scopeLevel: "COMPANY", ignorePlantFilter: true },
  );
}

export async function getWorkspaceTaskHistory(
  pool: Pool,
  ctx: TenantWorkspaceRequestContext,
  taskId: string,
): Promise<WorkspaceTaskHistoryItem[]> {
  const companyId = await ensureCompanyScope(ctx);
  return runWorkspaceTx(
    pool,
    ctx,
    async ({ client }) => {
      const check = await client.query<{ id: string }>(
        `SELECT id FROM workspace.tasks
         WHERE id = $1 AND tenant_id = $2 AND company_id = $3 AND owner_user_id = $4
         LIMIT 1`,
        [taskId, ctx.tenantId, companyId, ctx.userId],
      );
      if (!check.rows[0]) {
        throw new AppError({
          statusCode: 404,
          code: "NOT_FOUND",
          message: "Personal task was not found.",
        });
      }

      const rows = (
        await client.query<{
          id: string;
          task_id: string;
          actor_user_id: string;
          actor_name: string;
          action: WorkspaceTaskHistoryItem["action"];
          from_status: string | null;
          to_status: string | null;
          safe_change_summary: Record<string, unknown>;
          created_at: Date;
        }>(
          `SELECT th.id, th.task_id, th.actor_user_id, u.display_name AS actor_name,
                  th.action, th.from_status, th.to_status, th.safe_change_summary, th.created_at
           FROM workspace.task_history th
           INNER JOIN identity.users u ON u.id = th.actor_user_id
           WHERE th.tenant_id = $1 AND th.company_id = $2 AND th.task_id = $3
           ORDER BY th.created_at DESC`,
          [ctx.tenantId, companyId, taskId],
        )
      ).rows;

      return rows.map((r) => ({
        id: r.id,
        taskId: r.task_id,
        actorUserId: r.actor_user_id,
        actorName: r.actor_name,
        action: r.action,
        fromStatus: r.from_status,
        toStatus: r.to_status,
        safeChangeSummary: r.safe_change_summary ?? {},
        createdAt: new Date(r.created_at).toISOString(),
      }));
    },
    { scopeLevel: "COMPANY", ignorePlantFilter: true },
  );
}
