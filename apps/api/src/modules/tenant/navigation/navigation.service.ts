import {
  ALL_MODULE_CODES,
  WORKSPACE_NAVIGATION_REGISTRY,
  WORKSPACE_QUICK_ACTIONS_REGISTRY,
  type ModuleCode,
  type NavigationRegistryEntry,
  type NavigationSectionId,
  type QuickActionRegistryEntry,
  type WorkspaceFavoriteItem,
  type WorkspaceModuleAvailabilityStatus,
  type WorkspaceModuleItem,
  type WorkspaceModulesResponse,
  type WorkspaceNavigationResponse,
  type WorkspaceNavigationSectionDto,
  type WorkspaceRecentPageItem,
} from "@plantivo/contracts";
import type { Pool, PoolClient } from "pg";

import {
  hasAllPermissions,
  isTenantWideOrCompanyAdmin,
  runWorkspaceTx,
  type TenantWorkspaceRequestContext,
} from "../shared/workspace-guard.js";

const NAVIGATION_MAP = new Map<string, NavigationRegistryEntry>(
  WORKSPACE_NAVIGATION_REGISTRY.map((entry) => [entry.key, entry]),
);

const MODULE_IMPLEMENTED_SET = new Set<ModuleCode>(["CORE"]);

const MODULE_NAV_KEY_MAP: Partial<Record<ModuleCode, string>> = {
  CORE: "home.workspace",
};

export function evaluateNavigationAccess(params: {
  entry: NavigationRegistryEntry;
  ctx: TenantWorkspaceRequestContext;
  enabledFeatureFlags: Set<string>;
}): boolean {
  const { entry, ctx, enabledFeatureFlags } = params;
  if (entry.implementationStatus !== "AVAILABLE") {
    return false;
  }
  const ent = ctx.entitlements.modules[entry.moduleCode];
  if (!ent?.allowed) {
    return false;
  }
  if (!hasAllPermissions(ctx.session.principal, entry.requiredPermissions)) {
    return false;
  }
  for (const flagKey of entry.requiredFeatureFlags) {
    if (!enabledFeatureFlags.has(flagKey)) {
      return false;
    }
  }
  return true;
}

export async function loadTenantEnabledFeatureFlagsInTx(
  client: PoolClient,
  tenantId: string,
): Promise<Set<string>> {
  const res = await client.query<{ flag_key: string; enabled: boolean }>(
    `SELECT flag_key, enabled
     FROM (
       SELECT flag_key, enabled, tenant_id,
              ROW_NUMBER() OVER (PARTITION BY flag_key ORDER BY (tenant_id IS NOT NULL) DESC) AS rn
       FROM platform.feature_flags
       WHERE (tenant_id IS NULL OR tenant_id = $1)
         AND effective_from <= now()
         AND (effective_until IS NULL OR effective_until > now())
     ) ranked
     WHERE rn = 1 AND enabled = true`,
    [tenantId],
  );
  return new Set(res.rows.map((r) => r.flag_key));
}

