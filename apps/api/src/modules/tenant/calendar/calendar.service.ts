import type {
  WorkspaceCalendarEventItem,
  WorkspaceCalendarEventStatus,
  WorkspaceCalendarEventType,
} from "@plantivo/contracts";
import { recordAuditEvent } from "@plantivo/database";
import type {
  calendarQuerySchema,
  createCalendarEventSchema,
  updateCalendarEventSchema,
  z,
} from "@plantivo/validation";
import type { Pool, PoolClient } from "pg";

import { AppError } from "../../../common/errors.js";
import {
  ensureCompanyScope,
  runWorkspaceTx,
  type TenantWorkspaceRequestContext,
} from "../shared/workspace-guard.js";

interface RawEventRow {
  id: string;
  tenant_id: string;
  company_id: string;
  plant_id: string | null;
  plant_name: string | null;
  owner_user_id: string;
  title: string;
  description: string | null;
  event_type: WorkspaceCalendarEventType;
  starts_at: Date | null;
  ends_at: Date | null;
  all_day: boolean;
  start_date: string | null;
  end_date: string | null;
  timezone: string;
  location: string | null;
  color: string;
  status: WorkspaceCalendarEventStatus;
  reminder_at: Date | null;
  cancelled_at: Date | null;
  created_at: Date;
  updated_at: Date;
  version: number;
}

function mapEventRow(r: RawEventRow): WorkspaceCalendarEventItem {
  return {
    id: r.id,
    tenantId: r.tenant_id,
    companyId: r.company_id,
    plantId: r.plant_id,
    plantName: r.plant_name,
    ownerUserId: r.owner_user_id,
    title: r.title,
    description: r.description,
    eventType: r.event_type,
    startsAt: r.starts_at ? new Date(r.starts_at).toISOString() : null,
    endsAt: r.ends_at ? new Date(r.ends_at).toISOString() : null,
    allDay: r.all_day,
    startDate: r.start_date,
    endDate: r.end_date,
    timezone: r.timezone,
    location: r.location,
    color: r.color,
    status: r.status,
    reminderAt: r.reminder_at ? new Date(r.reminder_at).toISOString() : null,
    cancelledAt: r.cancelled_at ? new Date(r.cancelled_at).toISOString() : null,
    createdAt: new Date(r.created_at).toISOString(),
    updatedAt: new Date(r.updated_at).toISOString(),
    version: r.version,
  };
}

async function syncEventReminderInTx(
  client: PoolClient,
  params: {
    tenantId: string;
    companyId: string;
    userId: string;
    eventId: string;
    version: number;
    status: WorkspaceCalendarEventStatus;
    reminderAt: Date | null;
  },
): Promise<void> {
  await client.query(
    `UPDATE workspace.reminders
     SET status = 'CANCELLED', updated_at = now()
     WHERE tenant_id = $1 AND company_id = $2 AND calendar_event_id = $3 AND status = 'PENDING'`,
    [params.tenantId, params.companyId, params.eventId],
  );

  if (params.reminderAt && params.status === "SCHEDULED") {
    await client.query(
      `INSERT INTO workspace.reminders (
        tenant_id, company_id, recipient_user_id, calendar_event_id, scheduled_at, status, deduplication_key
      ) VALUES ($1, $2, $3, $4, $5, 'PENDING', $6)
      ON CONFLICT (tenant_id, deduplication_key) DO NOTHING`,
      [
        params.tenantId,
        params.companyId,
        params.userId,
        params.eventId,
        params.reminderAt.toISOString(),
        `event:${params.eventId}:v${params.version}`,
      ],
    );
  }
}

