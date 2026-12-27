import type {
  PaginatedResult,
  PlatformAuditLogItem,
  PlatformRole,
  PlatformSecurityEventItem,
  PlatformSecuritySummaryResponse,
  PlatformSessionAdminItem,
} from "@plantivo/contracts";
import { recordAuditEvent, sanitizeAuditMetadata, withUserTransaction } from "@plantivo/database";
import type { Pool } from "pg";

import { AppError } from "../../../common/errors.js";
import { rethrowBoundaryAppError } from "../console/console-auth.middleware.js";

export async function getPlatformSecuritySummary(params: {
  platformPool: Pool;
  actorUserId: string;
}): Promise<PlatformSecuritySummaryResponse> {
  return withUserTransaction(params.platformPool, params.actorUserId, async ({ client }) => {
    const res = await client.query<{
      active_platform_sessions: string;
      active_staff_count: string;
      mfa_enrolled_staff_count: string;
      failed_logins_24h: string;
      restricted_accounts_count: string;
      suspended_memberships_count: string;
      recent_privilege_changes_count: string;
      recent_recovery_events_count: string;
    }>(`SELECT * FROM platform.get_platform_security_summary()`);

    const row = res.rows[0];
    return {
      activePlatformSessions: Number(row?.active_platform_sessions ?? "0"),
      activeStaffCount: Number(row?.active_staff_count ?? "0"),
      mfaEnrolledStaffCount: Number(row?.mfa_enrolled_staff_count ?? "0"),
      failedLogins24h: Number(row?.failed_logins_24h ?? "0"),
      restrictedAccountsCount: Number(row?.restricted_accounts_count ?? "0"),
      suspendedMembershipsCount: Number(row?.suspended_memberships_count ?? "0"),
      recentPrivilegeChangesCount: Number(row?.recent_privilege_changes_count ?? "0"),
      recentRecoveryEventsCount: Number(row?.recent_recovery_events_count ?? "0"),
    };
  });
}

