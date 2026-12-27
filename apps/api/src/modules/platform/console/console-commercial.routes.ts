import type { DomainVerificationStatus, UsageResourceType } from "@plantivo/contracts";
import { USAGE_RESOURCES } from "@plantivo/validation";
import {
  assignSubscriptionSchema,
  membershipReasonSchema,
  patchEntitlementSchema,
  registerDomainSchema,
  updateUsageLimitSchema,
  upsertEntitlementSchema,
} from "@plantivo/validation";
import { Router } from "express";

import { AppError, okEnvelope } from "../../../common/errors.js";
import {
  getDomainDetail,
  listBrandingOverview,
  listPlatformDomains,
  registerTenantDomain,
  removePendingTenantDomain,
  setPrimaryTenantDomain,
} from "../domains/domains-branding.service.js";
import {
  getModuleDetail,
  listModulesRegistry,
  listTenantEntitlements,
  patchTenantEntitlement,
  revokeTenantEntitlement,
  upsertTenantEntitlement,
} from "../modules/modules-entitlements.service.js";
import {
  assignTenantSubscription,
  getSubscriptionDetail,
  listPlansCatalog,
  listPlanVersions,
  listSubscriptions,
} from "../subscriptions/console-subscriptions.service.js";
import {
  getPlatformUsageSummary,
  listPlatformUsage,
  updateTenantUsageLimit,
} from "../usage/console-usage.service.js";

import { getConsoleContext, requireConsolePermission } from "./console-auth.middleware.js";
import type { ConsoleRouterDeps } from "./console-organizations.routes.js";
import { getQueryInt, getQueryString, parseUuidParam } from "./console-params.js";

const VALID_USAGE_RESOURCES = new Set<string>(USAGE_RESOURCES);