export async function listWorkspaceCalendarEvents(
  pool: Pool,
  ctx: TenantWorkspaceRequestContext,
  query: z.infer<typeof calendarQuerySchema>,
): Promise<WorkspaceCalendarEventItem[]> {
  const companyId = await ensureCompanyScope(ctx);

  return runWorkspaceTx(
    pool,
    ctx,
    async ({ client }) => {
      const conditions: string[] = [
        "ce.tenant_id = $1",
        "ce.company_id = $2",
        "ce.owner_user_id = $3",
      ];
      const values: unknown[] = [ctx.tenantId, companyId, ctx.userId];

      if (!query.includeCancelled) {
        conditions.push("ce.status = 'SCHEDULED'");
      }

      if (query.from) {
        const fromIso = query.from.length === 10 ? `${query.from}T00:00:00.000Z` : query.from;
        const fromDate = query.from.slice(0, 10);
        values.push(fromIso, fromDate);
        conditions.push(
          `((ce.all_day = false AND ce.ends_at >= $${values.length - 1}::timestamptz) OR (ce.all_day = true AND ce.end_date >= $${values.length}::date))`,
        );
      }

      if (query.to) {
        const toIso = query.to.length === 10 ? `${query.to}T23:59:59.999Z` : query.to;
        const toDate = query.to.slice(0, 10);
        values.push(toIso, toDate);
        conditions.push(
          `((ce.all_day = false AND ce.starts_at <= $${values.length - 1}::timestamptz) OR (ce.all_day = true AND ce.start_date <= $${values.length}::date))`,
        );
      }

      const res = await client.query<RawEventRow>(
        `SELECT
           ce.id, ce.tenant_id, ce.company_id, ce.plant_id, p.name AS plant_name,
           ce.owner_user_id, ce.title, ce.description, ce.event_type,
           ce.starts_at, ce.ends_at, ce.all_day, ce.start_date::text AS start_date,
           ce.end_date::text AS end_date, ce.timezone, ce.location, ce.color,
           ce.status, ce.reminder_at, ce.cancelled_at, ce.created_at, ce.updated_at, ce.version
         FROM workspace.calendar_events ce
         LEFT JOIN core.plants p ON p.tenant_id = ce.tenant_id AND p.company_id = ce.company_id AND p.id = ce.plant_id
         WHERE ${conditions.join(" AND ")}
         ORDER BY COALESCE(ce.starts_at, ce.start_date::timestamptz) ASC
         LIMIT 250`,
        values,
      );

      return res.rows.map(mapEventRow);
    },
    { scopeLevel: "COMPANY" },
  );
}

export async function createWorkspaceCalendarEvent(
  pool: Pool,
  ctx: TenantWorkspaceRequestContext,
  input: z.infer<typeof createCalendarEventSchema>,
  requestId: string,
): Promise<WorkspaceCalendarEventItem> {
  const companyId = await ensureCompanyScope(ctx);
  if (input.expectedCompanyId && input.expectedCompanyId !== companyId) {
    throw new AppError({
      statusCode: 409,
      code: "CONFLICT",
      message: "Active company changed before saving calendar event.",
    });
  }

  let resolvedPlantId: string | null = ctx.plantId ?? null;
  if (input.plantId !== undefined) {
    if (input.plantId === null) {
      resolvedPlantId = null;
    } else if (ctx.session.availablePlants.some((p) => p.plantId === input.plantId)) {
      resolvedPlantId = input.plantId;
    } else {
      throw new AppError({
        statusCode: 403,
        code: "UNAUTHORIZED",
        message: "You are not authorized for the specified event plant.",
      });
    }
  }

  return runWorkspaceTx(
    pool,
    ctx,
    async ({ client }) => {
      const inserted = await client.query<{ id: string }>(
        `INSERT INTO workspace.calendar_events (
          tenant_id, company_id, plant_id, owner_user_id, title, description,
          event_type, starts_at, ends_at, all_day, start_date, end_date,
          timezone, location, color, reminder_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
        RETURNING id`,
        [
          ctx.tenantId,
          companyId,
          resolvedPlantId,
          ctx.userId,
          input.title,
          input.description ?? null,
          input.eventType,
          input.allDay ? null : input.startsAt!,
          input.allDay ? null : input.endsAt!,
          input.allDay,
          input.allDay ? input.startDate! : null,
          input.allDay ? input.endDate! : null,
          input.timezone,
          input.location ?? null,
          input.color,
          input.reminderAt ?? null,
        ],
      );
      const eventId = inserted.rows[0]!.id;

      await syncEventReminderInTx(client, {
        tenantId: ctx.tenantId,
        companyId,
        userId: ctx.userId,
        eventId,
        version: 1,
        status: "SCHEDULED",
        reminderAt: input.reminderAt ? new Date(input.reminderAt) : null,
      });

      await recordAuditEvent(client, {
        scope: "TENANT",
        tenantId: ctx.tenantId,
        companyId,
        actorUserId: ctx.userId,
        actorType: "TENANT_USER",
        eventType: "WORKSPACE_EVENT_CREATED",
        entityType: "calendar_event",
        entityId: eventId,
        requestId,
        outcome: "success",
        safeMetadata: { eventType: input.eventType, allDay: input.allDay },
      });

      const full = await fetchSingleEventInTx(client, {
        tenantId: ctx.tenantId,
        companyId,
        userId: ctx.userId,
        eventId,
      });
      return mapEventRow(full!);
    },
    { scopeLevel: "COMPANY" },
  );
}

