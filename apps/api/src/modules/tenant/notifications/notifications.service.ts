import {
  WORKSPACE_NAVIGATION_REGISTRY,
  type NavigationRegistryEntry,
  type PaginatedResult,
  type WorkspaceNotificationCategory,
  type WorkspaceNotificationItem,
} from "@plantivo/contracts";
import type { notificationsQuerySchema, z } from "@plantivo/validation";
import type { Pool } from "pg";

import { AppError } from "../../../common/errors.js";
import {
  evaluateNavigationAccess,
  loadTenantEnabledFeatureFlagsInTx,
} from "../navigation/navigation.service.js";
import { runWorkspaceTx, type TenantWorkspaceRequestContext } from "../shared/workspace-guard.js";

const NAV_ENTRY_MAP = new Map<string, NavigationRegistryEntry>(
  WORKSPACE_NAVIGATION_REGISTRY.map((e) => [e.key, e]),
);

interface RawNotificationRow {
  id: string;
  category: WorkspaceNotificationCategory;
  severity: "info" | "warning" | "high" | "critical";
  title: string;
  safe_message: string;
  destination_key: string | null;
  resource_reference: string | null;
  read_at: Date | null;
  created_at: Date;
}

function resolveSafeDestinationRoute(params: {
  row: RawNotificationRow;
  ctx: TenantWorkspaceRequestContext;
  enabledFlags: Set<string>;
}): string | null {
  if (!params.row.destination_key) {
    return null;
  }
  const entry = NAV_ENTRY_MAP.get(params.row.destination_key);
  if (
    !entry ||
    !evaluateNavigationAccess({
      entry,
      ctx: params.ctx,
      enabledFeatureFlags: params.enabledFlags,
    })
  ) {
    return null;
  }
  if (
    params.row.resource_reference &&
    params.row.resource_reference.startsWith(entry.route) &&
    !/[<>]|javascript:/i.test(params.row.resource_reference)
  ) {
    return params.row.resource_reference;
  }
  return entry.route;
}

export async function listWorkspaceNotifications(
  pool: Pool,
  ctx: TenantWorkspaceRequestContext,
  query: z.infer<typeof notificationsQuerySchema>,
): Promise<PaginatedResult<WorkspaceNotificationItem>> {
  return runWorkspaceTx(
    pool,
    ctx,
    async ({ client }) => {
      const enabledFlags = await loadTenantEnabledFeatureFlagsInTx(client, ctx.tenantId);

      const conditions: string[] = [
        "n.tenant_id = $1",
        "n.recipient_user_id = $2",
        "(n.company_id IS NULL OR n.company_id = $3)",
      ];
      const values: unknown[] = [ctx.tenantId, ctx.userId, ctx.companyId];

      if (query.category !== "ALL") {
        values.push(query.category);
        conditions.push(`n.category = $${values.length}`);
      }
      if (query.readStatus === "unread") {
        conditions.push("n.read_at IS NULL");
      } else if (query.readStatus === "read") {
        conditions.push("n.read_at IS NOT NULL");
      }

      const whereSql = conditions.join(" AND ");
      const countRes = await client.query<{ total: string }>(
        `SELECT count(*)::text AS total FROM workspace.notifications n WHERE ${whereSql}`,
        values,
      );
      const total = Number(countRes.rows[0]?.total ?? "0");
      const totalPages = Math.max(1, Math.ceil(total / query.pageSize));
      const offset = (query.page - 1) * query.pageSize;

      const listRes = await client.query<RawNotificationRow>(
        `SELECT id, category, severity, title, safe_message, destination_key, resource_reference, read_at, created_at
         FROM workspace.notifications n
         WHERE ${whereSql}
         ORDER BY (n.read_at IS NULL) DESC, n.created_at DESC
         LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
        [...values, query.pageSize, offset],
      );

      return {
        items: listRes.rows.map((row) => ({
          id: row.id,
          category: row.category,
          severity: row.severity,
          title: row.title,
          safeMessage: row.safe_message,
          destinationKey: row.destination_key,
          destinationRoute: resolveSafeDestinationRoute({ row, ctx, enabledFlags }),
          resourceReference: row.resource_reference,
          readAt: row.read_at ? new Date(row.read_at).toISOString() : null,
          createdAt: new Date(row.created_at).toISOString(),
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

export async function getWorkspaceUnreadNotificationCount(
  pool: Pool,
  ctx: TenantWorkspaceRequestContext,
): Promise<{ unreadCount: number }> {
  return runWorkspaceTx(
    pool,
    ctx,
    async ({ client }) => {
      const res = await client.query<{ count: string }>(
        `SELECT count(*)::text AS count
         FROM workspace.notifications
         WHERE tenant_id = $1 AND recipient_user_id = $2
           AND (company_id IS NULL OR company_id = $3)
           AND read_at IS NULL`,
        [ctx.tenantId, ctx.userId, ctx.companyId],
      );
      return { unreadCount: Number(res.rows[0]?.count ?? "0") };
    },
    { scopeLevel: "COMPANY", ignorePlantFilter: true },
  );
}

export async function markWorkspaceNotificationRead(
  pool: Pool,
  ctx: TenantWorkspaceRequestContext,
  notificationId: string,
): Promise<WorkspaceNotificationItem> {
  return runWorkspaceTx(
    pool,
    ctx,
    async ({ client }) => {
      const enabledFlags = await loadTenantEnabledFeatureFlagsInTx(client, ctx.tenantId);
      const res = await client.query<RawNotificationRow>(
        `UPDATE workspace.notifications
         SET read_at = COALESCE(read_at, now())
         WHERE id = $1 AND tenant_id = $2 AND recipient_user_id = $3
           AND (company_id IS NULL OR company_id = $4)
         RETURNING id, category, severity, title, safe_message, destination_key, resource_reference, read_at, created_at`,
        [notificationId, ctx.tenantId, ctx.userId, ctx.companyId],
      );
      const row = res.rows[0];
      if (!row) {
        throw new AppError({
          statusCode: 404,
          code: "NOT_FOUND",
          message: "Notification was not found.",
        });
      }
      return {
        id: row.id,
        category: row.category,
        severity: row.severity,
        title: row.title,
        safeMessage: row.safe_message,
        destinationKey: row.destination_key,
        destinationRoute: resolveSafeDestinationRoute({ row, ctx, enabledFlags }),
        resourceReference: row.resource_reference,
        readAt: row.read_at ? new Date(row.read_at).toISOString() : null,
        createdAt: new Date(row.created_at).toISOString(),
      };
    },
    { scopeLevel: "COMPANY", ignorePlantFilter: true },
  );
}

export async function markAllWorkspaceNotificationsRead(
  pool: Pool,
  ctx: TenantWorkspaceRequestContext,
): Promise<{ markedCount: number }> {
  return runWorkspaceTx(
    pool,
    ctx,
    async ({ client }) => {
      const res = await client.query<{ id: string }>(
        `UPDATE workspace.notifications
         SET read_at = now()
         WHERE tenant_id = $1 AND recipient_user_id = $2
           AND (company_id IS NULL OR company_id = $3)
           AND read_at IS NULL
         RETURNING id`,
        [ctx.tenantId, ctx.userId, ctx.companyId],
      );
      return { markedCount: res.rows.length };
    },
    { scopeLevel: "COMPANY", ignorePlantFilter: true },
  );
}
