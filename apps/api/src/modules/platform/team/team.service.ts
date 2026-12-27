import { getPlatformRolePermissions } from "@plantivo/authorization";
import type { ServerConfig } from "@plantivo/config/server";
import type { PlatformRole, PlatformTeamMemberItem } from "@plantivo/contracts";
import {
  generateOpaqueToken,
  recordAuditEvent,
  sha256Hex,
  withUserTransaction,
} from "@plantivo/database";
import type { invitePlatformStaffSchema, z } from "@plantivo/validation";
import type { Pool } from "pg";

import { AppError } from "../../../common/errors.js";
import {
  buildTrustedAppUrl,
  queueAuthEmailNotification,
  type AuthEmailQueuePayload,
  type EnqueueAuthEmailFn,
} from "../../auth/shared/notifications/email-queue.service.js";
import { rethrowBoundaryAppError } from "../console/console-auth.middleware.js";

export type InvitePlatformStaffInput = z.infer<typeof invitePlatformStaffSchema>;

export async function listPlatformTeam(params: {
  platformPool: Pool;
  actorUserId: string;
}): Promise<PlatformTeamMemberItem[]> {
  return withUserTransaction(params.platformPool, params.actorUserId, async ({ client }) => {
    const res = await client.query<{
      membership_id: string;
      user_id: string;
      display_name: string;
      normalized_email: string;
      platform_role: PlatformRole;
      membership_status: PlatformTeamMemberItem["membershipStatus"];
      user_status: PlatformTeamMemberItem["userStatus"];
      mfa_enabled: boolean;
      last_login_at: Date | null;
      invitation_id: string | null;
      invitation_status: PlatformTeamMemberItem["invitationStatus"];
      invitation_expires_at: Date | null;
      created_at: Date;
    }>(`SELECT * FROM platform.list_platform_team_directory()`);

    return res.rows.map((r) => ({
      membershipId: r.membership_id,
      userId: r.user_id,
      displayName: r.display_name,
      normalizedEmail: r.normalized_email,
      platformRole: r.platform_role,
      membershipStatus: r.membership_status,
      userStatus: r.user_status,
      mfaEnabled: r.mfa_enabled,
      lastLoginAt: r.last_login_at ? new Date(r.last_login_at).toISOString() : null,
      invitationId: r.invitation_id,
      invitationStatus: r.invitation_status,
      invitationExpiresAt: r.invitation_expires_at
        ? new Date(r.invitation_expires_at).toISOString()
        : null,
      permissions: getPlatformRolePermissions(r.platform_role),
      createdAt: new Date(r.created_at).toISOString(),
    }));
  });
}

export async function getPlatformMemberDetail(params: {
  platformPool: Pool;
  actorUserId: string;
  membershipId: string;
}): Promise<PlatformTeamMemberItem> {
  const members = await listPlatformTeam(params);
  const member = members.find((m) => m.membershipId === params.membershipId);
  if (!member) {
    throw new AppError({
      statusCode: 404,
      code: "NOT_FOUND",
      message: "Platform staff member not found.",
    });
  }
  return member;
}