async function fetchSingleEventInTx(
  client: PoolClient,
  params: { tenantId: string; companyId: string; userId: string; eventId: string },
): Promise<RawEventRow | null> {
  const res = await client.query<RawEventRow>(
    `SELECT
       ce.id, ce.tenant_id, ce.company_id, ce.plant_id, p.name AS plant_name,
       ce.owner_user_id, ce.title, ce.description, ce.event_type,
       ce.starts_at, ce.ends_at, ce.all_day, ce.start_date::text AS start_date,
       ce.end_date::text AS end_date, ce.timezone, ce.location, ce.color,
       ce.status, ce.reminder_at, ce.cancelled_at, ce.created_at, ce.updated_at, ce.version
     FROM workspace.calendar_events ce
     LEFT JOIN core.plants p ON p.tenant_id = ce.tenant_id AND p.company_id = ce.company_id AND p.id = ce.plant_id
     WHERE ce.id = $1 AND ce.tenant_id = $2 AND ce.company_id = $3 AND ce.owner_user_id = $4
     LIMIT 1`,
    [params.eventId, params.tenantId, params.companyId, params.userId],
  );
  return res.rows[0] ?? null;
}

export async function getWorkspaceCalendarEventById(
  pool: Pool,
  ctx: TenantWorkspaceRequestContext,
  eventId: string,
): Promise<WorkspaceCalendarEventItem> {
  const companyId = await ensureCompanyScope(ctx);
  return runWorkspaceTx(
    pool,
    ctx,
    async ({ client }) => {
      const row = await fetchSingleEventInTx(client, {
        tenantId: ctx.tenantId,
        companyId,
        userId: ctx.userId,
        eventId,
      });
      if (!row) {
        throw new AppError({
          statusCode: 404,
          code: "NOT_FOUND",
          message: "Calendar event was not found.",
        });
      }
      return mapEventRow(row);
    },
    { scopeLevel: "COMPANY", ignorePlantFilter: true },
  );
}

export async function updateWorkspaceCalendarEvent(
  pool: Pool,
  ctx: TenantWorkspaceRequestContext,
  eventId: string,
  input: z.infer<typeof updateCalendarEventSchema>,
  requestId: string,
): Promise<WorkspaceCalendarEventItem> {
  const companyId = await ensureCompanyScope(ctx);

  return runWorkspaceTx(
    pool,
    ctx,
    async ({ client }) => {
      const existing = await fetchSingleEventInTx(client, {
        tenantId: ctx.tenantId,
        companyId,
        userId: ctx.userId,
        eventId,
      });
      if (!existing) {
        throw new AppError({
          statusCode: 404,
          code: "NOT_FOUND",
          message: "Calendar event was not found.",
        });
      }
      if (existing.version !== input.expectedVersion) {
        throw new AppError({
          statusCode: 409,
          code: "CONFLICT",
          message: "Calendar event changed in another view. Refresh before saving.",
        });
      }

      const nextAllDay = input.allDay ?? existing.all_day;
      const nextStartsAt = nextAllDay
        ? null
        : input.startsAt !== undefined
          ? input.startsAt
            ? new Date(input.startsAt)
            : null
          : existing.starts_at;
      const nextEndsAt = nextAllDay
        ? null
        : input.endsAt !== undefined
          ? input.endsAt
            ? new Date(input.endsAt)
            : null
          : existing.ends_at;
      const nextStartDate = !nextAllDay
        ? null
        : input.startDate !== undefined
          ? input.startDate
          : existing.start_date;
      const nextEndDate = !nextAllDay
        ? null
        : input.endDate !== undefined
          ? input.endDate
          : existing.end_date;
      const nextReminderAt =
        input.reminderAt !== undefined
          ? input.reminderAt
            ? new Date(input.reminderAt)
            : null
          : existing.reminder_at;

      if (nextAllDay) {
        if (!nextStartDate || !nextEndDate || nextEndDate < nextStartDate) {
          throw new AppError({
            statusCode: 400,
            code: "VALIDATION_ERROR",
            message: "All-day events require a valid date range where end date >= start date.",
          });
        }
      } else {
        if (!nextStartsAt || !nextEndsAt || nextEndsAt.getTime() < nextStartsAt.getTime()) {
          throw new AppError({
            statusCode: 400,
            code: "VALIDATION_ERROR",
            message: "Timed events require start and end timestamps with end >= start.",
          });
        }
        if (nextReminderAt && nextReminderAt.getTime() > nextStartsAt.getTime()) {
          throw new AppError({
            statusCode: 400,
            code: "VALIDATION_ERROR",
            message: "Reminder cannot occur after event start time.",
          });
        }
      }

      const updated = await client.query<{ version: number }>(
        `UPDATE workspace.calendar_events
         SET title = $1,
             description = $2,
             event_type = $3,
             all_day = $4,
             starts_at = $5,
             ends_at = $6,
             start_date = $7,
             end_date = $8,
             timezone = $9,
             location = $10,
             color = $11,
             reminder_at = $12,
             updated_at = now(),
             version = version + 1
         WHERE id = $13 AND tenant_id = $14 AND company_id = $15 AND owner_user_id = $16 AND version = $17
         RETURNING version`,
        [
          input.title ?? existing.title,
          input.description !== undefined ? input.description : existing.description,
          input.eventType ?? existing.event_type,
          nextAllDay,
          nextStartsAt ? nextStartsAt.toISOString() : null,
          nextEndsAt ? nextEndsAt.toISOString() : null,
          nextStartDate,
          nextEndDate,
          input.timezone ?? existing.timezone,
          input.location !== undefined ? input.location : existing.location,
          input.color ?? existing.color,
          nextReminderAt ? nextReminderAt.toISOString() : null,
          eventId,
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
          message: "Calendar event was modified concurrently.",
        });
      }

      await syncEventReminderInTx(client, {
        tenantId: ctx.tenantId,
        companyId,
        userId: ctx.userId,
        eventId,
        version: updated.rows[0].version,
        status: existing.status,
        reminderAt: nextReminderAt,
      });

      await recordAuditEvent(client, {
        scope: "TENANT",
        tenantId: ctx.tenantId,
        companyId,
        actorUserId: ctx.userId,
        actorType: "TENANT_USER",
        eventType: "WORKSPACE_EVENT_UPDATED",
        entityType: "calendar_event",
        entityId: eventId,
        requestId,
        outcome: "success",
      });

      const reloaded = await fetchSingleEventInTx(client, {
        tenantId: ctx.tenantId,
        companyId,
        userId: ctx.userId,
        eventId,
      });
      return mapEventRow(reloaded!);
    },
    { scopeLevel: "COMPANY", ignorePlantFilter: true },
  );
}

