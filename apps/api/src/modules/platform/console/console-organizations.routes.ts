import { evaluatePlatformPermission } from "@plantivo/authorization";
import type { ServerConfig } from "@plantivo/config/server";
import { withUserTransaction } from "@plantivo/database";
import {
  dashboardRangeQuerySchema,
  inviteTenantAdminSchema,
  membershipReasonSchema,
  membershipStatusUpdateSchema,
  provisionTenantSchema,
  tenantArchiveSchema,
  tenantListQuerySchema,
  tenantReactivateSchema,
  tenantSlugSchema,
  tenantSuspendSchema,
  updateTenantMetadataSchema,
  validatePlatformSubdomainSlug,
} from "@plantivo/validation";
import { Router } from "express";
import type { Pool } from "pg";

import { AppError, okEnvelope } from "../../../common/errors.js";
import type { EnqueueAuthEmailFn } from "../../auth/shared/notifications/email-queue.service.js";
import {
  inviteTenantAdministrator,
  listClientAdministrators,
  resendTenantAdminInvitation,
  revokeTenantAdminInvitation,
  setTenantAdminMembershipStatus,
} from "../administrators/administrators.service.js";
import {
  getDashboardAlerts,
  getDashboardModuleAdoption,
  getDashboardPlanDistribution,
  getDashboardSummary,
  getDashboardTrends,
} from "../dashboard/dashboard.service.js";
import {
  getOrganizationDetail,
  listOrganizations,
  transitionOrganizationLifecycle,
  updateOrganizationMetadata,
} from "../organizations/organizations.service.js";
import { provisionTenantOrganization } from "../provisioning/provisioning.service.js";

import { getConsoleContext, requireConsolePermission } from "./console-auth.middleware.js";
import { getQueryInt, getQueryString, parseUuidParam } from "./console-params.js";

export interface ConsoleRouterDeps {
  platformPool: Pool;
  config: ServerConfig;
  enqueueEmailJob?: EnqueueAuthEmailFn | undefined;
}

