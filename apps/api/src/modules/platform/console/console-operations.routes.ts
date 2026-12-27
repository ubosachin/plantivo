import { evaluatePlatformPermission, getPlatformRolePermissions } from "@plantivo/authorization";
import { recordAuditEvent, withUserTransaction } from "@plantivo/database";
import {
  exportReportSchema,
  invitePlatformStaffSchema,
  membershipStatusUpdateSchema,
  retryJobSchema,
  updatePlatformRoleSchema,
  updatePlatformSettingsSchema,
} from "@plantivo/validation";
import { Router } from "express";

import { AppError, okEnvelope } from "../../../common/errors.js";
import {
  getBackgroundJobDetail,
  getPlatformSystemHealth,
  listBackgroundJobs,
  retryBackgroundJob,
} from "../monitoring/monitoring.service.js";
import {
  getUnreadNotificationCount,
  listPlatformNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from "../notifications/notifications.service.js";
import {
  createOperationalReportExport,
  downloadOperationalExport,
  listAuthorizedOperationalReports,
  previewOperationalReport,
  type ReportCode,
} from "../reports/reports.service.js";
import { buildSafeCsvBuffer } from "../reports/spreadsheet-writer.js";
import { executeGlobalSearch } from "../search/search.service.js";
import {
  getPlatformAuditLogDetail,
  getPlatformSecuritySummary,
  listAllPlatformSessionsAdmin,
  listPlatformAuditLogs,
  listPlatformSecurityEvents,
  revokePlatformSessionByAdmin,
} from "../security/security-audit.service.js";
import {
  getPlatformSettingsState,
  listPlatformSettingsHistory,
  updatePlatformSettingsState,
} from "../settings/settings.service.js";
import {
  getPlatformMemberDetail,
  invitePlatformTeamMember,
  listPlatformTeam,
  resendPlatformStaffInvitation,
  revokeAllPlatformMemberSessions,
  revokePlatformStaffInvitation,
  setPlatformMemberStatus,
  updatePlatformMemberRole,
} from "../team/team.service.js";

import { getConsoleContext, requireConsolePermission } from "./console-auth.middleware.js";
import type { ConsoleRouterDeps } from "./console-organizations.routes.js";
import { getQueryInt, getQueryString, parseUuidParam } from "./console-params.js";

export function createConsoleOperationsRouter(deps: ConsoleRouterDeps): Router {
  const router = Router();
  const guard = (
    perm: Parameters<typeof requireConsolePermission>[1],
    opts?: { requireReauth?: boolean; actionLabel?: string },
  ) =>
    requireConsolePermission({ platformPool: deps.platformPool, config: deps.config }, perm, opts);

  // Platform Team
  router.get("/team", guard("platform.team.read"), async (req, res, next) => {
    try {
      const ctx = getConsoleContext(req);
      const data = await listPlatformTeam({
        platformPool: deps.platformPool,
        actorUserId: ctx.principal.userId,
      });
      res.json(okEnvelope(req.requestId, data));
    } catch (err) {
      next(err);
    }
  });

  router.get("/team/permissions", guard("platform.team.read"), (req, res, next) => {
    try {
      res.json(
        okEnvelope(req.requestId, {
          PLATFORM_OWNER: getPlatformRolePermissions("PLATFORM_OWNER"),
          PLATFORM_ADMIN: getPlatformRolePermissions("PLATFORM_ADMIN"),
          PLATFORM_SUPPORT: getPlatformRolePermissions("PLATFORM_SUPPORT"),
          PLATFORM_BILLING: getPlatformRolePermissions("PLATFORM_BILLING"),
          PLATFORM_AUDITOR: getPlatformRolePermissions("PLATFORM_AUDITOR"),
        }),
      );
    } catch (err) {
      next(err);
    }
  });

  router.get("/team/:membershipId", guard("platform.team.read"), async (req, res, next) => {
    try {
      const ctx = getConsoleContext(req);
      const membershipId = parseUuidParam(req.params.membershipId, "membershipId");
      const data = await getPlatformMemberDetail({
        platformPool: deps.platformPool,
        actorUserId: ctx.principal.userId,
        membershipId,
      });
      res.json(okEnvelope(req.requestId, data));
    } catch (err) {
      next(err);
    }
  });

  router.post(
    "/team/invite",
    guard("platform.team.manage", {
      requireReauth: true,
      actionLabel: "Invite Platform Team Member",
    }),
    async (req, res, next) => {
      try {
        const ctx = getConsoleContext(req);
        const input = invitePlatformStaffSchema.parse(req.body ?? {});
        const data = await invitePlatformTeamMember({
          platformPool: deps.platformPool,
          config: deps.config,
          actorUserId: ctx.principal.userId,
          actorRole: ctx.principal.platformRole,
          input,
          requestId: req.requestId,
          enqueueEmailJob: deps.enqueueEmailJob,
        });
        res.status(201).json(okEnvelope(req.requestId, data));
      } catch (err) {
        next(err);
      }
    },
  );

  router.patch(
    "/team/:membershipId/role",
    guard("platform.team.manage", {
      requireReauth: true,
      actionLabel: "Update Platform Member Role",
    }),
    async (req, res, next) => {
      try {
        const ctx = getConsoleContext(req);
        const membershipId = parseUuidParam(req.params.membershipId, "membershipId");
        const input = updatePlatformRoleSchema.parse(req.body ?? {});
        const data = await updatePlatformMemberRole({
          platformPool: deps.platformPool,
          actorUserId: ctx.principal.userId,
          actorRole: ctx.principal.platformRole,
          membershipId,
          newRole: input.platformRole,
          reason: input.reason,
          requestId: req.requestId,
        });
        res.json(okEnvelope(req.requestId, data));
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    "/team/:membershipId/status",
    guard("platform.team.manage", {
      requireReauth: true,
      actionLabel: "Update Platform Member Status",
    }),
    async (req, res, next) => {
      try {
        const ctx = getConsoleContext(req);
        const membershipId = parseUuidParam(req.params.membershipId, "membershipId");
        const input = membershipStatusUpdateSchema.parse(req.body ?? {});
        const data = await setPlatformMemberStatus({
          platformPool: deps.platformPool,
          actorUserId: ctx.principal.userId,
          membershipId,
          nextStatus: input.status,
          reason: input.reason,
          requestId: req.requestId,
        });
        res.json(okEnvelope(req.requestId, data));
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    "/team/:membershipId/revoke-sessions",
    guard("platform.sessions.revoke", {
      requireReauth: true,
      actionLabel: "Revoke All Platform Member Sessions",
    }),
    async (req, res, next) => {
      try {
        const ctx = getConsoleContext(req);
        const membershipId = parseUuidParam(req.params.membershipId, "membershipId");
        const data = await revokeAllPlatformMemberSessions({
          platformPool: deps.platformPool,
          actorUserId: ctx.principal.userId,
          membershipId,
          requestId: req.requestId,
        });
        res.json(okEnvelope(req.requestId, data));
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    "/team/invitations/:invitationId/resend",
    guard("platform.team.manage"),
    async (req, res, next) => {
      try {
        const ctx = getConsoleContext(req);
        const membershipOrInvId = parseUuidParam(req.params.invitationId, "invitationId");
        const members = await listPlatformTeam({
          platformPool: deps.platformPool,
          actorUserId: ctx.principal.userId,
        });
        const member = members.find(
          (m) => m.invitationId === membershipOrInvId || m.membershipId === membershipOrInvId,
        );
        if (!member) {
          throw new AppError({
            statusCode: 404,
            code: "NOT_FOUND",
            message: "Platform staff invitation was not found.",
          });
        }
        const data = await resendPlatformStaffInvitation({
          platformPool: deps.platformPool,
          config: deps.config,
          actorUserId: ctx.principal.userId,
          membershipId: member.membershipId,
          requestId: req.requestId,
          enqueueEmailJob: deps.enqueueEmailJob,
        });
        res.json(okEnvelope(req.requestId, data));
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    "/team/invitations/:invitationId/revoke",
    guard("platform.team.manage", {
      requireReauth: true,
      actionLabel: "Revoke Platform Staff Invitation",
    }),
    async (req, res, next) => {
      try {
        const ctx = getConsoleContext(req);
        const membershipOrInvId = parseUuidParam(req.params.invitationId, "invitationId");
        const members = await listPlatformTeam({
          platformPool: deps.platformPool,
          actorUserId: ctx.principal.userId,
        });
        const member = members.find(
          (m) => m.invitationId === membershipOrInvId || m.membershipId === membershipOrInvId,
        );
        if (!member) {
          throw new AppError({
            statusCode: 404,
            code: "NOT_FOUND",
            message: "Platform staff invitation was not found.",
          });
        }
        const data = await revokePlatformStaffInvitation({
          platformPool: deps.platformPool,
          actorUserId: ctx.principal.userId,
          membershipId: member.membershipId,
          requestId: req.requestId,
        });
        res.json(okEnvelope(req.requestId, data));
      } catch (err) {
        next(err);
      }
    },
  );

  // Notifications & Global Search
  router.get("/notifications", guard("platform.notifications.read"), async (req, res, next) => {
    try {
      const ctx = getConsoleContext(req);
      const unreadRaw = getQueryString(req.query.unreadOnly);
      const data = await listPlatformNotifications({
        platformPool: deps.platformPool,
        actorUserId: ctx.principal.userId,
        actorRole: ctx.principal.platformRole,
        platformMembershipId: ctx.platformMembershipId,
        category: getQueryString(req.query.category),
        severity: getQueryString(req.query.severity),
        unreadOnly: unreadRaw === "true" || unreadRaw === "1",
        page: getQueryInt(req.query.page),
        pageSize: getQueryInt(req.query.pageSize),
      });
      res.json(okEnvelope(req.requestId, data));
    } catch (err) {
      next(err);
    }
  });

  router.get(
    "/notifications/unread-count",
    guard("platform.notifications.read"),
    async (req, res, next) => {
      try {
        const ctx = getConsoleContext(req);
        const data = await getUnreadNotificationCount({
          platformPool: deps.platformPool,
          actorUserId: ctx.principal.userId,
          actorRole: ctx.principal.platformRole,
          platformMembershipId: ctx.platformMembershipId,
        });
        res.json(okEnvelope(req.requestId, data));
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    "/notifications/:notificationId/read",
    guard("platform.notifications.manage"),
    async (req, res, next) => {
      try {
        const ctx = getConsoleContext(req);
        const notificationId = parseUuidParam(req.params.notificationId, "notificationId");
        const data = await markNotificationRead({
          platformPool: deps.platformPool,
          actorUserId: ctx.principal.userId,
          actorRole: ctx.principal.platformRole,
          platformMembershipId: ctx.platformMembershipId,
          notificationId,
        });
        res.json(okEnvelope(req.requestId, data));
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    "/notifications/read-all",
    guard("platform.notifications.manage"),
    async (req, res, next) => {
      try {
        const ctx = getConsoleContext(req);
        const data = await markAllNotificationsRead({
          platformPool: deps.platformPool,
          actorUserId: ctx.principal.userId,
          actorRole: ctx.principal.platformRole,
          platformMembershipId: ctx.platformMembershipId,
        });
        res.json(okEnvelope(req.requestId, data));
      } catch (err) {
        next(err);
      }
    },
  );

  router.get("/search", guard("platform.search.read"), async (req, res, next) => {
    try {
      const ctx = getConsoleContext(req);
      const data = await executeGlobalSearch({
        platformPool: deps.platformPool,
        actorUserId: ctx.principal.userId,
        actorRole: ctx.principal.platformRole,
        query: getQueryString(req.query.q) ?? "",
      });
      res.json(okEnvelope(req.requestId, data));
    } catch (err) {
      next(err);
    }
  });

  // Security, Active Sessions & Audit Logs
  router.get("/security/summary", guard("platform.security.read"), async (req, res, next) => {
    try {
      const ctx = getConsoleContext(req);
      const data = await getPlatformSecuritySummary({
        platformPool: deps.platformPool,
        actorUserId: ctx.principal.userId,
      });
      res.json(okEnvelope(req.requestId, data));
    } catch (err) {
      next(err);
    }
  });

  router.get("/security/events", guard("platform.security.read"), async (req, res, next) => {
    try {
      const ctx = getConsoleContext(req);
      const actorId = getQueryString(req.query.actorId);
      if (actorId) parseUuidParam(actorId, "actorId");
      const data = await listPlatformSecurityEvents({
        platformPool: deps.platformPool,
        actorUserId: ctx.principal.userId,
        eventType: getQueryString(req.query.eventType),
        severity: getQueryString(req.query.severity),
        actorId,
        from: getQueryString(req.query.from),
        to: getQueryString(req.query.to),
        page: getQueryInt(req.query.page),
        pageSize: getQueryInt(req.query.pageSize),
      });
      res.json(okEnvelope(req.requestId, data));
    } catch (err) {
      next(err);
    }
  });

  router.get("/security/sessions", guard("platform.security.read"), async (req, res, next) => {
    try {
      const ctx = getConsoleContext(req);
      const data = await listAllPlatformSessionsAdmin({
        platformPool: deps.platformPool,
        actorUserId: ctx.principal.userId,
        currentSessionId: ctx.sessionId,
      });
      res.json(okEnvelope(req.requestId, data));
    } catch (err) {
      next(err);
    }
  });

  router.post(
    "/security/sessions/:sessionId/revoke",
    guard("platform.sessions.revoke", {
      requireReauth: true,
      actionLabel: "Revoke Platform Console Session",
    }),
    async (req, res, next) => {
      try {
        const ctx = getConsoleContext(req);
        const sessionId = parseUuidParam(req.params.sessionId, "sessionId");
        const data = await revokePlatformSessionByAdmin({
          platformPool: deps.platformPool,
          actorUserId: ctx.principal.userId,
          sessionId,
          requestId: req.requestId,
        });
        res.json(okEnvelope(req.requestId, data));
      } catch (err) {
        next(err);
      }
    },
  );

  router.get("/audit-logs", guard("platform.audit.read"), async (req, res, next) => {
    try {
      const ctx = getConsoleContext(req);
      const tenantId = getQueryString(req.query.tenantId);
      const actorId = getQueryString(req.query.actorId);
      if (tenantId) parseUuidParam(tenantId, "tenantId");
      if (actorId) parseUuidParam(actorId, "actorId");
      const rawOutcome = getQueryString(req.query.outcome);
      const outcome =
        rawOutcome === "success" || rawOutcome === "denied" || rawOutcome === "failure"
          ? rawOutcome
          : undefined;
      const data = await listPlatformAuditLogs({
        platformPool: deps.platformPool,
        actorUserId: ctx.principal.userId,
        tenantId,
        actorId,
        action: getQueryString(req.query.action),
        outcome,
        from: getQueryString(req.query.from),
        to: getQueryString(req.query.to),
        page: getQueryInt(req.query.page),
        pageSize: getQueryInt(req.query.pageSize),
      });
      res.json(okEnvelope(req.requestId, data));
    } catch (err) {
      next(err);
    }
  });

  router.get("/audit-logs/export", guard("platform.audit.read"), async (req, res, next) => {
    try {
      const ctx = getConsoleContext(req);
      const exportDecision = evaluatePlatformPermission(
        ctx.principal,
        "platform.reports.export",
        "export platform audit logs",
      );
      if (!exportDecision.allowed) {
        throw new AppError({
          statusCode: 403,
          code: "UNAUTHORIZED",
          message: exportDecision.reason,
        });
      }

      const tenantId = getQueryString(req.query.tenantId);
      const actorId = getQueryString(req.query.actorId);
      if (tenantId) parseUuidParam(tenantId, "tenantId");
      if (actorId) parseUuidParam(actorId, "actorId");

      const data = await listPlatformAuditLogs({
        platformPool: deps.platformPool,
        actorUserId: ctx.principal.userId,
        tenantId,
        actorId,
        action: getQueryString(req.query.action),
        from: getQueryString(req.query.from),
        to: getQueryString(req.query.to),
        page: 1,
        pageSize: 100,
      });

      const csv = buildSafeCsvBuffer(
        [
          { key: "createdAt", label: "Timestamp" },
          { key: "eventType", label: "Action" },
          { key: "outcome", label: "Outcome" },
          { key: "actorEmail", label: "Actor Email" },
          { key: "actorRole", label: "Role" },
          { key: "targetTenantName", label: "Target Organization" },
          { key: "entityType", label: "Entity Type" },
          { key: "reason", label: "Reason" },
          { key: "requestId", label: "Request ID" },
        ],
        data.items.map((i) => ({
          createdAt: i.createdAt,
          eventType: i.eventType,
          outcome: i.outcome,
          actorEmail: i.actorEmail ?? "",
          actorRole: i.actorRole ?? "",
          targetTenantName: i.targetTenantName ?? "",
          entityType: i.entityType,
          reason: i.reason ?? "",
          requestId: i.requestId,
        })),
      );

      await withUserTransaction(deps.platformPool, ctx.principal.userId, async ({ client }) => {
        await recordAuditEvent(client, {
          scope: "PLATFORM",
          actorUserId: ctx.principal.userId,
          actorType: "PLATFORM_ADMIN",
          eventType: "PLATFORM_REPORT_EXPORTED",
          entityType: "platform_audit_logs",
          entityId: "audit_csv_export",
          requestId: req.requestId,
          outcome: "success",
          safeMetadata: { rowCount: data.items.length, format: "csv" },
        });
      });

      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="plantivo-platform-audit-logs.csv"`,
      );
      res.setHeader("Cache-Control", "no-store");
      res.send(csv);
    } catch (err) {
      next(err);
    }
  });

  router.get("/audit-logs/:eventId", guard("platform.audit.read"), async (req, res, next) => {
    try {
      const ctx = getConsoleContext(req);
      const eventId = parseUuidParam(req.params.eventId, "eventId");
      const data = await getPlatformAuditLogDetail({
        platformPool: deps.platformPool,
        actorUserId: ctx.principal.userId,
        eventId,
      });
      res.json(okEnvelope(req.requestId, data));
    } catch (err) {
      next(err);
    }
  });

  // System Health, Background Jobs & Platform Settings
  router.get("/system/health", guard("platform.system.read"), async (req, res, next) => {
    try {
      const ctx = getConsoleContext(req);
      const data = await getPlatformSystemHealth({
        platformPool: deps.platformPool,
        config: deps.config,
        actorUserId: ctx.principal.userId,
      });
      res.json(okEnvelope(req.requestId, data));
    } catch (err) {
      next(err);
    }
  });

  router.get("/system/jobs", guard("platform.system.read"), async (req, res, next) => {
    try {
      const ctx = getConsoleContext(req);
      const tenantId = getQueryString(req.query.tenantId);
      if (tenantId) parseUuidParam(tenantId, "tenantId");
      const data = await listBackgroundJobs({
        platformPool: deps.platformPool,
        actorUserId: ctx.principal.userId,
        queueName: getQueryString(req.query.queueName),
        status: getQueryString(req.query.status),
        tenantId,
        limit: getQueryInt(req.query.limit),
      });
      res.json(okEnvelope(req.requestId, data));
    } catch (err) {
      next(err);
    }
  });

  router.get("/system/jobs/:jobId", guard("platform.system.read"), async (req, res, next) => {
    try {
      const ctx = getConsoleContext(req);
      const jobId = parseUuidParam(req.params.jobId, "jobId");
      const data = await getBackgroundJobDetail({
        platformPool: deps.platformPool,
        actorUserId: ctx.principal.userId,
        jobId,
      });
      res.json(okEnvelope(req.requestId, data));
    } catch (err) {
      next(err);
    }
  });

  router.post("/system/jobs/:jobId/retry", guard("platform.jobs.retry"), async (req, res, next) => {
    try {
      const ctx = getConsoleContext(req);
      const jobId = parseUuidParam(req.params.jobId, "jobId");
      const input = retryJobSchema.parse(req.body ?? {});
      const data = await retryBackgroundJob({
        platformPool: deps.platformPool,
        actorUserId: ctx.principal.userId,
        jobId,
        queueName: input.queueName,
        reason: input.reason,
        requestId: req.requestId,
      });
      res.json(okEnvelope(req.requestId, data));
    } catch (err) {
      next(err);
    }
  });

  router.get("/settings", guard("platform.settings.read"), async (req, res, next) => {
    try {
      const ctx = getConsoleContext(req);
      const data = await getPlatformSettingsState({
        platformPool: deps.platformPool,
        config: deps.config,
        actorUserId: ctx.principal.userId,
      });
      res.json(okEnvelope(req.requestId, data));
    } catch (err) {
      next(err);
    }
  });

  router.patch(
    "/settings",
    guard("platform.settings.update", {
      requireReauth: true,
      actionLabel: "Update Global Platform Settings",
    }),
    async (req, res, next) => {
      try {
        const ctx = getConsoleContext(req);
        const input = updatePlatformSettingsSchema.parse(req.body ?? {});
        const data = await updatePlatformSettingsState({
          platformPool: deps.platformPool,
          config: deps.config,
          actorUserId: ctx.principal.userId,
          actorRole: ctx.principal.platformRole,
          input,
          requestId: req.requestId,
        });
        res.json(okEnvelope(req.requestId, data));
      } catch (err) {
        next(err);
      }
    },
  );

  router.get("/settings/history", guard("platform.settings.read"), async (req, res, next) => {
    try {
      const ctx = getConsoleContext(req);
      const data = await listPlatformSettingsHistory({
        platformPool: deps.platformPool,
        actorUserId: ctx.principal.userId,
        settingKey: getQueryString(req.query.settingKey),
        page: getQueryInt(req.query.page),
        pageSize: getQueryInt(req.query.pageSize),
      });
      res.json(okEnvelope(req.requestId, data));
    } catch (err) {
      next(err);
    }
  });

  // Operational Reports & Exports
  router.get("/reports", guard("platform.reports.read"), (req, res, next) => {
    try {
      const ctx = getConsoleContext(req);
      const data = listAuthorizedOperationalReports(ctx.principal);
      res.json(okEnvelope(req.requestId, data));
    } catch (err) {
      next(err);
    }
  });

  router.get(
    "/reports/:reportCode/preview",
    guard("platform.reports.read"),
    async (req, res, next) => {
      try {
        const ctx = getConsoleContext(req);
        const tenantId = getQueryString(req.query.tenantId);
        if (tenantId) parseUuidParam(tenantId, "tenantId");
        const data = await previewOperationalReport({
          platformPool: deps.platformPool,
          principal: ctx.principal,
          reportCode: String(req.params.reportCode ?? "") as ReportCode,
          filters: {
            tenantId,
            status: getQueryString(req.query.status),
            from: getQueryString(req.query.from),
            to: getQueryString(req.query.to),
          },
        });
        res.json(okEnvelope(req.requestId, data));
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    "/reports/:reportCode/export",
    guard("platform.reports.export"),
    async (req, res, next) => {
      try {
        const ctx = getConsoleContext(req);
        const input = exportReportSchema.parse(req.body ?? {});
        const data = await createOperationalReportExport({
          platformPool: deps.platformPool,
          config: deps.config,
          principal: ctx.principal,
          platformMembershipId: ctx.platformMembershipId,
          reportCode: String(req.params.reportCode ?? "") as ReportCode,
          input,
          requestId: req.requestId,
        });
        res.status(201).json(okEnvelope(req.requestId, data));
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    "/exports/:exportId/download",
    guard("platform.reports.export"),
    async (req, res, next) => {
      try {
        const ctx = getConsoleContext(req);
        const exportId = parseUuidParam(req.params.exportId, "exportId");
        const file = await downloadOperationalExport({
          platformPool: deps.platformPool,
          config: deps.config,
          principal: ctx.principal,
          exportId,
        });
        res.setHeader("Content-Type", file.contentType);
        res.setHeader("Content-Disposition", `attachment; filename="${file.fileName}"`);
        res.setHeader("Cache-Control", "no-store");
        res.send(file.body);
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