export async function listPlatformSecurityEvents(params: {
  platformPool: Pool;
  actorUserId: string;
  eventType?: string | undefined;
  severity?: string | undefined;
  actorId?: string | undefined;
  from?: string | undefined;
  to?: string | undefined;
  page?: number | undefined;
  pageSize?: number | undefined;
}): Promise<PaginatedResult<PlatformSecurityEventItem>> {
  return withUserTransaction(params.platformPool, params.actorUserId, async ({ client }) => {
    const conditions: string[] = [`se.authentication_realm = 'PLATFORM'`];
    const values: unknown[] = [];

    if (params.eventType && params.eventType !== "all") {
      values.push(params.eventType);
      conditions.push(`se.event_type = $${values.length}`);
    }
    if (params.severity && params.severity !== "all") {
      values.push(params.severity);
      conditions.push(`se.severity = $${values.length}`);
    }
    if (params.actorId) {
      values.push(params.actorId);
      conditions.push(`se.user_id = $${values.length}::uuid`);
    }
    if (params.from) {
      values.push(params.from);
      conditions.push(`se.created_at >= $${values.length}::timestamptz`);
    }
    if (params.to) {
      values.push(params.to);
      conditions.push(`se.created_at <= $${values.length}::timestamptz`);
    }

    const whereClause = `WHERE ${conditions.join(" AND ")}`;
    const res = await client.query<{
      id: string;
      created_at: Date;
      event_type: string;
      severity: "info" | "warning" | "high" | "critical";
      user_id: string | null;
      actor_name: string | null;
      actor_email: string | null;
      authentication_realm: "PLATFORM" | "TENANT";
      request_id: string;
      safe_metadata: Record<string, unknown>;
    }>(
      `SELECT
         se.id, se.created_at, se.event_type, se.severity, se.user_id,
         u.display_name AS actor_name, u.normalized_email AS actor_email,
         se.authentication_realm, se.request_id, se.safe_metadata
       FROM identity.security_events se
       LEFT JOIN identity.users u ON u.id = se.user_id
       ${whereClause}
       ORDER BY se.created_at DESC
       LIMIT 250`,
      values,
    );

    const mapped: PlatformSecurityEventItem[] = res.rows.map((r) => {
      const meta = sanitizeAuditMetadata(r.safe_metadata ?? {});
      return {
        id: r.id,
        createdAt: new Date(r.created_at).toISOString(),
        eventType: r.event_type,
        severity: r.severity,
        actorUserId: r.user_id,
        actorName: r.actor_name,
        actorEmail: r.actor_email,
        outcome: typeof meta["outcome"] === "string" ? (meta["outcome"] as string) : "recorded",
        authenticationRealm: r.authentication_realm,
        networkReference:
          typeof meta["networkReference"] === "string"
            ? (meta["networkReference"] as string)
            : "console",
        requestId: r.request_id,
        safeMetadata: meta,
      };
    });

    const page = params.page ?? 1;
    const pageSize = params.pageSize ?? 25;
    const total = mapped.length;
    const offset = (page - 1) * pageSize;
    return {
      items: mapped.slice(offset, offset + pageSize),
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  });
}

export async function listAllPlatformSessionsAdmin(params: {
  platformPool: Pool;
  actorUserId: string;
  currentSessionId: string;
}): Promise<PlatformSessionAdminItem[]> {
  return withUserTransaction(params.platformPool, params.actorUserId, async ({ client }) => {
    const res = await client.query<{
      session_id: string;
      user_id: string;
      display_name: string;
      normalized_email: string;
      platform_role: PlatformRole;
      device_label: string;
      browser_family: string;
      operating_system: string;
      network_reference: string;
      authentication_level: string;
      authenticated_at: Date;
      last_activity_at: Date;
      idle_expires_at: Date;
      status: "active" | "revoked" | "expired";
    }>(`SELECT * FROM platform.list_platform_sessions_admin()`);

    return res.rows.map((r) => ({
      sessionId: r.session_id,
      userId: r.user_id,
      displayName: r.display_name,
      normalizedEmail: r.normalized_email,
      platformRole: r.platform_role,
      deviceLabel: r.device_label,
      browserFamily: r.browser_family,
      operatingSystem: r.operating_system,
      networkReference: r.network_reference,
      authenticationLevel: r.authentication_level,
      authenticatedAt: new Date(r.authenticated_at).toISOString(),
      lastActivityAt: new Date(r.last_activity_at).toISOString(),
      idleExpiresAt: new Date(r.idle_expires_at).toISOString(),
      status: r.status,
      isCurrent: r.session_id === params.currentSessionId,
    }));
  });
}

export async function revokePlatformSessionByAdmin(params: {
  platformPool: Pool;
  actorUserId: string;
  sessionId: string;
  requestId: string;
}) {
  try {
    return await withUserTransaction(
      params.platformPool,
      params.actorUserId,
      async ({ client }) => {
        const res = await client.query<{ session_id: string; user_id: string }>(
          `SELECT * FROM platform.revoke_platform_session_admin($1)`,
          [params.sessionId],
        );
        const row = res.rows[0]!;
        await recordAuditEvent(client, {
          scope: "PLATFORM",
          actorUserId: params.actorUserId,
          actorType: "PLATFORM_ADMIN",
          eventType: "PLATFORM_SESSION_REVOKED",
          entityType: "platform_session",
          entityId: row.session_id,
          requestId: params.requestId,
          outcome: "success",
          safeMetadata: { targetUserId: row.user_id },
        });
        return { sessionId: row.session_id, revoked: true };
      },
    );
  } catch (err) {
    rethrowBoundaryAppError(err);
  }
}

export async function listPlatformAuditLogs(params: {
  platformPool: Pool;
  actorUserId: string;
  tenantId?: string | undefined;
  actorId?: string | undefined;
  action?: string | undefined;
  outcome?: "success" | "denied" | "failure" | undefined;
  from?: string | undefined;
  to?: string | undefined;
  page?: number | undefined;
  pageSize?: number | undefined;
}): Promise<PaginatedResult<PlatformAuditLogItem>> {
  return withUserTransaction(params.platformPool, params.actorUserId, async ({ client }) => {
    const conditions: string[] = [];
    const values: unknown[] = [];

    if (params.tenantId) {
      values.push(params.tenantId);
      conditions.push(`pal.target_tenant_id = $${values.length}::uuid`);
    }
    if (params.actorId) {
      values.push(params.actorId);
      conditions.push(`pal.actor_user_id = $${values.length}::uuid`);
    }
    if (params.action && params.action !== "all") {
      values.push(params.action);
      conditions.push(`pal.event_type = $${values.length}`);
    }
    if (params.outcome) {
      values.push(params.outcome);
      conditions.push(`pal.outcome = $${values.length}`);
    }
    if (params.from) {
      values.push(params.from);
      conditions.push(`pal.created_at >= $${values.length}::timestamptz`);
    }
    if (params.to) {
      values.push(params.to);
      conditions.push(`pal.created_at <= $${values.length}::timestamptz`);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
    const page = params.page ?? 1;
    const pageSize = params.pageSize ?? 25;
    const offset = (page - 1) * pageSize;

    const countRes = await client.query<{ cnt: string }>(
      `SELECT count(*)::text AS cnt FROM audit.platform_audit_logs pal ${whereClause}`,
      values,
    );
    const total = Number(countRes.rows[0]?.cnt ?? "0");

    const rowsRes = await client.query<{
      id: string;
      created_at: Date;
      actor_user_id: string | null;
      actor_name: string | null;
      actor_email: string | null;
      actor_role: string | null;
      actor_type: string;
      event_type: string;
      target_tenant_id: string | null;
      target_tenant_name: string | null;
      entity_type: string;
      entity_id: string;
      outcome: "success" | "denied" | "failure";
      request_id: string;
      safe_metadata: Record<string, unknown>;
    }>(
      `SELECT
         pal.*,
         u.display_name AS actor_name,
         u.normalized_email AS actor_email,
         pm.platform_role AS actor_role,
         t.display_name AS target_tenant_name
       FROM audit.platform_audit_logs pal
       LEFT JOIN identity.users u ON u.id = pal.actor_user_id
       LEFT JOIN LATERAL (
         SELECT p.platform_role FROM platform.platform_memberships p
         WHERE p.user_id = pal.actor_user_id ORDER BY p.created_at ASC LIMIT 1
       ) pm ON true
       LEFT JOIN platform.tenants t ON t.id = pal.target_tenant_id
       ${whereClause}
       ORDER BY pal.created_at DESC
       LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
      [...values, pageSize, offset],
    );

    return {
      items: rowsRes.rows.map((r) => {
        const meta = sanitizeAuditMetadata(r.safe_metadata ?? {});
        return {
          id: r.id,
          createdAt: new Date(r.created_at).toISOString(),
          actorUserId: r.actor_user_id,
          actorName: r.actor_name,
          actorEmail: r.actor_email,
          actorType: r.actor_type,
          actorRole: r.actor_role,
          eventType: r.event_type,
          targetTenantId: r.target_tenant_id,
          targetTenantName: r.target_tenant_name,
          entityType: r.entity_type,
          entityId: r.entity_id,
          outcome: r.outcome,
          requestId: r.request_id,
          reason: typeof meta["reason"] === "string" ? (meta["reason"] as string) : null,
          safeMetadata: meta,
        };
      }),
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  });
}

export async function getPlatformAuditLogDetail(params: {
  platformPool: Pool;
  actorUserId: string;
  eventId: string;
}): Promise<PlatformAuditLogItem> {
  return withUserTransaction(params.platformPool, params.actorUserId, async ({ client }) => {
    const res = await client.query<{
      id: string;
      created_at: Date;
      actor_user_id: string | null;
      actor_name: string | null;
      actor_email: string | null;
      actor_role: string | null;
      actor_type: string;
      event_type: string;
      target_tenant_id: string | null;
      target_tenant_name: string | null;
      entity_type: string;
      entity_id: string;
      outcome: "success" | "denied" | "failure";
      request_id: string;
      safe_metadata: Record<string, unknown>;
    }>(
      `SELECT
         pal.*,
         u.display_name AS actor_name,
         u.normalized_email AS actor_email,
         pm.platform_role AS actor_role,
         t.display_name AS target_tenant_name
       FROM audit.platform_audit_logs pal
       LEFT JOIN identity.users u ON u.id = pal.actor_user_id
       LEFT JOIN LATERAL (
         SELECT p.platform_role FROM platform.platform_memberships p
         WHERE p.user_id = pal.actor_user_id ORDER BY p.created_at ASC LIMIT 1
       ) pm ON true
       LEFT JOIN platform.tenants t ON t.id = pal.target_tenant_id
       WHERE pal.id = $1 LIMIT 1`,
      [params.eventId],
    );
    const r = res.rows[0];
    if (!r) {
      throw new AppError({
        statusCode: 404,
        code: "NOT_FOUND",
        message: "Audit log event was not found.",
      });
    }
    const meta = sanitizeAuditMetadata(r.safe_metadata ?? {});
    return {
      id: r.id,
      createdAt: new Date(r.created_at).toISOString(),
      actorUserId: r.actor_user_id,
      actorName: r.actor_name,
      actorEmail: r.actor_email,
      actorType: r.actor_type,
      actorRole: r.actor_role,
      eventType: r.event_type,
      targetTenantId: r.target_tenant_id,
      targetTenantName: r.target_tenant_name,
      entityType: r.entity_type,
      entityId: r.entity_id,
      outcome: r.outcome,
      requestId: r.request_id,
      reason: typeof meta["reason"] === "string" ? (meta["reason"] as string) : null,
      safeMetadata: meta,
    };
  });
}
