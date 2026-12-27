import type { WorkspaceNoteColor, WorkspacePersonalNoteItem } from "@plantivo/contracts";
import { recordAuditEvent } from "@plantivo/database";
import type { createNoteSchema, noteQuerySchema, updateNoteSchema, z } from "@plantivo/validation";
import type { Pool } from "pg";

import { AppError } from "../../../common/errors.js";
import {
  ensureCompanyScope,
  runWorkspaceTx,
  type TenantWorkspaceRequestContext,
} from "../shared/workspace-guard.js";

interface RawNoteRow {
  id: string;
  tenant_id: string;
  company_id: string;
  owner_user_id: string;
  title: string;
  content: string;
  color_label: WorkspaceNoteColor;
  pinned: boolean;
  archived_at: Date | null;
  created_at: Date;
  updated_at: Date;
  version: number;
}

function mapNoteRow(r: RawNoteRow): WorkspacePersonalNoteItem {
  return {
    id: r.id,
    tenantId: r.tenant_id,
    companyId: r.company_id,
    ownerUserId: r.owner_user_id,
    title: r.title,
    content: r.content,
    colorLabel: r.color_label,
    pinned: r.pinned,
    archivedAt: r.archived_at ? new Date(r.archived_at).toISOString() : null,
    createdAt: new Date(r.created_at).toISOString(),
    updatedAt: new Date(r.updated_at).toISOString(),
    version: r.version,
  };
}

export async function listWorkspaceNotes(
  pool: Pool,
  ctx: TenantWorkspaceRequestContext,
  query: z.infer<typeof noteQuerySchema>,
): Promise<WorkspacePersonalNoteItem[]> {
  const companyId = await ensureCompanyScope(ctx);
  return runWorkspaceTx(
    pool,
    ctx,
    async ({ client }) => {
      const term = query.search?.trim() ?? "";
      const rows = (
        await client.query<RawNoteRow>(
          `SELECT * FROM workspace.personal_notes
           WHERE tenant_id = $1 AND company_id = $2 AND owner_user_id = $3
             AND ($4::boolean = true OR archived_at IS NULL)
             AND ($5 = '' OR title ILIKE $6 OR content ILIKE $6)
           ORDER BY pinned DESC, updated_at DESC
           LIMIT 200`,
          [ctx.tenantId, companyId, ctx.userId, query.includeArchived, term, `%${term}%`],
        )
      ).rows;
      return rows.map(mapNoteRow);
    },
    { scopeLevel: "COMPANY", ignorePlantFilter: true },
  );
}

export async function createWorkspaceNote(
  pool: Pool,
  ctx: TenantWorkspaceRequestContext,
  input: z.infer<typeof createNoteSchema>,
  requestId: string,
): Promise<WorkspacePersonalNoteItem> {
  const companyId = await ensureCompanyScope(ctx);
  if (input.expectedCompanyId && input.expectedCompanyId !== companyId) {
    throw new AppError({
      statusCode: 409,
      code: "CONFLICT",
      message: "Active company context changed. Refresh before creating note.",
    });
  }

  return runWorkspaceTx(
    pool,
    ctx,
    async ({ client }) => {
      const inserted = await client.query<RawNoteRow>(
        `INSERT INTO workspace.personal_notes (
          tenant_id, company_id, owner_user_id, title, content, color_label, pinned
        ) VALUES ($1, $2, $3, $4, $5, $6, $7)
        RETURNING *`,
        [
          ctx.tenantId,
          companyId,
          ctx.userId,
          input.title,
          input.content ?? "",
          input.colorLabel,
          input.pinned,
        ],
      );
      const row = inserted.rows[0]!;

      await recordAuditEvent(client, {
        scope: "TENANT",
        tenantId: ctx.tenantId,
        companyId,
        actorUserId: ctx.userId,
        actorType: "TENANT_USER",
        eventType: "WORKSPACE_NOTE_CREATED",
        entityType: "personal_note",
        entityId: row.id,
        requestId,
        outcome: "success",
        safeMetadata: { pinned: row.pinned },
      });

      return mapNoteRow(row);
    },
    { scopeLevel: "COMPANY", ignorePlantFilter: true },
  );
}

export async function getWorkspaceNoteById(
  pool: Pool,
  ctx: TenantWorkspaceRequestContext,
  noteId: string,
): Promise<WorkspacePersonalNoteItem> {
  const companyId = await ensureCompanyScope(ctx);
  return runWorkspaceTx(
    pool,
    ctx,
    async ({ client }) => {
      const res = await client.query<RawNoteRow>(
        `SELECT * FROM workspace.personal_notes
         WHERE id = $1 AND tenant_id = $2 AND company_id = $3 AND owner_user_id = $4
         LIMIT 1`,
        [noteId, ctx.tenantId, companyId, ctx.userId],
      );
      if (!res.rows[0]) {
        throw new AppError({
          statusCode: 404,
          code: "NOT_FOUND",
          message: "Personal note was not found.",
        });
      }
      return mapNoteRow(res.rows[0]);
    },
    { scopeLevel: "COMPANY", ignorePlantFilter: true },
  );
}

