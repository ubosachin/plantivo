import type {
  PaginatedResult,
  PlatformNotificationItem,
  PlatformRole,
} from "@plantivo/contracts";
import { withUserTransaction } from "@plantivo/database";
import type { Pool } from "pg";

import { AppError } from "../../../common/errors.js";

export async function listPlatformNotifications(params: {
  platformPool: Pool;
  actorUserId: string;
  actorRole: PlatformRole;
  platformMembershipId: string;
  category?: string | undefined;
  severity?: string | undefined;
  unreadOnly?: boolean | undefined;
  page?: number | undefined;
  pageSize?: number | undefined;
}): Promise<PaginatedResult<PlatformNotificationItem>> {
  return withUserTransaction(params.platformPool, params.actorUserId, async ({ client }) => {
    const res = await client.query<{
      id: string;
      category: string;
      severity: "info" | "warning" | "high" | "critical";
      title: string;
      message: string;
      related_tenant_id: string | null;
      related_tenant_name: string | null;
      related_resource: string | null;
      read_at: Date | null;
      created_at: Date;
    }>(
      `SELECT
         pn.id, pn.category, pn.severity, pn.title, pn.message,
         pn.related_tenant_id, t.display_name AS related_tenant_name,
         pn.related_resource, pnr.read_at, pn.created_at
       FROM platform.platform_notifications pn
       LEFT JOIN platform.tenants t ON t.id = pn.related_tenant_id
       LEFT JOIN platform.platform_notification_recipients pnr
         ON pnr.notification_id = pn.id AND pnr.platform_membership_id = $1
       WHERE $2 = ANY(pn.target_roles)
       ORDER BY pn.created_at DESC`,
      [params.platformMembershipId, params.actorRole],
    );

    let items: PlatformNotificationItem[] = res.rows.map((r) => ({
      notificationId: r.id,
      category: r.category,
      severity: r.severity,
      title: r.title,
      message: r.message,
      relatedTenantId: r.related_tenant_id,
      relatedTenantName: r.related_tenant_name,
      relatedResource: r.related_resource,
      isRead: r.read_at !== null,
      readAt: r.read_at ? new Date(r.read_at).toISOString() : null,
      createdAt: new Date(r.created_at).toISOString(),
    }));

    if (params.category && params.category !== "all") {
      items = items.filter((n) => n.category === params.category);
    }
    if (params.severity && params.severity !== "all") {
      items = items.filter((n) => n.severity === params.severity);
    }
    if (params.unreadOnly) {
      items = items.filter((n) => !n.isRead);
    }

    const page = params.page ?? 1;
    const pageSize = params.pageSize ?? 20;
    const total = items.length;
    const offset = (page - 1) * pageSize;
    return {
      items: items.slice(offset, offset + pageSize),
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  });
}

export async function getUnreadNotificationCount(params: {
  platformPool: Pool;
  actorUserId: string;
  actorRole: PlatformRole;
  platformMembershipId: string;
}): Promise<{ unreadCount: number }> {
  return withUserTransaction(params.platformPool, params.actorUserId, async ({ client }) => {
    const res = await client.query<{ cnt: string }>(
      `SELECT count(*)::text AS cnt
       FROM platform.platform_notifications pn
       LEFT JOIN platform.platform_notification_recipients pnr
         ON pnr.notification_id = pn.id AND pnr.platform_membership_id = $1
       WHERE $2 = ANY(pn.target_roles)
         AND pnr.read_at IS NULL`,
      [params.platformMembershipId, params.actorRole],
    );
    return { unreadCount: Number(res.rows[0]?.cnt ?? "0") };
  });
}

export async function markNotificationRead(params: {
  platformPool: Pool;
  actorUserId: string;
  actorRole: PlatformRole;
  platformMembershipId: string;
  notificationId: string;
}): Promise<{ notificationId: string; readAt: string }> {
  return withUserTransaction(params.platformPool, params.actorUserId, async ({ client }) => {
    const eligible = await client.query<{ id: string }>(
      `SELECT id FROM platform.platform_notifications WHERE id = $1 AND $2 = ANY(target_roles) LIMIT 1`,
      [params.notificationId, params.actorRole],
    );
    if (eligible.rows.length === 0) {
      throw new AppError({
        statusCode: 404,
        code: "NOT_FOUND",
        message: "Notification was not found or not accessible to your role.",
      });
    }

    const res = await client.query<{ read_at: Date }>(
      `INSERT INTO platform.platform_notification_recipients (
        notification_id, platform_membership_id, read_at
      ) VALUES ($1, $2, now())
      ON CONFLICT (notification_id, platform_membership_id)
      DO UPDATE SET read_at = COALESCE(platform.platform_notification_recipients.read_at, now())
      RETURNING read_at`,
      [params.notificationId, params.platformMembershipId],
    );

    return {
      notificationId: params.notificationId,
      readAt: new Date(res.rows[0]!.read_at).toISOString(),
    };
  });
}

export async function markAllNotificationsRead(params: {
  platformPool: Pool;
  actorUserId: string;
  actorRole: PlatformRole;
  platformMembershipId: string;
}): Promise<{ markedCount: number }> {
  return withUserTransaction(params.platformPool, params.actorUserId, async ({ client }) => {
    const res = await client.query<{ id: string }>(
      `INSERT INTO platform.platform_notification_recipients (
        notification_id, platform_membership_id, read_at
      )
      SELECT pn.id, $1, now()
      FROM platform.platform_notifications pn
      LEFT JOIN platform.platform_notification_recipients pnr
        ON pnr.notification_id = pn.id AND pnr.platform_membership_id = $1
      WHERE $2 = ANY(pn.target_roles) AND pnr.read_at IS NULL
      ON CONFLICT (notification_id, platform_membership_id)
      DO UPDATE SET read_at = COALESCE(platform.platform_notification_recipients.read_at, now())
      RETURNING notification_id AS id`,
      [params.platformMembershipId, params.actorRole],
    );
    return { markedCount: res.rows.length };
  });
}