export async function invitePlatformTeamMember(params: {
  platformPool: Pool;
  config: ServerConfig;
  actorUserId: string;
  actorRole: PlatformRole;
  input: InvitePlatformStaffInput;
  requestId: string;
  enqueueEmailJob?: EnqueueAuthEmailFn | undefined;
}): Promise<{
  membershipId: string;
  userId: string;
  invitationId: string;
  emailDispatched: boolean;
}> {
  if (params.actorRole !== "PLATFORM_OWNER") {
    throw new AppError({
      statusCode: 403,
      code: "UNAUTHORIZED",
      message: "Only Platform Owners may invite or grant Plantivo Console staff roles.",
    });
  }

  let queuedEmail: AuthEmailQueuePayload | null = null;
  let result: { membershipId: string; userId: string; invitationId: string };

  try {
    result = await withUserTransaction(
      params.platformPool,
      params.actorUserId,
      async ({ client }) => {
        const rawToken = generateOpaqueToken(32);
        const expiresAt = new Date(
          Date.now() + params.config.ACCOUNT_INVITATION_TTL_HOURS * 60 * 60 * 1000,
        );

        const res = await client.query<{
          membership_id: string;
          user_id: string;
          invitation_id: string;
        }>(`SELECT * FROM platform.invite_platform_staff($1, $2, $3, $4, $5, $6)`, [
          params.input.fullName,
          params.input.email,
          params.input.platformRole,
          params.actorUserId,
          sha256Hex(rawToken),
          expiresAt.toISOString(),
        ]);
        const row = res.rows[0]!;

        const activationUrl = buildTrustedAppUrl({
          realm: "PLATFORM",
          config: params.config,
          pathWithQuery: `/activate-account?token=${encodeURIComponent(rawToken)}`,
        });

        queuedEmail = await queueAuthEmailNotification({
          client,
          config: params.config,
          realm: "PLATFORM",
          tenantId: null,
          templateKey: "PLATFORM_INVITATION",
          toEmail: params.input.email,
          recipientName: params.input.fullName,
          brandName: "Plantivo Console",
          actionUrl: activationUrl,
          ttlLabel: `${params.config.ACCOUNT_INVITATION_TTL_HOURS} hours`,
          detailLine: params.input.platformRole,
          requestId: params.requestId,
        });

        await recordAuditEvent(client, {
          scope: "PLATFORM",
          actorUserId: params.actorUserId,
          actorType: "PLATFORM_ADMIN",
          eventType: "PLATFORM_STAFF_INVITED",
          entityType: "platform_membership",
          entityId: row.membership_id,
          requestId: params.requestId,
          outcome: "success",
          safeMetadata: {
            targetUserId: row.user_id,
            platformRole: params.input.platformRole,
            invitationId: row.invitation_id,
          },
        });

        return {
          membershipId: row.membership_id,
          userId: row.user_id,
          invitationId: row.invitation_id,
        };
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

export async function updatePlatformMemberRole(params: {
  platformPool: Pool;
  actorUserId: string;
  actorRole: PlatformRole;
  membershipId: string;
  newRole: PlatformRole;
  reason: string;
  requestId: string;
}) {
  if (params.actorRole !== "PLATFORM_OWNER") {
    throw new AppError({
      statusCode: 403,
      code: "UNAUTHORIZED",
      message: "Only Platform Owners may change platform roles.",
    });
  }

  try {
    return await withUserTransaction(
      params.platformPool,
      params.actorUserId,
      async ({ client }) => {
        const res = await client.query<{
          membership_id: string;
          user_id: string;
          previous_role: PlatformRole;
          new_role: PlatformRole;
        }>(`SELECT * FROM platform.update_platform_member_role($1, $2, $3)`, [
          params.membershipId,
          params.newRole,
          params.actorUserId,
        ]);
        const row = res.rows[0]!;

        await recordAuditEvent(client, {
          scope: "PLATFORM",
          actorUserId: params.actorUserId,
          actorType: "PLATFORM_ADMIN",
          eventType: "PLATFORM_ROLE_CHANGED",
          entityType: "platform_membership",
          entityId: row.membership_id,
          requestId: params.requestId,
          outcome: "success",
          safeMetadata: {
            targetUserId: row.user_id,
            previousRole: row.previous_role,
            newRole: row.new_role,
            reason: params.reason,
          },
        });

        return {
          membershipId: row.membership_id,
          previousRole: row.previous_role,
          newRole: row.new_role,
        };
      },
    );
  } catch (err) {
    rethrowBoundaryAppError(err);
  }
}

export async function setPlatformMemberStatus(params: {
  platformPool: Pool;
  actorUserId: string;
  membershipId: string;
  nextStatus: "active" | "suspended";
  reason: string;
  requestId: string;
}) {
  try {
    return await withUserTransaction(
      params.platformPool,
      params.actorUserId,
      async ({ client }) => {
        const res = await client.query<{
          membership_id: string;
          user_id: string;
          previous_status: string;
          new_status: string;
        }>(`SELECT * FROM platform.set_platform_member_status($1, $2, $3)`, [
          params.membershipId,
          params.nextStatus,
          params.actorUserId,
        ]);
        const row = res.rows[0]!;

        await recordAuditEvent(client, {
          scope: "PLATFORM",
          actorUserId: params.actorUserId,
          actorType: "PLATFORM_ADMIN",
          eventType:
            params.nextStatus === "suspended"
              ? "PLATFORM_MEMBERSHIP_SUSPENDED"
              : "PLATFORM_MEMBERSHIP_REACTIVATED",
          entityType: "platform_membership",
          entityId: row.membership_id,
          requestId: params.requestId,
          outcome: "success",
          safeMetadata: {
            targetUserId: row.user_id,
            previousStatus: row.previous_status,
            newStatus: row.new_status,
            reason: params.reason,
          },
        });

        return {
          membershipId: row.membership_id,
          previousStatus: row.previous_status,
          newStatus: row.new_status,
        };
      },
    );
  } catch (err) {
    rethrowBoundaryAppError(err);
  }
}

export async function resendPlatformStaffInvitation(params: {
  platformPool: Pool;
  config: ServerConfig;
  actorUserId: string;
  membershipId: string;
  requestId: string;
  enqueueEmailJob?: EnqueueAuthEmailFn | undefined;
}): Promise<{ invitationId: string; emailDispatched: boolean }> {
  let queuedEmail: AuthEmailQueuePayload | null = null;
  let invId = "";

  try {
    invId = await withUserTransaction(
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
          display_name: string;
          normalized_email: string;
          platform_role: string;
        }>(`SELECT * FROM platform.resend_platform_staff_invitation($1, $2, $3, $4)`, [
          params.membershipId,
          params.actorUserId,
          sha256Hex(rawToken),
          expiresAt.toISOString(),
        ]);
        const row = res.rows[0]!;

        const activationUrl = buildTrustedAppUrl({
          realm: "PLATFORM",
          config: params.config,
          pathWithQuery: `/activate-account?token=${encodeURIComponent(rawToken)}`,
        });

        queuedEmail = await queueAuthEmailNotification({
          client,
          config: params.config,
          realm: "PLATFORM",
          tenantId: null,
          templateKey: "PLATFORM_INVITATION",
          toEmail: row.normalized_email,
          recipientName: row.display_name,
          brandName: "Plantivo Console",
          actionUrl: activationUrl,
          ttlLabel: `${params.config.ACCOUNT_INVITATION_TTL_HOURS} hours`,
          detailLine: row.platform_role,
          requestId: params.requestId,
        });

        await recordAuditEvent(client, {
          scope: "PLATFORM",
          actorUserId: params.actorUserId,
          actorType: "PLATFORM_ADMIN",
          eventType: "PLATFORM_STAFF_INVITED",
          entityType: "platform_membership",
          entityId: params.membershipId,
          requestId: params.requestId,
          outcome: "success",
          safeMetadata: { resent: true, invitationId: row.invitation_id },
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
  return { invitationId: invId, emailDispatched };
}

export async function revokePlatformStaffInvitation(params: {
  platformPool: Pool;
  actorUserId: string;
  membershipId: string;
  requestId: string;
}) {
  try {
    return await withUserTransaction(
      params.platformPool,
      params.actorUserId,
      async ({ client }) => {
        const res = await client.query<{ invitation_id: string; user_id: string }>(
          `SELECT * FROM platform.revoke_platform_staff_invitation($1)`,
          [params.membershipId],
        );
        const row = res.rows[0]!;
        await recordAuditEvent(client, {
          scope: "PLATFORM",
          actorUserId: params.actorUserId,
          actorType: "PLATFORM_ADMIN",
          eventType: "TENANT_ADMIN_INVITE_REVOKED",
          entityType: "platform_invitation",
          entityId: row.invitation_id,
          requestId: params.requestId,
          outcome: "success",
          safeMetadata: { targetMembershipId: params.membershipId },
        });
        return { invitationId: row.invitation_id, revoked: true };
      },
    );
  } catch (err) {
    rethrowBoundaryAppError(err);
  }
}

export async function revokeAllPlatformMemberSessions(params: {
  platformPool: Pool;
  actorUserId: string;
  membershipId: string;
  requestId: string;
}) {
  return withUserTransaction(params.platformPool, params.actorUserId, async ({ client }) => {
    const memberRes = await client.query<{ user_id: string }>(
      `SELECT user_id FROM platform.platform_memberships WHERE id = $1 LIMIT 1`,
      [params.membershipId],
    );
    const target = memberRes.rows[0];
    if (!target) {
      throw new AppError({
        statusCode: 404,
        code: "NOT_FOUND",
        message: "Platform membership not found.",
      });
    }

    const revRes = await client.query<{ count: string }>(
      `SELECT identity.revoke_sessions_in_realm('PLATFORM', $1, 'ADMIN_REVOKED', NULL)::text AS count`,
      [target.user_id],
    );
    const revokedCount = Number(revRes.rows[0]?.count ?? "0");

    await recordAuditEvent(client, {
      scope: "PLATFORM",
      actorUserId: params.actorUserId,
      actorType: "PLATFORM_ADMIN",
      eventType: "PLATFORM_SESSION_REVOKED",
      entityType: "platform_membership",
      entityId: params.membershipId,
      requestId: params.requestId,
      outcome: "success",
      safeMetadata: { targetUserId: target.user_id, revokedCount },
    });

    return { membershipId: params.membershipId, revokedCount };
  });
}