export async function updateWorkspaceNote(
  pool: Pool,
  ctx: TenantWorkspaceRequestContext,
  noteId: string,
  input: z.infer<typeof updateNoteSchema>,
  requestId: string,
): Promise<WorkspacePersonalNoteItem> {
  const companyId = await ensureCompanyScope(ctx);
  return runWorkspaceTx(
    pool,
    ctx,
    async ({ client }) => {
      const current = await client.query<RawNoteRow>(
        `SELECT * FROM workspace.personal_notes
         WHERE id = $1 AND tenant_id = $2 AND company_id = $3 AND owner_user_id = $4
         LIMIT 1`,
        [noteId, ctx.tenantId, companyId, ctx.userId],
      );
      const existing = current.rows[0];
      if (!existing) {
        throw new AppError({
          statusCode: 404,
          code: "NOT_FOUND",
          message: "Personal note was not found.",
        });
      }
      if (existing.version !== input.expectedVersion) {
        throw new AppError({
          statusCode: 409,
          code: "CONFLICT",
          message: "Note was modified in another view. Refresh before saving.",
        });
      }

      const updated = await client.query<RawNoteRow>(
        `UPDATE workspace.personal_notes
         SET title = $1,
             content = $2,
             color_label = $3,
             pinned = $4,
             updated_at = now(),
             version = version + 1
         WHERE id = $5 AND tenant_id = $6 AND company_id = $7 AND owner_user_id = $8 AND version = $9
         RETURNING *`,
        [
          input.title ?? existing.title,
          input.content !== undefined && input.content !== null ? input.content : existing.content,
          input.colorLabel ?? existing.color_label,
          input.pinned ?? existing.pinned,
          noteId,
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
          message: "Note was updated concurrently.",
        });
      }

      await recordAuditEvent(client, {
        scope: "TENANT",
        tenantId: ctx.tenantId,
        companyId,
        actorUserId: ctx.userId,
        actorType: "TENANT_USER",
        eventType: "WORKSPACE_NOTE_UPDATED",
        entityType: "personal_note",
        entityId: noteId,
        requestId,
        outcome: "success",
      });

      return mapNoteRow(updated.rows[0]);
    },
    { scopeLevel: "COMPANY", ignorePlantFilter: true },
  );
}

export async function archiveWorkspaceNote(
  pool: Pool,
  ctx: TenantWorkspaceRequestContext,
  noteId: string,
  expectedVersion: number | undefined,
  requestId: string,
): Promise<WorkspacePersonalNoteItem> {
  const companyId = await ensureCompanyScope(ctx);
  return runWorkspaceTx(
    pool,
    ctx,
    async ({ client }) => {
      const current = await client.query<RawNoteRow>(
        `SELECT * FROM workspace.personal_notes
         WHERE id = $1 AND tenant_id = $2 AND company_id = $3 AND owner_user_id = $4
         LIMIT 1`,
        [noteId, ctx.tenantId, companyId, ctx.userId],
      );
      const existing = current.rows[0];
      if (!existing) {
        throw new AppError({
          statusCode: 404,
          code: "NOT_FOUND",
          message: "Personal note was not found.",
        });
      }
      if (expectedVersion !== undefined && existing.version !== expectedVersion) {
        throw new AppError({
          statusCode: 409,
          code: "CONFLICT",
          message: "Note was modified concurrently.",
        });
      }

      const updated = await client.query<RawNoteRow>(
        `UPDATE workspace.personal_notes
         SET archived_at = COALESCE(archived_at, now()),
             pinned = false,
             updated_at = now(),
             version = version + 1
         WHERE id = $1 AND tenant_id = $2 AND company_id = $3 AND owner_user_id = $4
         RETURNING *`,
        [noteId, ctx.tenantId, companyId, ctx.userId],
      );

      await recordAuditEvent(client, {
        scope: "TENANT",
        tenantId: ctx.tenantId,
        companyId,
        actorUserId: ctx.userId,
        actorType: "TENANT_USER",
        eventType: "WORKSPACE_NOTE_ARCHIVED",
        entityType: "personal_note",
        entityId: noteId,
        requestId,
        outcome: "success",
      });

      return mapNoteRow(updated.rows[0]!);
    },
    { scopeLevel: "COMPANY", ignorePlantFilter: true },
  );
}