export async function resolveDynamicWorkspaceNavigation(
  pool: Pool,
  ctx: TenantWorkspaceRequestContext,
): Promise<WorkspaceNavigationResponse> {
  return runWorkspaceTx(
    pool,
    ctx,
    async ({ client }) => {
      const enabledFlags = await loadTenantEnabledFeatureFlagsInTx(client, ctx.tenantId);

      const allowedEntries = WORKSPACE_NAVIGATION_REGISTRY.filter((entry) =>
        evaluateNavigationAccess({ entry, ctx, enabledFeatureFlags: enabledFlags }),
      ).sort((a, b) => a.sortOrder - b.sortOrder);

      const allowedKeySet = new Set(allowedEntries.map((e) => e.key));

      const [favRes, recentRes, openTasksRes, unreadNotifRes, upcomingEventsRes] =
        await Promise.all([
          client.query<{
            id: string;
            navigation_key: string;
            pinned: boolean;
            sort_order: number;
            created_at: Date;
          }>(
            `SELECT id, navigation_key, pinned, sort_order, created_at
           FROM workspace.favorites
           WHERE tenant_id = $1 AND user_id = $2
             AND (company_id IS NULL OR company_id = $3)
           ORDER BY sort_order ASC, created_at ASC`,
            [ctx.tenantId, ctx.userId, ctx.companyId],
          ),
          client.query<{
            id: string;
            navigation_key: string;
            safe_title: string;
            last_visited_at: Date;
          }>(
            `SELECT id, navigation_key, safe_title, last_visited_at
           FROM workspace.recent_pages
           WHERE tenant_id = $1 AND user_id = $2
             AND (company_id IS NULL OR company_id = $3)
           ORDER BY last_visited_at DESC
           LIMIT 10`,
            [ctx.tenantId, ctx.userId, ctx.companyId],
          ),
          ctx.companyId
            ? client.query<{ count: string }>(
                `SELECT count(*)::text AS count
               FROM workspace.tasks
               WHERE tenant_id = $1 AND company_id = $2 AND owner_user_id = $3
                 AND archived_at IS NULL AND status IN ('TODO', 'IN_PROGRESS')`,
                [ctx.tenantId, ctx.companyId, ctx.userId],
              )
            : Promise.resolve({ rows: [{ count: "0" }] }),
          client.query<{ count: string }>(
            `SELECT count(*)::text AS count
           FROM workspace.notifications
           WHERE tenant_id = $1 AND recipient_user_id = $2
             AND (company_id IS NULL OR company_id = $3)
             AND read_at IS NULL`,
            [ctx.tenantId, ctx.userId, ctx.companyId],
          ),
          ctx.companyId
            ? client.query<{ count: string }>(
                `SELECT count(*)::text AS count
               FROM workspace.calendar_events
               WHERE tenant_id = $1 AND company_id = $2 AND owner_user_id = $3
                 AND status = 'SCHEDULED'
                 AND (
                   (all_day = false AND starts_at >= now() AND starts_at <= now() + interval '7 days')
                   OR (all_day = true AND end_date >= CURRENT_DATE AND start_date <= CURRENT_DATE + 7)
                 )`,
                [ctx.tenantId, ctx.companyId, ctx.userId],
              )
            : Promise.resolve({ rows: [{ count: "0" }] }),
        ]);

      const badges = {
        openTasks: Number(openTasksRes.rows[0]?.count ?? "0"),
        unreadNotifications: Number(unreadNotifRes.rows[0]?.count ?? "0"),
        upcomingEvents: Number(upcomingEventsRes.rows[0]?.count ?? "0"),
      };

      const favorites: WorkspaceFavoriteItem[] = favRes.rows
        .filter((f) => allowedKeySet.has(f.navigation_key))
        .map((f) => {
          const entry = NAVIGATION_MAP.get(f.navigation_key)!;
          return {
            id: f.id,
            navigationKey: entry.key,
            label: entry.label,
            route: entry.route,
            iconName: entry.iconName,
            sectionLabel: entry.sectionLabel,
            pinned: f.pinned,
            sortOrder: f.sort_order,
            createdAt: new Date(f.created_at).toISOString(),
          };
        });

      const favoriteKeySet = new Set(favorites.map((f) => f.navigationKey));

      const recentPages: WorkspaceRecentPageItem[] = recentRes.rows
        .filter((r) => allowedKeySet.has(r.navigation_key))
        .map((r) => {
          const entry = NAVIGATION_MAP.get(r.navigation_key)!;
          return {
            id: r.id,
            navigationKey: entry.key,
            label: entry.label,
            route: entry.route,
            iconName: entry.iconName,
            lastVisitedAt: new Date(r.last_visited_at).toISOString(),
          };
        });

      const sectionOrder: NavigationSectionId[] = [
        "HOME",
        "ADMINISTRATION",
        "MASTERS",
        "CRM_SALES",
        "PROJECTS",
        "ENGINEERING",
        "PURCHASE",
        "INVENTORY",
        "PRODUCTION",
        "QUALITY",
        "SCRAP_MAINTENANCE",
        "DISPATCH",
        "SITE_ERECTION",
        "FINANCE",
        "HRMS",
        "DOCUMENTS",
        "REPORTS",
        "SETTINGS",
      ];

      const sectionMap = new Map<NavigationSectionId, WorkspaceNavigationSectionDto>();
      for (const sec of sectionOrder) {
        sectionMap.set(sec, {
          section: sec,
          sectionLabel: sec,
          items: [],
        });
      }

      for (const entry of allowedEntries) {
        const badgeCount =
          entry.badgeSource === "OPEN_TASKS"
            ? badges.openTasks
            : entry.badgeSource === "UNREAD_NOTIFICATIONS"
              ? badges.unreadNotifications
              : entry.badgeSource === "UPCOMING_EVENTS"
                ? badges.upcomingEvents
                : null;

        const targetSection = sectionMap.get(entry.section);
        if (targetSection) {
          targetSection.sectionLabel = entry.sectionLabel;
          targetSection.items.push({
            key: entry.key,
            label: entry.label,
            section: entry.section,
            sectionLabel: entry.sectionLabel,
            route: entry.route,
            iconName: entry.iconName,
            sortOrder: entry.sortOrder,
            moduleCode: entry.moduleCode,
            badgeCount,
            favoriteEligible: entry.favoriteEligible,
            isFavorite: favoriteKeySet.has(entry.key),
            ...(entry.matchPrefixes ? { matchPrefixes: entry.matchPrefixes } : {}),
          });
        }
      }

      // Hide empty sections automatically
      const sections = sectionOrder
        .map((s) => sectionMap.get(s)!)
        .filter((s) => s.items.length > 0);

      const quickActions: QuickActionRegistryEntry[] = WORKSPACE_QUICK_ACTIONS_REGISTRY.filter(
        (qa) =>
          qa.implementationStatus === "AVAILABLE" &&
          Boolean(ctx.entitlements.modules[qa.moduleCode]?.allowed) &&
          hasAllPermissions(ctx.session.principal, qa.requiredPermissions) &&
          (qa.key !== "quick.switch_company" ||
            ctx.session.principal.membership.companyMemberships.length > 1),
      );

      return {
        sections,
        favorites,
        recentPages,
        quickActions,
        badges,
      };
    },
    { scopeLevel: "COMPANY", ignorePlantFilter: true },
  );
}