export async function cancelWorkspaceCalendarEvent(
  pool: Pool,
  ctx: TenantWorkspaceRequestContext,
  eventId: string,
  expectedVersion: number | undefined,
  requestId: string,
): Promise<WorkspaceCalendarEventItem> {
  const companyId = await ensureCompanyScope(ctx);

  return runWorkspaceTx(
    pool,
    ctx,
    async ({ client }) => {
      const existing = await fetchSingleEventInTx(client, {
        tenantId: ctx.tenantId,
        companyId,
        userId: ctx.userId,
        eventId,
      });
      if (!existing) {
        throw new AppError({
          statusCode: 404,
          code: "NOT_FOUND",
          message: "Calendar event was not found.",
        });
      }
      if (expectedVersion !== undefined && existing.version !== expectedVersion) {
        throw new AppError({
          statusCode: 409,
          code: "CONFLICT",
          message: "Calendar event changed concurrently.",
        });
      }

      const updated = await client.query<{ version: number }>(
        `UPDATE workspace.calendar_events
         SET status = 'CANCELLED',
             cancelled_at = COALESCE(cancelled_at, now()),
             updated_at = now(),
             version = version + 1
         WHERE id = $1 AND tenant_id = $2 AND company_id = $3 AND owner_user_id = $4 AND version = $5
         RETURNING version`,
        [eventId, ctx.tenantId, companyId, ctx.userId, existing.version],
      );
      if (!updated.rows[0]) {
        throw new AppError({
          statusCode: 409,
          code: "CONFLICT",
          message: "Calendar event was modified concurrently.",
        });
      }

      await syncEventReminderInTx(client, {
        tenantId: ctx.tenantId,
        companyId,
        userId: ctx.userId,
        eventId,
        version: updated.rows[0].version,
        status: "CANCELLED",
        reminderAt: null,
      });

      await recordAuditEvent(client, {
        scope: "TENANT",
        tenantId: ctx.tenantId,
        companyId,
        actorUserId: ctx.userId,
        actorType: "TENANT_USER",
        eventType: "WORKSPACE_EVENT_CANCELLED",
        entityType: "calendar_event",
        entityId: eventId,
        requestId,
        outcome: "success",
      });

      const reloaded = await fetchSingleEventInTx(client, {
        tenantId: ctx.tenantId,
        companyId,
        userId: ctx.userId,
        eventId,
      });
      return mapEventRow(reloaded!);
    },
    { scopeLevel: "COMPANY", ignorePlantFilter: true },
  );
}