export function createConsoleOrganizationsRouter(deps: ConsoleRouterDeps): Router {
  const router = Router();
  const guard = (
    perm: Parameters<typeof requireConsolePermission>[1],
    opts?: { requireReauth?: boolean; actionLabel?: string },
  ) =>
    requireConsolePermission({ platformPool: deps.platformPool, config: deps.config }, perm, opts);

  // Dashboard & Analytics
  router.get("/dashboard/summary", guard("platform.dashboard.read"), async (req, res, next) => {
    try {
      const ctx = getConsoleContext(req);
      const q = dashboardRangeQuerySchema.parse(req.query);
      const data = await getDashboardSummary({
        platformPool: deps.platformPool,
        actorUserId: ctx.principal.userId,
        actorRole: ctx.principal.platformRole,
        platformMembershipId: ctx.platformMembershipId,
        preset: q.preset,
        from: q.from,
        to: q.to,
      });
      res.json(okEnvelope(req.requestId, data));
    } catch (err) {
      next(err);
    }
  });

  router.get("/dashboard/trends", guard("platform.dashboard.read"), async (req, res, next) => {
    try {
      const ctx = getConsoleContext(req);
      const q = dashboardRangeQuerySchema.parse(req.query);
      const data = await getDashboardTrends({
        platformPool: deps.platformPool,
        actorUserId: ctx.principal.userId,
        preset: q.preset,
        from: q.from,
        to: q.to,
      });
      res.json(okEnvelope(req.requestId, data));
    } catch (err) {
      next(err);
    }
  });

  router.get(
    "/dashboard/plan-distribution",
    guard("platform.subscriptions.read"),
    async (req, res, next) => {
      try {
        const ctx = getConsoleContext(req);
        const data = await getDashboardPlanDistribution({
          platformPool: deps.platformPool,
          actorUserId: ctx.principal.userId,
        });
        res.json(okEnvelope(req.requestId, data));
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    "/dashboard/module-adoption",
    guard("platform.modules.read"),
    async (req, res, next) => {
      try {
        const ctx = getConsoleContext(req);
        const data = await getDashboardModuleAdoption({
          platformPool: deps.platformPool,
          actorUserId: ctx.principal.userId,
        });
        res.json(okEnvelope(req.requestId, data));
      } catch (err) {
        next(err);
      }
    },
  );

  router.get("/dashboard/alerts", guard("platform.notifications.read"), async (req, res, next) => {
    try {
      const ctx = getConsoleContext(req);
      const data = await getDashboardAlerts({
        platformPool: deps.platformPool,
        actorUserId: ctx.principal.userId,
        actorRole: ctx.principal.platformRole,
        platformMembershipId: ctx.platformMembershipId,
      });
      res.json(okEnvelope(req.requestId, data));
    } catch (err) {
      next(err);
    }
  });

  // Availability check for organization creation wizard
  router.get(
    "/tenants/check-availability",
    guard("platform.tenants.create"),
    async (req, res, next) => {
      try {
        const ctx = getConsoleContext(req);
        const slug = getQueryString(req.query.slug);
        const tenantCode = getQueryString(req.query.tenantCode)?.toUpperCase();
        const subdomainSlug = getQueryString(req.query.subdomainSlug);

        const data = await withUserTransaction(
          deps.platformPool,
          ctx.principal.userId,
          async ({ client }) => {
            let slugAvailable = true;
            let tenantCodeAvailable = true;
            let subdomainAvailable = true;
            let proposedHostname: string | null = null;

            if (slug) {
              const parsedSlug = tenantSlugSchema.safeParse(slug);
              if (!parsedSlug.success) {
                slugAvailable = false;
              } else {
                const r = await client.query<{ id: string }>(
                  `SELECT id FROM platform.tenants WHERE lower(slug) = lower($1) LIMIT 1`,
                  [parsedSlug.data],
                );
                slugAvailable = r.rows.length === 0;
              }
            }

            if (tenantCode) {
              const r = await client.query<{ id: string }>(
                `SELECT id FROM platform.tenants WHERE upper(tenant_code) = upper($1) LIMIT 1`,
                [tenantCode],
              );
              tenantCodeAvailable = r.rows.length === 0;
            }

            if (subdomainSlug) {
              const parsedSub = tenantSlugSchema.safeParse(subdomainSlug);
              if (!parsedSub.success || !validatePlatformSubdomainSlug(subdomainSlug)) {
                subdomainAvailable = false;
              } else {
                proposedHostname = `${parsedSub.data}.${deps.config.PLATFORM_BASE_DOMAIN}`;
                const r = await client.query<{ id: string }>(
                  `SELECT id FROM platform.tenant_domains WHERE lower(hostname) = lower($1) LIMIT 1`,
                  [proposedHostname],
                );
                subdomainAvailable = r.rows.length === 0;
              }
            }

            return { slugAvailable, tenantCodeAvailable, subdomainAvailable, proposedHostname };
          },
        );
        res.json(okEnvelope(req.requestId, data));
      } catch (err) {
        next(err);
      }
    },
  );

  // Organizations directory & lifecycle
  router.get("/tenants", guard("platform.tenants.read"), async (req, res, next) => {
    try {
      const ctx = getConsoleContext(req);
      const query = tenantListQuerySchema.parse(req.query);
      const data = await listOrganizations({
        platformPool: deps.platformPool,
        actorUserId: ctx.principal.userId,
        query,
      });
      res.json(okEnvelope(req.requestId, data));
    } catch (err) {
      next(err);
    }
  });

  router.post(
    "/tenants/provision",
    guard("platform.tenants.create", {
      requireReauth: true,
      actionLabel: "Provision Organization",
    }),
    async (req, res, next) => {
      try {
        const ctx = getConsoleContext(req);
        const input = provisionTenantSchema.parse(req.body ?? {});
        const result = await provisionTenantOrganization({
          platformPool: deps.platformPool,
          config: deps.config,
          actorUserId: ctx.principal.userId,
          input,
          requestId: req.requestId,
          enqueueEmailJob: deps.enqueueEmailJob,
        });
        res.status(result.idempotentReplay ? 200 : 201).json(okEnvelope(req.requestId, result));
      } catch (err) {
        next(err);
      }
    },
  );

  router.get("/tenants/:tenantId", guard("platform.tenants.read"), async (req, res, next) => {
    try {
      const ctx = getConsoleContext(req);
      const tenantId = parseUuidParam(req.params.tenantId, "tenantId");
      const detail = await getOrganizationDetail({
        platformPool: deps.platformPool,
        actorUserId: ctx.principal.userId,
        tenantId,
      });

      const canViewAdmins = evaluatePlatformPermission(
        ctx.principal,
        "platform.tenant_admins.read",
      ).allowed;
      const canViewAudit = evaluatePlatformPermission(ctx.principal, "platform.audit.read").allowed;
      const canViewSecurity = evaluatePlatformPermission(
        ctx.principal,
        "platform.security.read",
      ).allowed;

      res.json(
        okEnvelope(req.requestId, {
          ...detail,
          administrators: canViewAdmins ? detail.administrators : [],
          recentActivity: canViewAudit ? detail.recentActivity : [],
          securitySummary: canViewSecurity
            ? detail.securitySummary
            : {
                ...detail.securitySummary,
                recentEvents: [],
              },
        }),
      );
    } catch (err) {
      next(err);
    }
  });

  router.patch("/tenants/:tenantId", guard("platform.tenants.update"), async (req, res, next) => {
    try {
      const ctx = getConsoleContext(req);
      const tenantId = parseUuidParam(req.params.tenantId, "tenantId");
      const input = updateTenantMetadataSchema.parse(req.body ?? {});
      const updated = await updateOrganizationMetadata({
        platformPool: deps.platformPool,
        actorUserId: ctx.principal.userId,
        tenantId,
        input,
        requestId: req.requestId,
      });
      res.json(okEnvelope(req.requestId, updated));
    } catch (err) {
      next(err);
    }
  });

  router.post(
    "/tenants/:tenantId/suspend",
    guard("platform.tenants.suspend", {
      requireReauth: true,
      actionLabel: "Suspend Organization",
    }),
    async (req, res, next) => {
      try {
        const ctx = getConsoleContext(req);
        const tenantId = parseUuidParam(req.params.tenantId, "tenantId");
        const input = tenantSuspendSchema.parse(req.body ?? {});
        const data = await transitionOrganizationLifecycle({
          platformPool: deps.platformPool,
          config: deps.config,
          actorUserId: ctx.principal.userId,
          tenantId,
          targetStatus: "SUSPENDED",
          confirmOrganizationName: input.confirmOrganizationName,
          reason: input.reason,
          referenceCode: input.referenceCode,
          expectedVersion: input.expectedVersion,
          requestId: req.requestId,
        });
        res.json(okEnvelope(req.requestId, data));
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    "/tenants/:tenantId/reactivate",
    guard("platform.tenants.reactivate", {
      requireReauth: true,
      actionLabel: "Reactivate Organization",
    }),
    async (req, res, next) => {
      try {
        const ctx = getConsoleContext(req);
        const tenantId = parseUuidParam(req.params.tenantId, "tenantId");
        const input = tenantReactivateSchema.parse(req.body ?? {});
        const data = await transitionOrganizationLifecycle({
          platformPool: deps.platformPool,
          config: deps.config,
          actorUserId: ctx.principal.userId,
          tenantId,
          targetStatus: input.targetStatus,
          reason: input.reason,
          expectedVersion: input.expectedVersion,
          requestId: req.requestId,
        });
        res.json(okEnvelope(req.requestId, data));
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    "/tenants/:tenantId/archive",
    guard("platform.tenants.archive", {
      requireReauth: true,
      actionLabel: "Archive Organization",
    }),
    async (req, res, next) => {
      try {
        const ctx = getConsoleContext(req);
        const tenantId = parseUuidParam(req.params.tenantId, "tenantId");
        const input = tenantArchiveSchema.parse(req.body ?? {});
        const data = await transitionOrganizationLifecycle({
          platformPool: deps.platformPool,
          config: deps.config,
          actorUserId: ctx.principal.userId,
          tenantId,
          targetStatus: "ARCHIVED",
          confirmOrganizationName: input.confirmOrganizationName,
          reason: input.reason,
          expectedVersion: input.expectedVersion,
          requestId: req.requestId,
        });
        res.json(okEnvelope(req.requestId, data));
      } catch (err) {
        next(err);
      }
    },
  );

  // Scoped organization detail tabs
  router.get(
    "/tenants/:tenantId/companies",
    guard("platform.tenants.read"),
    async (req, res, next) => {
      try {
        const ctx = getConsoleContext(req);
        const tenantId = parseUuidParam(req.params.tenantId, "tenantId");
        const detail = await getOrganizationDetail({
          platformPool: deps.platformPool,
          actorUserId: ctx.principal.userId,
          tenantId,
        });
        res.json(okEnvelope(req.requestId, detail.companies));
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    "/tenants/:tenantId/administrators",
    guard("platform.tenant_admins.read"),
    async (req, res, next) => {
      try {
        const ctx = getConsoleContext(req);
        const tenantId = parseUuidParam(req.params.tenantId, "tenantId");
        const detail = await getOrganizationDetail({
          platformPool: deps.platformPool,
          actorUserId: ctx.principal.userId,
          tenantId,
        });
        res.json(okEnvelope(req.requestId, detail.administrators));
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    "/tenants/:tenantId/subscription",
    guard("platform.subscriptions.read"),
    async (req, res, next) => {
      try {
        const ctx = getConsoleContext(req);
        const tenantId = parseUuidParam(req.params.tenantId, "tenantId");
        const detail = await getOrganizationDetail({
          platformPool: deps.platformPool,
          actorUserId: ctx.principal.userId,
          tenantId,
        });
        res.json(okEnvelope(req.requestId, detail.subscription));
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    "/tenants/:tenantId/modules",
    guard("platform.modules.read"),
    async (req, res, next) => {
      try {
        const ctx = getConsoleContext(req);
        const tenantId = parseUuidParam(req.params.tenantId, "tenantId");
        const detail = await getOrganizationDetail({
          platformPool: deps.platformPool,
          actorUserId: ctx.principal.userId,
          tenantId,
        });
        res.json(okEnvelope(req.requestId, detail.modules));
      } catch (err) {
        next(err);
      }
    },
  );

  router.get("/tenants/:tenantId/usage", guard("platform.usage.read"), async (req, res, next) => {
    try {
      const ctx = getConsoleContext(req);
      const tenantId = parseUuidParam(req.params.tenantId, "tenantId");
      const detail = await getOrganizationDetail({
        platformPool: deps.platformPool,
        actorUserId: ctx.principal.userId,
        tenantId,
      });
      res.json(okEnvelope(req.requestId, detail.usage));
    } catch (err) {
      next(err);
    }
  });

  router.get(
    "/tenants/:tenantId/domains",
    guard("platform.domains.read"),
    async (req, res, next) => {
      try {
        const ctx = getConsoleContext(req);
        const tenantId = parseUuidParam(req.params.tenantId, "tenantId");
        const detail = await getOrganizationDetail({
          platformPool: deps.platformPool,
          actorUserId: ctx.principal.userId,
          tenantId,
        });
        res.json(okEnvelope(req.requestId, detail.domains));
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    "/tenants/:tenantId/branding",
    guard("platform.branding.read"),
    async (req, res, next) => {
      try {
        const ctx = getConsoleContext(req);
        const tenantId = parseUuidParam(req.params.tenantId, "tenantId");
        const detail = await getOrganizationDetail({
          platformPool: deps.platformPool,
          actorUserId: ctx.principal.userId,
          tenantId,
        });
        res.json(okEnvelope(req.requestId, detail.branding));
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    "/tenants/:tenantId/security-summary",
    guard("platform.security.read"),
    async (req, res, next) => {
      try {
        const ctx = getConsoleContext(req);
        const tenantId = parseUuidParam(req.params.tenantId, "tenantId");
        const detail = await getOrganizationDetail({
          platformPool: deps.platformPool,
          actorUserId: ctx.principal.userId,
          tenantId,
        });
        res.json(okEnvelope(req.requestId, detail.securitySummary));
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    "/tenants/:tenantId/activity",
    guard("platform.audit.read"),
    async (req, res, next) => {
      try {
        const ctx = getConsoleContext(req);
        const tenantId = parseUuidParam(req.params.tenantId, "tenantId");
        const detail = await getOrganizationDetail({
          platformPool: deps.platformPool,
          actorUserId: ctx.principal.userId,
          tenantId,
        });
        res.json(
          okEnvelope(req.requestId, {
            statusHistory: detail.statusHistory,
            recentActivity: detail.recentActivity,
          }),
        );
      } catch (err) {
        next(err);
      }
    },
  );

  // Client Administrators & Invitations
  router.get(
    "/client-administrators",
    guard("platform.tenant_admins.read"),
    async (req, res, next) => {
      try {
        const ctx = getConsoleContext(req);
        const tenantId = getQueryString(req.query.tenantId);
        if (tenantId) parseUuidParam(tenantId, "tenantId");
        const data = await listClientAdministrators({
          platformPool: deps.platformPool,
          actorUserId: ctx.principal.userId,
          tenantId,
          search: getQueryString(req.query.search),
          invitationStatus: getQueryString(req.query.invitationStatus),
          membershipStatus: getQueryString(req.query.membershipStatus),
          page: getQueryInt(req.query.page),
          pageSize: getQueryInt(req.query.pageSize),
        });
        res.json(okEnvelope(req.requestId, data));
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    "/tenants/:tenantId/administrators/invite",
    guard("platform.tenant_admins.invite", {
      requireReauth: true,
      actionLabel: "Invite Client Administrator",
    }),
    async (req, res, next) => {
      try {
        const ctx = getConsoleContext(req);
        const tenantId = parseUuidParam(req.params.tenantId, "tenantId");
        const input = inviteTenantAdminSchema.parse(req.body ?? {});
        const data = await inviteTenantAdministrator({
          platformPool: deps.platformPool,
          config: deps.config,
          actorUserId: ctx.principal.userId,
          tenantId,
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

  router.post(
    "/invitations/:invitationId/resend",
    guard("platform.tenant_admins.resend"),
    async (req, res, next) => {
      try {
        const ctx = getConsoleContext(req);
        const invitationId = parseUuidParam(req.params.invitationId, "invitationId");
        const data = await resendTenantAdminInvitation({
          platformPool: deps.platformPool,
          config: deps.config,
          actorUserId: ctx.principal.userId,
          invitationId,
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
    "/invitations/:invitationId/revoke",
    guard("platform.tenant_admins.revoke", {
      requireReauth: true,
      actionLabel: "Revoke Client Administrator Invitation",
    }),
    async (req, res, next) => {
      try {
        const ctx = getConsoleContext(req);
        const invitationId = parseUuidParam(req.params.invitationId, "invitationId");
        const parsedReason = membershipReasonSchema.safeParse(req.body ?? {});
        if (req.body && Object.keys(req.body as object).length > 0 && !parsedReason.success) {
          throw parsedReason.error;
        }
        const data = await revokeTenantAdminInvitation({
          platformPool: deps.platformPool,
          actorUserId: ctx.principal.userId,
          invitationId,
          requestId: req.requestId,
        });
        res.json(okEnvelope(req.requestId, data));
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    "/tenants/:tenantId/administrators/:membershipId/status",
    guard("platform.tenant_admins.invite", {
      requireReauth: true,
      actionLabel: "Change Client Administrator Membership Status",
    }),
    async (req, res, next) => {
      try {
        const ctx = getConsoleContext(req);
        const tenantId = parseUuidParam(req.params.tenantId, "tenantId");
        const membershipId = parseUuidParam(req.params.membershipId, "membershipId");
        const input = membershipStatusUpdateSchema.parse(req.body ?? {});

        const directory = await listClientAdministrators({
          platformPool: deps.platformPool,
          actorUserId: ctx.principal.userId,
          tenantId,
          page: 1,
          pageSize: 100,
        });
        const target = directory.items.find(
          (item) => item.tenantMembershipId === membershipId || item.userId === membershipId,
        );
        if (!target) {
          throw new AppError({
            statusCode: 404,
            code: "NOT_FOUND",
            message: "Client administrator membership was not found in this organization.",
          });
        }

        const data = await setTenantAdminMembershipStatus({
          platformPool: deps.platformPool,
          actorUserId: ctx.principal.userId,
          tenantId,
          userId: target.userId,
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

  return router;
}