const MODULE_PERMISSION_HINTS: Partial<Record<ModuleCode, readonly string[]>> = {
  CORE: ["core.tenant.read"],
  CRM: ["crm.lead.read"],
  INVENTORY: ["inventory.stock.read"],
  PRODUCTION: ["production.work_order.read"],
};

export async function resolveWorkspaceModules(
  pool: Pool,
  ctx: TenantWorkspaceRequestContext,
): Promise<WorkspaceModulesResponse> {
  return runWorkspaceTx(
    pool,
    ctx,
    async ({ client }) => {
      const [modRes, favRes] = await Promise.all([
        client.query<{
          module_code: ModuleCode;
          name: string;
          description: string | null;
          category: string;
          is_active: boolean;
        }>(
          `SELECT module_code, name, description, category, is_active
           FROM platform.modules
           ORDER BY is_core DESC, category ASC, name ASC`,
        ),
        client.query<{ navigation_key: string }>(
          `SELECT navigation_key
           FROM workspace.favorites
           WHERE tenant_id = $1 AND user_id = $2
             AND (company_id IS NULL OR company_id = $3)`,
          [ctx.tenantId, ctx.userId, ctx.companyId],
        ),
      ]);

      const favSet = new Set(favRes.rows.map((r) => r.navigation_key));
      const isAdminOverview = isTenantWideOrCompanyAdmin(ctx.session.principal);

      const allEvaluated: WorkspaceModuleItem[] = [];
      for (const code of ALL_MODULE_CODES) {
        const dbRow = modRes.rows.find((r) => r.module_code === code);
        const name = dbRow?.name ?? code;
        const description = dbRow?.description ?? `${name} workspace module`;
        const category = dbRow?.category ?? "GENERAL";
        const isActive = dbRow?.is_active ?? true;

        const decision = ctx.entitlements.modules[code];
        const reqPerms = MODULE_PERMISSION_HINTS[code] ?? [];
        const hasPerm = reqPerms.length === 0 || hasAllPermissions(ctx.session.principal, reqPerms);
        const implemented = MODULE_IMPLEMENTED_SET.has(code);

        let availabilityStatus: WorkspaceModuleAvailabilityStatus;
        if (!isActive || decision?.source === "TENANT_OVERRIDE_DISABLE") {
          availabilityStatus = "DISABLED_BY_ADMIN";
        } else if (!decision?.allowed) {
          availabilityStatus = "NOT_IN_PLAN";
        } else if (!hasPerm && !isAdminOverview) {
          availabilityStatus = "RESTRICTED_BY_PERMISSION";
        } else if (!implemented) {
          availabilityStatus = "LICENSED_UNIMPLEMENTED";
        } else {
          availabilityStatus = "AVAILABLE_AUTHORIZED";
        }

        const navKey = MODULE_NAV_KEY_MAP[code] ?? null;
        allEvaluated.push({
          moduleCode: code,
          name,
          description,
          category,
          availabilityStatus,
          destinationRoute: availabilityStatus === "AVAILABLE_AUTHORIZED" ? "/workspace" : null,
          isFavorite: navKey ? favSet.has(navKey) : false,
          navigationKey: navKey,
        });
      }

      // Regular employees only discover modules that are permitted & available (plus licensed upcoming if permitted)
      const employeeVisible = allEvaluated.filter(
        (m) =>
          m.availabilityStatus === "AVAILABLE_AUTHORIZED" ||
          (m.availabilityStatus === "LICENSED_UNIMPLEMENTED" &&
            (MODULE_PERMISSION_HINTS[m.moduleCode]
              ? hasAllPermissions(ctx.session.principal, MODULE_PERMISSION_HINTS[m.moduleCode]!)
              : isAdminOverview)),
      );

      return {
        modules: employeeVisible,
        isTenantAdminOverviewEligible: isAdminOverview,
        adminAvailabilityOverview: isAdminOverview ? allEvaluated : null,
        subscriptionStatus: ctx.entitlements.subscriptionStatus,
        accessMode: ctx.accessMode,
      };
    },
    { scopeLevel: "COMPANY", ignorePlantFilter: true },
  );
}