export function createConsoleCommercialRouter(deps: ConsoleRouterDeps): Router {
  const router = Router();
  const guard = (
    perm: Parameters<typeof requireConsolePermission>[1],
    opts?: { requireReauth?: boolean; actionLabel?: string },
  ) =>
    requireConsolePermission({ platformPool: deps.platformPool, config: deps.config }, perm, opts);

  // Subscriptions & Plans
  router.get("/subscriptions", guard("platform.subscriptions.read"), async (req, res, next) => {
    try {
      const ctx = getConsoleContext(req);
      const data = await listSubscriptions({
        platformPool: deps.platformPool,
        actorUserId: ctx.principal.userId,
        status: getQueryString(req.query.status),
        expiringWithinDays: getQueryInt(req.query.expiringWithinDays),
        search: getQueryString(req.query.search),
        page: getQueryInt(req.query.page),
        pageSize: getQueryInt(req.query.pageSize),
      });
      res.json(okEnvelope(req.requestId, data));
    } catch (err) {
      next(err);
    }
  });

  router.get(
    "/subscriptions/:subscriptionId",
    guard("platform.subscriptions.read"),
    async (req, res, next) => {
      try {
        const ctx = getConsoleContext(req);
        const subscriptionId = parseUuidParam(req.params.subscriptionId, "subscriptionId");
        const data = await getSubscriptionDetail({
          platformPool: deps.platformPool,
          actorUserId: ctx.principal.userId,
          subscriptionId,
        });
        res.json(okEnvelope(req.requestId, data));
      } catch (err) {
        next(err);
      }
    },
  );

  router.get("/plans", guard("platform.subscriptions.read"), async (req, res, next) => {
    try {
      const ctx = getConsoleContext(req);
      const data = await listPlansCatalog({
        platformPool: deps.platformPool,
        actorUserId: ctx.principal.userId,
      });
      res.json(okEnvelope(req.requestId, data));
    } catch (err) {
      next(err);
    }
  });

  router.get(
    "/plans/:planId/versions",
    guard("platform.subscriptions.read"),
    async (req, res, next) => {
      try {
        const ctx = getConsoleContext(req);
        const planId = parseUuidParam(req.params.planId, "planId");
        const data = await listPlanVersions({
          platformPool: deps.platformPool,
          actorUserId: ctx.principal.userId,
          planId,
        });
        res.json(okEnvelope(req.requestId, data));
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    "/tenants/:tenantId/subscription/assign",
    guard("platform.subscriptions.assign", {
      requireReauth: true,
      actionLabel: "Assign Subscription Plan",
    }),
    async (req, res, next) => {
      try {
        const ctx = getConsoleContext(req);
        const tenantId = parseUuidParam(req.params.tenantId, "tenantId");
        const input = assignSubscriptionSchema.parse(req.body ?? {});
        const data = await assignTenantSubscription({
          platformPool: deps.platformPool,
          actorUserId: ctx.principal.userId,
          tenantId,
          input,
          requestId: req.requestId,
        });
        res.status(201).json(okEnvelope(req.requestId, data));
      } catch (err) {
        next(err);
      }
    },
  );

  // Modules & Entitlements
  router.get("/modules", guard("platform.modules.read"), async (req, res, next) => {
    try {
      const ctx = getConsoleContext(req);
      const data = await listModulesRegistry({
        platformPool: deps.platformPool,
        actorUserId: ctx.principal.userId,
      });
      res.json(okEnvelope(req.requestId, data));
    } catch (err) {
      next(err);
    }
  });

  router.get("/modules/:moduleId", guard("platform.modules.read"), async (req, res, next) => {
    try {
      const ctx = getConsoleContext(req);
      const moduleId = parseUuidParam(req.params.moduleId, "moduleId");
      const data = await getModuleDetail({
        platformPool: deps.platformPool,
        actorUserId: ctx.principal.userId,
        moduleId,
      });
      res.json(okEnvelope(req.requestId, data));
    } catch (err) {
      next(err);
    }
  });

  router.get("/entitlements", guard("platform.modules.read"), async (req, res, next) => {
    try {
      const ctx = getConsoleContext(req);
      const tenantId = getQueryString(req.query.tenantId);
      const moduleId = getQueryString(req.query.moduleId);
      if (tenantId) parseUuidParam(tenantId, "tenantId");
      if (moduleId) parseUuidParam(moduleId, "moduleId");

      const data = await listTenantEntitlements({
        platformPool: deps.platformPool,
        actorUserId: ctx.principal.userId,
        tenantId,
        moduleId,
      });
      res.json(okEnvelope(req.requestId, data));
    } catch (err) {
      next(err);
    }
  });

  router.post(
    "/tenants/:tenantId/entitlements",
    guard("platform.entitlements.manage", {
      requireReauth: true,
      actionLabel: "Manage Module Entitlement",
    }),
    async (req, res, next) => {
      try {
        const ctx = getConsoleContext(req);
        const tenantId = parseUuidParam(req.params.tenantId, "tenantId");
        const input = upsertEntitlementSchema.parse(req.body ?? {});
        const data = await upsertTenantEntitlement({
          platformPool: deps.platformPool,
          actorUserId: ctx.principal.userId,
          tenantId,
          input,
          requestId: req.requestId,
        });
        res.status(201).json(okEnvelope(req.requestId, data));
      } catch (err) {
        next(err);
      }
    },
  );

  router.patch(
    "/entitlements/:entitlementId",
    guard("platform.entitlements.manage", {
      requireReauth: true,
      actionLabel: "Update Module Entitlement",
    }),
    async (req, res, next) => {
      try {
        const ctx = getConsoleContext(req);
        const entitlementId = parseUuidParam(req.params.entitlementId, "entitlementId");
        const input = patchEntitlementSchema.parse(req.body ?? {});
        const all = await listTenantEntitlements({
          platformPool: deps.platformPool,
          actorUserId: ctx.principal.userId,
        });
        const found = all.find((e) => e.entitlementId === entitlementId);
        if (!found) {
          throw new AppError({
            statusCode: 404,
            code: "NOT_FOUND",
            message: "Entitlement override was not found.",
          });
        }
        const data = await patchTenantEntitlement({
          platformPool: deps.platformPool,
          actorUserId: ctx.principal.userId,
          tenantId: found.tenantId,
          entitlementId,
          input,
          requestId: req.requestId,
        });
        res.json(okEnvelope(req.requestId, data));
      } catch (err) {
        next(err);
      }
    },
  );

  router.delete(
    "/tenants/:tenantId/entitlements/:entitlementId",
    guard("platform.entitlements.manage", {
      requireReauth: true,
      actionLabel: "Revoke Module Entitlement",
    }),
    async (req, res, next) => {
      try {
        const ctx = getConsoleContext(req);
        const tenantId = parseUuidParam(req.params.tenantId, "tenantId");
        const entitlementId = parseUuidParam(req.params.entitlementId, "entitlementId");
        const body = membershipReasonSchema.parse(req.body ?? {});
        const data = await revokeTenantEntitlement({
          platformPool: deps.platformPool,
          actorUserId: ctx.principal.userId,
          tenantId,
          entitlementId,
          reason: body.reason,
          requestId: req.requestId,
        });
        res.json(okEnvelope(req.requestId, data));
      } catch (err) {
        next(err);
      }
    },
  );

  // Usage & Limits
  router.get("/usage", guard("platform.usage.read"), async (req, res, next) => {
    try {
      const ctx = getConsoleContext(req);
      const tenantId = getQueryString(req.query.tenantId);
      if (tenantId) parseUuidParam(tenantId, "tenantId");
      const rawResType = getQueryString(req.query.resourceType);
      if (rawResType && !VALID_USAGE_RESOURCES.has(rawResType)) {
        throw new AppError({
          statusCode: 400,
          code: "VALIDATION_ERROR",
          message: `Unsupported usage resourceType '${rawResType}'.`,
        });
      }
      const unlimitedRaw = getQueryString(req.query.unlimitedFilter);
      const unlimitedFilter =
        unlimitedRaw === "unlimited" || unlimitedRaw === "limited" ? unlimitedRaw : "all";

      const [items, summary] = await Promise.all([
        listPlatformUsage({
          platformPool: deps.platformPool,
          actorUserId: ctx.principal.userId,
          tenantId,
          resourceType: rawResType as UsageResourceType | undefined,
          statusFilter: getQueryString(req.query.status),
          unlimitedFilter,
        }),
        getPlatformUsageSummary({
          platformPool: deps.platformPool,
          actorUserId: ctx.principal.userId,
        }),
      ]);

      res.json(okEnvelope(req.requestId, { items, summary }));
    } catch (err) {
      next(err);
    }
  });

  router.put(
    "/tenants/:tenantId/usage-limits/:resourceType",
    guard("platform.usage.manage", {
      requireReauth: true,
      actionLabel: "Modify Tenant Usage Limit",
    }),
    async (req, res, next) => {
      try {
        const ctx = getConsoleContext(req);
        const tenantId = parseUuidParam(req.params.tenantId, "tenantId");
        const rawResType = req.params.resourceType;
        const resourceType = Array.isArray(rawResType) ? rawResType[0] : rawResType;
        if (!resourceType || !VALID_USAGE_RESOURCES.has(resourceType)) {
          throw new AppError({
            statusCode: 400,
            code: "VALIDATION_ERROR",
            message: `Invalid usage resourceType '${resourceType ?? ""}'.`,
          });
        }
        const input = updateUsageLimitSchema.parse(req.body ?? {});
        const data = await updateTenantUsageLimit({
          platformPool: deps.platformPool,
          actorUserId: ctx.principal.userId,
          tenantId,
          resourceType: resourceType as UsageResourceType,
          input,
          requestId: req.requestId,
        });
        res.json(okEnvelope(req.requestId, data));
      } catch (err) {
        next(err);
      }
    },
  );

  // Domains & Branding
  router.get("/domains", guard("platform.domains.read"), async (req, res, next) => {
    try {
      const ctx = getConsoleContext(req);
      const tenantId = getQueryString(req.query.tenantId);
      if (tenantId) parseUuidParam(tenantId, "tenantId");
      const rawStatus = getQueryString(req.query.verificationStatus);
      const rawType = getQueryString(req.query.domainType);
      const data = await listPlatformDomains({
        platformPool: deps.platformPool,
        actorUserId: ctx.principal.userId,
        tenantId,
        verificationStatus: rawStatus as DomainVerificationStatus | undefined,
        domainType: rawType === "SUBDOMAIN" || rawType === "CUSTOM_DOMAIN" ? rawType : undefined,
        search: getQueryString(req.query.search),
      });
      res.json(okEnvelope(req.requestId, data));
    } catch (err) {
      next(err);
    }
  });

  router.get("/domains/:domainId", guard("platform.domains.read"), async (req, res, next) => {
    try {
      const ctx = getConsoleContext(req);
      const domainId = parseUuidParam(req.params.domainId, "domainId");
      const data = await getDomainDetail({
        platformPool: deps.platformPool,
        actorUserId: ctx.principal.userId,
        domainId,
      });
      res.json(okEnvelope(req.requestId, data));
    } catch (err) {
      next(err);
    }
  });

  router.post(
    "/tenants/:tenantId/domains",
    guard("platform.domains.manage", {
      requireReauth: true,
      actionLabel: "Register Workspace Domain",
    }),
    async (req, res, next) => {
      try {
        const ctx = getConsoleContext(req);
        const tenantId = parseUuidParam(req.params.tenantId, "tenantId");
        const input = registerDomainSchema.parse(req.body ?? {});
        const data = await registerTenantDomain({
          platformPool: deps.platformPool,
          config: deps.config,
          actorUserId: ctx.principal.userId,
          tenantId,
          input,
          requestId: req.requestId,
        });
        res.status(201).json(okEnvelope(req.requestId, data));
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    "/tenants/:tenantId/domains/:domainId/primary",
    guard("platform.domains.manage", {
      requireReauth: true,
      actionLabel: "Set Primary Workspace Domain",
    }),
    async (req, res, next) => {
      try {
        const ctx = getConsoleContext(req);
        const tenantId = parseUuidParam(req.params.tenantId, "tenantId");
        const domainId = parseUuidParam(req.params.domainId, "domainId");
        const existing = await getDomainDetail({
          platformPool: deps.platformPool,
          actorUserId: ctx.principal.userId,
          domainId,
        });
        if (existing.tenantId !== tenantId) {
          throw new AppError({
            statusCode: 404,
            code: "NOT_FOUND",
            message: "Domain does not belong to specified organization.",
          });
        }
        const data = await setPrimaryTenantDomain({
          platformPool: deps.platformPool,
          actorUserId: ctx.principal.userId,
          domainId,
          requestId: req.requestId,
        });
        res.json(okEnvelope(req.requestId, data));
      } catch (err) {
        next(err);
      }
    },
  );

  router.delete(
    "/tenants/:tenantId/domains/:domainId",
    guard("platform.domains.manage", {
      requireReauth: true,
      actionLabel: "Remove Pending Domain",
    }),
    async (req, res, next) => {
      try {
        const ctx = getConsoleContext(req);
        const tenantId = parseUuidParam(req.params.tenantId, "tenantId");
        const domainId = parseUuidParam(req.params.domainId, "domainId");
        const existing = await getDomainDetail({
          platformPool: deps.platformPool,
          actorUserId: ctx.principal.userId,
          domainId,
        });
        if (existing.tenantId !== tenantId) {
          throw new AppError({
            statusCode: 404,
            code: "NOT_FOUND",
            message: "Domain does not belong to specified organization.",
          });
        }
        const data = await removePendingTenantDomain({
          platformPool: deps.platformPool,
          actorUserId: ctx.principal.userId,
          domainId,
          requestId: req.requestId,
        });
        res.json(okEnvelope(req.requestId, data));
      } catch (err) {
        next(err);
      }
    },
  );

  router.get("/branding", guard("platform.branding.read"), async (req, res, next) => {
    try {
      const ctx = getConsoleContext(req);
      const tenantId = getQueryString(req.query.tenantId);
      if (tenantId) parseUuidParam(tenantId, "tenantId");
      const data = await listBrandingOverview({
        platformPool: deps.platformPool,
        actorUserId: ctx.principal.userId,
        tenantId,
      });
      res.json(okEnvelope(req.requestId, data));
    } catch (err) {
      next(err);
    }
  });

  return router;
}
