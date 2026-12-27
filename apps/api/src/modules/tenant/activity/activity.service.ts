import type { PaginatedResult, WorkspaceActivityItem } from "@plantivo/contracts";
import type { workspaceActivityQuerySchema, z } from "@plantivo/validation";
import type { Pool } from "pg";

import { runWorkspaceTx, type TenantWorkspaceRequestContext } from "../shared/workspace-guard.js";

const EVENT_TITLES: Record<string, string> = {
  AUTH_LOGIN_SUCCESS: "Signed in to workspace",
  AUTH_COMPANY_SELECTED: "Selected active company",
  AUTH_COMPANY_SWITCHED: "Switched active company",
  AUTH_PASSWORD_CHANGED: "Updated account password",
  AUTH_MFA_ENROLLED: "Enrolled TOTP authenticator",
  AUTH_MFA_DISABLED: "Disabled TOTP authenticator",
  AUTH_MFA_REPLACED: "Replaced authenticator key",
  WORKSPACE_PLANT_SELECTED: "Changed plant context",
  WORKSPACE_PREFERENCES_UPDATED: "Updated personal preferences",
  WORKSPACE_PREFERENCES_RESET: "Reset workspace preferences",
  WORKSPACE_DASHBOARD_LAYOUT_UPDATED: "Customized dashboard layout",
  WORKSPACE_TASK_CREATED: "Created personal task",
  WORKSPACE_TASK_UPDATED: "Updated personal task",
  WORKSPACE_TASK_STATUS_CHANGED: "Changed personal task status",
  WORKSPACE_TASK_ARCHIVED: "Archived personal task",
  WORKSPACE_EVENT_CREATED: "Scheduled calendar event",
  WORKSPACE_EVENT_UPDATED: "Updated calendar event",
  WORKSPACE_EVENT_CANCELLED: "Cancelled calendar event",
  WORKSPACE_NOTE_CREATED: "Created personal note",
  WORKSPACE_NOTE_UPDATED: "Updated personal note",
  WORKSPACE_NOTE_ARCHIVED: "Archived personal note",
  WORKSPACE_FAVORITES_UPDATED: "Updated workspace favorites",
  WORKSPACE_PROFILE_UPDATED: "Updated profile details",
  WORKSPACE_PROFILE_PHOTO_UPDATED: "Updated profile photograph",
  WORKSPACE_PROFILE_PHOTO_REMOVED: "Removed profile photograph",
};

const SENSITIVE_META_PATTERN = /(token|secret|hash|password|cookie|key|email|ip)/i;

function sanitizeActivityMetadata(
  raw: Record<string, unknown> | null | undefined,
): Record<string, unknown> {
  if (!raw || typeof raw !== "object") return {};
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (SENSITIVE_META_PATTERN.test(k)) continue;
    if (typeof v === "string" && v.length > 80) continue;
    out[k] = v;
  }
  return out;
}

export async function listPersonalWorkspaceActivity(
  pool: Pool,
  ctx: TenantWorkspaceRequestContext,
  query: z.infer<typeof workspaceActivityQuerySchema>,
): Promise<PaginatedResult<WorkspaceActivityItem>> {
  return runWorkspaceTx(
    pool,
    ctx,
    async ({ client }) => {
      const conditions: string[] = [];
      const values: unknown[] = [ctx.tenantId, ctx.userId, ctx.companyId];

      if (query.type === "AUTH") {
        conditions.push("event_type LIKE 'AUTH_%'");
      } else if (query.type === "TASK") {
        conditions.push("event_type LIKE 'WORKSPACE_TASK_%'");
      } else if (query.type === "CALENDAR") {
        conditions.push("event_type LIKE 'WORKSPACE_EVENT_%'");
      } else if (query.type === "NOTES") {
        conditions.push("event_type LIKE 'WORKSPACE_NOTE_%'");
      } else if (query.type === "PROFILE") {
        conditions.push(
          "(event_type LIKE 'WORKSPACE_PROFILE_%' OR event_type LIKE 'WORKSPACE_PREFERENCES_%')",
        );
      } else if (query.type === "CONTEXT") {
        conditions.push(
          "(event_type LIKE '%COMPANY%' OR event_type LIKE '%PLANT%' OR event_type LIKE '%DASHBOARD%' OR event_type LIKE '%FAVORITES%')",
        );
      }

      if (query.from) {
        values.push(query.from.length === 10 ? `${query.from}T00:00:00.000Z` : query.from);
        conditions.push(`created_at >= $${values.length}::timestamptz`);
      }
      if (query.to) {
        values.push(query.to.length === 10 ? `${query.to}T23:59:59.999Z` : query.to);
        conditions.push(`created_at <= $${values.length}::timestamptz`);
      }

      const outerWhere = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

      const unionSql = `
        SELECT
          tal.id,
          'AUDIT'::text AS source,
          tal.event_type,
          tal.entity_type,
          tal.entity_id,
          tal.outcome,
          tal.safe_metadata,
          tal.created_at
        FROM audit.tenant_audit_logs tal
        WHERE tal.tenant_id = $1
          AND tal.actor_user_id = $2
          AND (tal.company_id IS NULL OR tal.company_id = $3)
        UNION ALL
        SELECT
          se.id,
          'SECURITY'::text AS source,
          se.event_type,
          'security_event'::text AS entity_type,
          se.id::text AS entity_id,
          se.severity AS outcome,
          se.safe_metadata,
          se.created_at
        FROM identity.security_events se
        WHERE se.authentication_realm = 'TENANT'
          AND se.tenant_id = $1
          AND se.user_id = $2
          AND (se.company_id IS NULL OR se.company_id = $3)
      `;

      const countRes = await client.query<{ total: string }>(
        `SELECT count(*)::text AS total FROM (${unionSql}) combined ${outerWhere}`,
        values,
      );
      const total = Number(countRes.rows[0]?.total ?? "0");
      const totalPages = Math.max(1, Math.ceil(total / query.pageSize));
      const offset = (query.page - 1) * query.pageSize;

      const listRes = await client.query<{
        id: string;
        source: "AUDIT" | "SECURITY";
        event_type: string;
        entity_type: string;
        entity_id: string;
        outcome: string;
        safe_metadata: Record<string, unknown>;
        created_at: Date;
      }>(
        `SELECT * FROM (${unionSql}) combined ${outerWhere}
         ORDER BY created_at DESC
         LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
        [...values, query.pageSize, offset],
      );

      return {
        items: listRes.rows.map((r) => ({
          id: r.id,
          source: r.source,
          eventType: r.event_type,
          title: EVENT_TITLES[r.event_type] ?? r.event_type.replace(/_/g, " ").toLowerCase(),
          entityType: r.entity_type,
          entityId: r.entity_id,
          outcome: r.outcome,
          safeMetadata: sanitizeActivityMetadata(r.safe_metadata),
          createdAt: new Date(r.created_at).toISOString(),
        })),
        total,
        page: query.page,
        pageSize: query.pageSize,
        totalPages,
      };
    },
    { scopeLevel: "COMPANY", ignorePlantFilter: true },
  );
}
