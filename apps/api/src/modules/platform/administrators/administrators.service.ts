import type { ServerConfig } from "@plantivo/config/server";
import type { ClientAdministratorItem, PaginatedResult } from "@plantivo/contracts";
import {
  generateOpaqueToken,
  recordAuditEvent,
  sha256Hex,
  withUserTransaction,
} from "@plantivo/database";
import type { inviteTenantAdminSchema, z } from "@plantivo/validation";
import type { Pool } from "pg";

import {
  buildTrustedAppUrl,
  queueAuthEmailNotification,
  type AuthEmailQueuePayload,
  type EnqueueAuthEmailFn,
} from "../../auth/shared/notifications/email-queue.service.js";
import { rethrowBoundaryAppError } from "../console/console-auth.middleware.js";

export type InviteTenantAdminInput = z.infer<typeof inviteTenantAdminSchema>;

export async function listClientAdministrators(params: {
  platformPool: Pool;
  actorUserId: string;
  tenantId?: string | undefined;
  search?: string | undefined;
  invitationStatus?: string | undefined;
  membershipStatus?: string | undefined;
  page?: number | undefined;
  pageSize?: number | undefined;
}): Promise<PaginatedResult<ClientAdministratorItem>> {
  return withUserTransaction(params.platformPool, params.actorUserId, async ({ client }) => {
    const res = await client.query<{
      tenant_membership_id: string;
      user_id: string;
      tenant_id: string;
      tenant_name: string;
      tenant_code: string;
      display_name: string;
      normalized_email: string;
      membership_type: "OWNER" | "ADMIN";
      membership_status: ClientAdministratorItem["membershipStatus"];
      user_status: ClientAdministratorItem["userStatus"];
      mfa_enabled: boolean;
      latest_invitation_id: string | null;
      invitation_status: ClientAdministratorItem["invitationStatus"];
      invitation_expires_at: Date | null;
      invited_at: Date | null;
      accepted_at: Date | null;
    }>(`SELECT * FROM platform.list_tenant_admin_directory($1)`, [params.tenantId ?? null]);

    let items: ClientAdministratorItem[] = res.rows.map((r) => ({
      tenantMembershipId: r.tenant_membership_id,
      userId: r.user_id,
      tenantId: r.tenant_id,
      tenantName: r.tenant_name,
      tenantCode: r.tenant_code,
      displayName: r.display_name,
      normalizedEmail: r.normalized_email,
      membershipType: r.membership_type,
      membershipStatus: r.membership_status,
      userStatus: r.user_status,
      mfaEnabled: r.mfa_enabled,
      latestInvitationId: r.latest_invitation_id,
      invitationStatus: r.invitation_status,
      invitationExpiresAt: r.invitation_expires_at
        ? new Date(r.invitation_expires_at).toISOString()
        : null,
      invitedAt: r.invited_at ? new Date(r.invited_at).toISOString() : null,
      acceptedAt: r.accepted_at ? new Date(r.accepted_at).toISOString() : null,
    }));

    if (params.search) {
      const q = params.search.trim().toLowerCase();
      items = items.filter(
        (i) =>
          i.displayName.toLowerCase().includes(q) ||
          i.normalizedEmail.toLowerCase().includes(q) ||
          i.tenantName.toLowerCase().includes(q) ||
          i.tenantCode.toLowerCase().includes(q),
      );
    }
    if (params.invitationStatus && params.invitationStatus !== "all") {
      items = items.filter((i) => i.invitationStatus === params.invitationStatus);
    }
    if (params.membershipStatus && params.membershipStatus !== "all") {
      items = items.filter((i) => i.membershipStatus === params.membershipStatus);
    }

    const page = params.page ?? 1;
    const pageSize = params.pageSize ?? 25;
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

export async function inviteTenantAdministrator(params: {
  platformPool: Pool;
  config: ServerConfig;
  actorUserId: string;
  tenantId: string;
  input: InviteTenantAdminInput;
  requestId: string;
  enqueueEmailJob?: EnqueueAuthEmailFn | undefined;
}): Promise<{ invitationId: string; userId: string; emailDispatched: boolean }> {
  let queuedEmail: AuthEmailQueuePayload | null = null;
  let result: { invitationId: string; userId: string };

  try {
    result = await withUserTransaction(
      params.platformPool,
      params.actorUserId,
      async ({ client }) => {
        const rawToken = generateOpaqueToken(32);
        const expiresAt = new Date(
          Date.now() + params.config.ACCOUNT_INVITATION_TTL_HOURS * 60 * 60 * 1000,
        );

        const invRes = await client.query<{
          invitation_id: string;
          user_id: string;
          tenant_membership_id: string;
          company_code: string;
          primary_domain: string | null;
        }>(
          `SELECT * FROM platform.invite_tenant_administrator($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [
            params.tenantId,
            params.input.companyId,
            params.input.fullName,
            params.input.email,
            params.input.employeeCode,
            params.input.role,
            params.actorUserId,
            sha256Hex(rawToken),
            expiresAt.toISOString(),
          ],
        );
        const row = invRes.rows[0]!;

        const tenantRes = await client.query<{ display_name: string }>(
          `SELECT display_name FROM platform.tenants WHERE id = $1 LIMIT 1`,
          [params.tenantId],
        );
        const tenantName = tenantRes.rows[0]?.display_name ?? "Plantivo Workspace";

        const verifiedHostForLink = row.primary_domain
          ? params.config.PLATFORM_BASE_DOMAIN === "localhost"
            ? `${row.primary_domain}:${params.config.WEB_PORT}`
            : row.primary_domain
          : null;

        const activationUrl = buildTrustedAppUrl({
          realm: "TENANT",
          config: params.config,
          verifiedTenantHost: verifiedHostForLink,
          pathWithQuery: `/activate-account?token=${encodeURIComponent(rawToken)}`,
        });

        queuedEmail = await queueAuthEmailNotification({
          client,
          config: params.config,
          realm: "TENANT",
          tenantId: params.tenantId,
          templateKey: "TENANT_INVITATION",
          toEmail: params.input.email,
          recipientName: params.input.fullName,
          brandName: tenantName,
          actionUrl: activationUrl,
          ttlLabel: `${params.config.ACCOUNT_INVITATION_TTL_HOURS} hours`,
          detailLine: `${row.company_code} (${params.input.role})`,
          requestId: params.requestId,
        });

        await recordAuditEvent(client, {
          scope: "PLATFORM",
          tenantId: params.tenantId,
          actorUserId: params.actorUserId,
          actorType: "PLATFORM_ADMIN",
          eventType: "TENANT_ADMIN_INVITED",
          entityType: "invitation",
          entityId: row.invitation_id,
          requestId: params.requestId,
          outcome: "success",
          safeMetadata: {
            companyId: params.input.companyId,
            companyCode: row.company_code,
            role: params.input.role,
          },
        });

        return { invitationId: row.invitation_id, userId: row.user_id };
      },
    );
  } catch (err) {
    rethrowBoundaryAppError(err);
  }

  let emailDispatched = false;
  if (queuedEmail && params.enqueueEmailJob) {
    try {
      await params.enqueueEmailJob(queuedEmail);
      emailDispatched = true;
    } catch {
      emailDispatched = false;
    }
  }

  return { ...result, emailDispatched };
}

export async function resendTenantAdminInvitation(params: {
  platformPool: Pool;
  config: ServerConfig;
  actorUserId: string;
  invitationId: string;
  requestId: string;
  enqueueEmailJob?: EnqueueAuthEmailFn | undefined;
}): Promise<{ invitationId: string; emailDispatched: boolean }> {
  let queuedEmail: AuthEmailQueuePayload | null = null;
  let newId = "";

  try {
    newId = await withUserTransaction(
      params.platformPool,
      params.actorUserId,
      async ({ client }) => {
        const rawToken = generateOpaqueToken(32);
        const expiresAt = new Date(
          Date.now() + params.config.ACCOUNT_INVITATION_TTL_HOURS * 60 * 60 * 1000,
        );

        const res = await client.query<{
          invitation_id: string;
          user_id: string;
          tenant_id: string;
          display_name: string;
          normalized_email: string;
          tenant_name: string;
          intended_role_summary: string;
          primary_domain: string | null;
        }>(`SELECT * FROM platform.resend_tenant_admin_invitation($1, $2, $3, $4)`, [
          params.invitationId,
          params.actorUserId,
          sha256Hex(rawToken),
          expiresAt.toISOString(),
        ]);
        const row = res.rows[0]!;

        const verifiedHostForLink = row.primary_domain
          ? params.config.PLATFORM_BASE_DOMAIN === "localhost"
            ? `${row.primary_domain}:${params.config.WEB_PORT}`
            : row.primary_domain
          : null;
        const activationUrl = buildTrustedAppUrl({
          realm: "TENANT",
          config: params.config,
          verifiedTenantHost: verifiedHostForLink,
          pathWithQuery: `/activate-account?token=${encodeURIComponent(rawToken)}`,
        });

        queuedEmail = await queueAuthEmailNotification({
          client,
          config: params.config,
          realm: "TENANT",
          tenantId: row.tenant_id,
          templateKey: "TENANT_INVITATION",
          toEmail: row.normalized_email,
          recipientName: row.display_name,
          brandName: row.tenant_name,
          actionUrl: activationUrl,
          ttlLabel: `${params.config.ACCOUNT_INVITATION_TTL_HOURS} hours`,
          detailLine: row.intended_role_summary,
          requestId: params.requestId,
        });

        await recordAuditEvent(client, {
          scope: "PLATFORM",
          tenantId: row.tenant_id,
          actorUserId: params.actorUserId,
          actorType: "PLATFORM_ADMIN",
          eventType: "TENANT_ADMIN_INVITE_RESENT",
          entityType: "invitation",
          entityId: row.invitation_id,
          requestId: params.requestId,
          outcome: "success",
          safeMetadata: { previousInvitationId: params.invitationId },
        });

        return row.invitation_id;
      },
    );
  } catch (err) {
    rethrowBoundaryAppError(err);
  }

  let emailDispatched = false;
  if (queuedEmail && params.enqueueEmailJob) {
    try {
      await params.enqueueEmailJob(queuedEmail);
      emailDispatched = true;
    } catch {
      emailDispatched = false;
    }
  }

  return { invitationId: newId, emailDispatched };
}

export async function revokeTenantAdminInvitation(params: {
  platformPool: Pool;
  actorUserId: string;
  invitationId: string;
  requestId: string;
}): Promise<{ invitationId: string; revoked: true }> {
  try {
    return await withUserTransaction(
      params.platformPool,
      params.actorUserId,
      async ({ client }) => {
        const res = await client.query<{
          invitation_id: string;
          tenant_id: string;
          user_id: string;
        }>(`SELECT * FROM platform.revoke_tenant_admin_invitation($1)`, [params.invitationId]);
        const row = res.rows[0]!;
        await recordAuditEvent(client, {
          scope: "PLATFORM",
          tenantId: row.tenant_id,
          actorUserId: params.actorUserId,
          actorType: "PLATFORM_ADMIN",
          eventType: "TENANT_ADMIN_INVITE_REVOKED",
          entityType: "invitation",
          entityId: row.invitation_id,
          requestId: params.requestId,
          outcome: "success",
          safeMetadata: { targetUserId: row.user_id },
        });
        return { invitationId: row.invitation_id, revoked: true };
      },
    );
  } catch (err) {
    rethrowBoundaryAppError(err);
  }
}

export async function setTenantAdminMembershipStatus(params: {
  platformPool: Pool;
  actorUserId: string;
  tenantId: string;
  userId: string;
  nextStatus: "active" | "suspended";
  reason: string;
  requestId: string;
}): Promise<{ tenantMembershipId: string; previousStatus: string; newStatus: string }> {
  try {
    return await withUserTransaction(
      params.platformPool,
      params.actorUserId,
      async ({ client }) => {
        const res = await client.query<{
          tenant_membership_id: string;
          previous_status: string;
          new_status: string;
        }>(`SELECT * FROM platform.set_tenant_admin_membership_status($1, $2, $3)`, [
          params.tenantId,
          params.userId,
          params.nextStatus,
        ]);
        const row = res.rows[0]!;

        await recordAuditEvent(client, {
          scope: "PLATFORM",
          tenantId: params.tenantId,
          actorUserId: params.actorUserId,
          actorType: "PLATFORM_ADMIN",
          eventType:
            params.nextStatus === "suspended"
              ? "TENANT_ADMIN_SUSPENDED"
              : "TENANT_ADMIN_REACTIVATED",
          entityType: "tenant_membership",
          entityId: row.tenant_membership_id,
          requestId: params.requestId,
          outcome: "success",
          safeMetadata: {
            targetUserId: params.userId,
            previousStatus: row.previous_status,
            newStatus: row.new_status,
            reason: params.reason,
          },
        });

        return {
          tenantMembershipId: row.tenant_membership_id,
          previousStatus: row.previous_status,
          newStatus: row.new_status,
        };
      },
    );
  } catch (err) {
    rethrowBoundaryAppError(err);
  }
}
