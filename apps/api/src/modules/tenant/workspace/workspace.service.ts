import {
  WORKSPACE_HELP_ARTICLES,
  WORKSPACE_NAVIGATION_REGISTRY,
  type AuthorizedPlantOption,
  type NavigationRegistryEntry,
  type WorkspaceFavoriteItem,
  type WorkspacePlantContextResponse,
  type WorkspaceRecentPageItem,
  type WorkspaceSearchResult,
} from "@plantivo/contracts";
import { recordAuditEvent } from "@plantivo/database";
import type { Pool } from "pg";

import { AppError } from "../../../common/errors.js";
import {
  evaluateNavigationAccess,
  loadTenantEnabledFeatureFlagsInTx,
  resolveWorkspaceModules,
} from "../navigation/navigation.service.js";
import {
  ensureCompanyScope,
  runWorkspaceTx,
  type TenantWorkspaceRequestContext,
} from "../shared/workspace-guard.js";

const NAV_ENTRY_MAP = new Map<string, NavigationRegistryEntry>(
  WORKSPACE_NAVIGATION_REGISTRY.map((entry) => [entry.key, entry]),
);

export function getWorkspacePlantContext(
  ctx: TenantWorkspaceRequestContext,
): WorkspacePlantContextResponse {
  const available = ctx.session.availablePlants;
  const consolidatedAllowed = ctx.session.consolidatedPlantViewAllowed;
  const switcherVisible = available.length > 1;

  return {
    activeCompanyId: ctx.companyId,
    activePlant: ctx.session.activePlant,
    availablePlants: available,
    consolidatedAllowed,
    switcherVisible,
    contextModel: "PER_SESSION_VALIDATED",
  };
}

export async function selectWorkspacePlant(
  pool: Pool,
  ctx: TenantWorkspaceRequestContext,
  input: { plantId: string | null; expectedCompanyId?: string | undefined },
  requestId: string,
): Promise<{ activePlant: AuthorizedPlantOption | null; activePlantId: string | null }> {
  const companyId = await ensureCompanyScope(ctx);
  if (input.expectedCompanyId && input.expectedCompanyId !== companyId) {
    throw new AppError({
      statusCode: 409,
      code: "CONFLICT",
      message: "Active company context changed in another tab. Refresh before selecting a plant.",
    });
  }

  if (input.plantId === null) {
    if (!ctx.session.consolidatedPlantViewAllowed) {
      throw new AppError({
        statusCode: 403,
        code: "UNAUTHORIZED",
        message: "Consolidated cross-plant view requires company-wide or tenant-wide access.",
      });
    }
    return runWorkspaceTx(
      pool,
      ctx,
      async ({ client }) => {
        await client.query(
          `UPDATE identity.sessions
           SET active_plant_id = NULL, updated_at = now()
           WHERE id = $1 AND user_id = $2 AND tenant_id = $3 AND authentication_realm = 'TENANT'`,
          [ctx.session.principal.sessionId!, ctx.userId, ctx.tenantId],
        );
        await recordAuditEvent(client, {
          scope: "TENANT",
          tenantId: ctx.tenantId,
          companyId,
          actorUserId: ctx.userId,
          actorType: "TENANT_USER",
          eventType: "WORKSPACE_PLANT_SELECTED",
          entityType: "session",
          entityId: ctx.session.principal.sessionId!,
          requestId,
          outcome: "success",
          safeMetadata: { plantId: null, mode: "CONSOLIDATED" },
        });
        return { activePlant: null, activePlantId: null };
      },
      { scopeLevel: "COMPANY", ignorePlantFilter: true },
    );
  }

  const targetPlant = ctx.session.availablePlants.find((p) => p.plantId === input.plantId);
  if (!targetPlant) {
    throw new AppError({
      statusCode: 403,
      code: "UNAUTHORIZED",
      message: "You are not authorized to switch to the selected plant.",
    });
  }

  return runWorkspaceTx(
    pool,
    ctx,
    async ({ client }) => {
      const verifyRes = await client.query<{ id: string }>(
        `SELECT id FROM core.plants
         WHERE tenant_id = $1 AND company_id = $2 AND id = $3 AND status = 'active'
         LIMIT 1`,
        [ctx.tenantId, companyId, targetPlant.plantId],
      );
      if (!verifyRes.rows[0]) {
        throw new AppError({
          statusCode: 404,
          code: "NOT_FOUND",
          message: "Selected plant was not found or is inactive.",
        });
      }

      await client.query(
        `UPDATE identity.sessions
         SET active_plant_id = $1, updated_at = now()
         WHERE id = $2 AND user_id = $3 AND tenant_id = $4 AND authentication_realm = 'TENANT'`,
        [targetPlant.plantId, ctx.session.principal.sessionId!, ctx.userId, ctx.tenantId],
      );

      await recordAuditEvent(client, {
        scope: "TENANT",
        tenantId: ctx.tenantId,
        companyId,
        actorUserId: ctx.userId,
        actorType: "TENANT_USER",
        eventType: "WORKSPACE_PLANT_SELECTED",
        entityType: "plant",
        entityId: targetPlant.plantId,
        requestId,
        outcome: "success",
        safeMetadata: { plantId: targetPlant.plantId, plantCode: targetPlant.plantCode },
      });

      return { activePlant: targetPlant, activePlantId: targetPlant.plantId };
    },
    { scopeLevel: "COMPANY", ignorePlantFilter: true },
  );
}

export async function listWorkspaceFavorites(
  pool: Pool,
  ctx: TenantWorkspaceRequestContext,
): Promise<WorkspaceFavoriteItem[]> {
  return runWorkspaceTx(
    pool,
    ctx,
    async ({ client }) => {
      const enabledFlags = await loadTenantEnabledFeatureFlagsInTx(client, ctx.tenantId);
      const rows = (
        await client.query<{
          id: string;
          navigation_key: string;
          pinned: boolean;
          sort_order: number;
          created_at: Date;
        }>(
          `SELECT id, navigation_key, pinned, sort_order, created_at
           FROM workspace.favorites
           WHERE tenant_id = $1 AND user_id = $2 AND (company_id IS NULL OR company_id = $3)
           ORDER BY sort_order ASC, created_at ASC`,
          [ctx.tenantId, ctx.userId, ctx.companyId],
        )
      ).rows;

      const items: WorkspaceFavoriteItem[] = [];
      for (const r of rows) {
        const entry = NAV_ENTRY_MAP.get(r.navigation_key);
        if (
          !entry ||
          !evaluateNavigationAccess({ entry, ctx, enabledFeatureFlags: enabledFlags })
        ) {
          continue;
        }
        items.push({
          id: r.id,
          navigationKey: entry.key,
          label: entry.label,
          route: entry.route,
          iconName: entry.iconName,
          sectionLabel: entry.sectionLabel,
          pinned: r.pinned,
          sortOrder: r.sort_order,
          createdAt: new Date(r.created_at).toISOString(),
        });
      }
      return items;
    },
    { scopeLevel: "COMPANY", ignorePlantFilter: true },
  );
}

export async function addWorkspaceFavorite(
  pool: Pool,
  ctx: TenantWorkspaceRequestContext,
  input: { navigationKey: string; pinned: boolean },
  requestId: string,
): Promise<WorkspaceFavoriteItem> {
  const entry = NAV_ENTRY_MAP.get(input.navigationKey);
  if (!entry || !entry.favoriteEligible) {
    throw new AppError({
      statusCode: 400,
      code: "VALIDATION_ERROR",
      message: "Selected destination cannot be added to favorites.",
    });
  }

  return runWorkspaceTx(
    pool,
    ctx,
    async ({ client }) => {
      const enabledFlags = await loadTenantEnabledFeatureFlagsInTx(client, ctx.tenantId);
      if (!evaluateNavigationAccess({ entry, ctx, enabledFeatureFlags: enabledFlags })) {
        throw new AppError({
          statusCode: 403,
          code: "UNAUTHORIZED",
          message: "You do not have access to favorite this workspace destination.",
        });
      }

      const maxOrderRes = await client.query<{ next_order: number }>(
        `SELECT COALESCE(MAX(sort_order), -1) + 1 AS next_order
         FROM workspace.favorites
         WHERE tenant_id = $1 AND user_id = $2 AND (company_id IS NULL OR company_id = $3)`,
        [ctx.tenantId, ctx.userId, ctx.companyId],
      );
      const nextOrder = Number(maxOrderRes.rows[0]?.next_order ?? 0);

      const inserted = await client.query<{
        id: string;
        navigation_key: string;
        pinned: boolean;
        sort_order: number;
        created_at: Date;
      }>(
        `INSERT INTO workspace.favorites (tenant_id, company_id, user_id, navigation_key, pinned, sort_order)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (tenant_id, company_id, user_id, navigation_key)
         DO UPDATE SET pinned = EXCLUDED.pinned
         RETURNING id, navigation_key, pinned, sort_order, created_at`,
        [ctx.tenantId, ctx.companyId, ctx.userId, entry.key, input.pinned, nextOrder],
      );

      await recordAuditEvent(client, {
        scope: "TENANT",
        tenantId: ctx.tenantId,
        companyId: ctx.companyId,
        actorUserId: ctx.userId,
        actorType: "TENANT_USER",
        eventType: "WORKSPACE_FAVORITES_UPDATED",
        entityType: "favorite",
        entityId: inserted.rows[0]!.id,
        requestId,
        outcome: "success",
        safeMetadata: { navigationKey: entry.key, action: "ADDED" },
      });

      return {
        id: inserted.rows[0]!.id,
        navigationKey: entry.key,
        label: entry.label,
        route: entry.route,
        iconName: entry.iconName,
        sectionLabel: entry.sectionLabel,
        pinned: inserted.rows[0]!.pinned,
        sortOrder: inserted.rows[0]!.sort_order,
        createdAt: new Date(inserted.rows[0]!.created_at).toISOString(),
      };
    },
    { scopeLevel: "COMPANY", ignorePlantFilter: true },
  );
}

export async function removeWorkspaceFavorite(
  pool: Pool,
  ctx: TenantWorkspaceRequestContext,
  favoriteId: string,
  requestId: string,
): Promise<{ removed: boolean }> {
  return runWorkspaceTx(
    pool,
    ctx,
    async ({ client }) => {
      const del = await client.query<{ id: string }>(
        `DELETE FROM workspace.favorites
         WHERE id = $1 AND tenant_id = $2 AND user_id = $3
           AND (company_id IS NULL OR company_id = $4)
         RETURNING id`,
        [favoriteId, ctx.tenantId, ctx.userId, ctx.companyId],
      );
      if (!del.rows[0]) {
        throw new AppError({
          statusCode: 404,
          code: "NOT_FOUND",
          message: "Favorite shortcut was not found.",
        });
      }
      await recordAuditEvent(client, {
        scope: "TENANT",
        tenantId: ctx.tenantId,
        companyId: ctx.companyId,
        actorUserId: ctx.userId,
        actorType: "TENANT_USER",
        eventType: "WORKSPACE_FAVORITES_UPDATED",
        entityType: "favorite",
        entityId: favoriteId,
        requestId,
        outcome: "success",
        safeMetadata: { action: "REMOVED" },
      });
      return { removed: true };
    },
    { scopeLevel: "COMPANY", ignorePlantFilter: true },
  );
}

export async function reorderWorkspaceFavorites(
  pool: Pool,
  ctx: TenantWorkspaceRequestContext,
  orderedFavoriteIds: string[],
  requestId: string,
): Promise<WorkspaceFavoriteItem[]> {
  await runWorkspaceTx(
    pool,
    ctx,
    async ({ client }) => {
      for (let i = 0; i < orderedFavoriteIds.length; i += 1) {
        await client.query(
          `UPDATE workspace.favorites
           SET sort_order = $1
           WHERE id = $2 AND tenant_id = $3 AND user_id = $4
             AND (company_id IS NULL OR company_id = $5)`,
          [i, orderedFavoriteIds[i], ctx.tenantId, ctx.userId, ctx.companyId],
        );
      }
      await recordAuditEvent(client, {
        scope: "TENANT",
        tenantId: ctx.tenantId,
        companyId: ctx.companyId,
        actorUserId: ctx.userId,
        actorType: "TENANT_USER",
        eventType: "WORKSPACE_FAVORITES_UPDATED",
        entityType: "favorite",
        entityId: ctx.userId,
        requestId,
        outcome: "success",
        safeMetadata: { action: "REORDERED", count: orderedFavoriteIds.length },
      });
    },
    { scopeLevel: "COMPANY", ignorePlantFilter: true },
  );

  return listWorkspaceFavorites(pool, ctx);
}

export async function listRecentWorkspacePages(
  pool: Pool,
  ctx: TenantWorkspaceRequestContext,
): Promise<WorkspaceRecentPageItem[]> {
  return runWorkspaceTx(
    pool,
    ctx,
    async ({ client }) => {
      const enabledFlags = await loadTenantEnabledFeatureFlagsInTx(client, ctx.tenantId);
      const rows = (
        await client.query<{
          id: string;
          navigation_key: string;
          last_visited_at: Date;
        }>(
          `SELECT id, navigation_key, last_visited_at
           FROM workspace.recent_pages
           WHERE tenant_id = $1 AND user_id = $2
             AND (company_id IS NULL OR company_id = $3)
           ORDER BY last_visited_at DESC
           LIMIT 10`,
          [ctx.tenantId, ctx.userId, ctx.companyId],
        )
      ).rows;

      const items: WorkspaceRecentPageItem[] = [];
      for (const r of rows) {
        const entry = NAV_ENTRY_MAP.get(r.navigation_key);
        if (
          !entry ||
          !evaluateNavigationAccess({ entry, ctx, enabledFeatureFlags: enabledFlags })
        ) {
          continue;
        }
        items.push({
          id: r.id,
          navigationKey: entry.key,
          label: entry.label,
          route: entry.route,
          iconName: entry.iconName,
          lastVisitedAt: new Date(r.last_visited_at).toISOString(),
        });
      }
      return items;
    },
    { scopeLevel: "COMPANY", ignorePlantFilter: true },
  );
}

export async function trackRecentWorkspacePage(
  pool: Pool,
  ctx: TenantWorkspaceRequestContext,
  navigationKey: string,
): Promise<{ tracked: boolean }> {
  const entry = NAV_ENTRY_MAP.get(navigationKey);
  if (!entry) {
    throw new AppError({
      statusCode: 400,
      code: "VALIDATION_ERROR",
      message: "Invalid navigation destination.",
    });
  }

  return runWorkspaceTx(
    pool,
    ctx,
    async ({ client }) => {
      const enabledFlags = await loadTenantEnabledFeatureFlagsInTx(client, ctx.tenantId);
      if (!evaluateNavigationAccess({ entry, ctx, enabledFeatureFlags: enabledFlags })) {
        return { tracked: false };
      }

      await client.query(
        `INSERT INTO workspace.recent_pages (tenant_id, company_id, user_id, navigation_key, safe_title, last_visited_at)
         VALUES ($1, $2, $3, $4, $5, now())
         ON CONFLICT (tenant_id, company_id, user_id, navigation_key)
         DO UPDATE SET safe_title = EXCLUDED.safe_title, last_visited_at = now()`,
        [ctx.tenantId, ctx.companyId, ctx.userId, entry.key, entry.label],
      );

      return { tracked: true };
    },
    { scopeLevel: "COMPANY", ignorePlantFilter: true },
  );
}

export async function clearRecentWorkspacePages(
  pool: Pool,
  ctx: TenantWorkspaceRequestContext,
): Promise<{ cleared: boolean }> {
  return runWorkspaceTx(
    pool,
    ctx,
    async ({ client }) => {
      await client.query(
        `DELETE FROM workspace.recent_pages
         WHERE tenant_id = $1 AND user_id = $2
           AND (company_id IS NULL OR company_id = $3)`,
        [ctx.tenantId, ctx.userId, ctx.companyId],
      );
      return { cleared: true };
    },
    { scopeLevel: "COMPANY", ignorePlantFilter: true },
  );
}

export async function searchWorkspaceResources(
  pool: Pool,
  ctx: TenantWorkspaceRequestContext,
  input: { q: string; limit: number },
): Promise<WorkspaceSearchResult> {
  const term = input.q.trim().toLowerCase();
  const likeTerm = `%${term}%`;

  const [favorites, modulesRes, dbResults] = await Promise.all([
    listWorkspaceFavorites(pool, ctx),
    resolveWorkspaceModules(pool, ctx),
    runWorkspaceTx(
      pool,
      ctx,
      async ({ client }) => {
        const enabledFlags = await loadTenantEnabledFeatureFlagsInTx(client, ctx.tenantId);
        const navMatches = WORKSPACE_NAVIGATION_REGISTRY.filter(
          (entry) =>
            evaluateNavigationAccess({ entry, ctx, enabledFeatureFlags: enabledFlags }) &&
            (!term ||
              entry.label.toLowerCase().includes(term) ||
              entry.sectionLabel.toLowerCase().includes(term) ||
              entry.keywords.some((k) => k.toLowerCase().includes(term))),
        ).slice(0, input.limit);

        const [tasksRes, eventsRes, notesRes] = ctx.companyId
          ? await Promise.all([
              client.query<{
                id: string;
                title: string;
                status: WorkspaceSearchResult["groups"]["tasks"][number]["status"];
                priority: WorkspaceSearchResult["groups"]["tasks"][number]["priority"];
                due_date: string | null;
              }>(
                `SELECT id, title, status, priority, due_date::text AS due_date
                 FROM workspace.tasks
                 WHERE tenant_id = $1 AND company_id = $2 AND owner_user_id = $3
                   AND archived_at IS NULL
                   AND ($4 = '' OR title ILIKE $5 OR COALESCE(description, '') ILIKE $5)
                 ORDER BY updated_at DESC
                 LIMIT $6`,
                [ctx.tenantId, ctx.companyId, ctx.userId, term, likeTerm, input.limit],
              ),
              client.query<{
                id: string;
                title: string;
                event_type: WorkspaceSearchResult["groups"]["events"][number]["eventType"];
                all_day: boolean;
                start_date: string | null;
                starts_at: Date | null;
              }>(
                `SELECT id, title, event_type, all_day, start_date::text AS start_date, starts_at
                 FROM workspace.calendar_events
                 WHERE tenant_id = $1 AND company_id = $2 AND owner_user_id = $3
                   AND status = 'SCHEDULED'
                   AND ($4 = '' OR title ILIKE $5 OR COALESCE(location, '') ILIKE $5)
                 ORDER BY COALESCE(starts_at, start_date::timestamptz) ASC
                 LIMIT $6`,
                [ctx.tenantId, ctx.companyId, ctx.userId, term, likeTerm, input.limit],
              ),
              client.query<{
                id: string;
                title: string;
                pinned: boolean;
                color_label: WorkspaceSearchResult["groups"]["notes"][number]["colorLabel"];
              }>(
                `SELECT id, title, pinned, color_label
                 FROM workspace.personal_notes
                 WHERE tenant_id = $1 AND company_id = $2 AND owner_user_id = $3
                   AND archived_at IS NULL
                   AND ($4 = '' OR title ILIKE $5 OR content ILIKE $5)
                 ORDER BY pinned DESC, updated_at DESC
                 LIMIT $6`,
                [ctx.tenantId, ctx.companyId, ctx.userId, term, likeTerm, input.limit],
              ),
            ])
          : [{ rows: [] }, { rows: [] }, { rows: [] }];

        return {
          navigation: navMatches,
          tasks: tasksRes.rows,
          events: eventsRes.rows,
          notes: notesRes.rows,
        };
      },
      { scopeLevel: "COMPANY" },
    ),
  ]);

  const matchingModules = modulesRes.modules
    .filter(
      (m) =>
        m.availabilityStatus === "AVAILABLE_AUTHORIZED" &&
        (!term ||
          m.name.toLowerCase().includes(term) ||
          m.moduleCode.toLowerCase().includes(term) ||
          m.category.toLowerCase().includes(term)),
    )
    .slice(0, input.limit)
    .map((m) => ({
      moduleCode: m.moduleCode,
      name: m.name,
      category: m.category,
      route: m.destinationRoute ?? "/workspace/modules",
    }));

  const matchingFavs = favorites
    .filter((f) => !term || f.label.toLowerCase().includes(term))
    .slice(0, input.limit);

  const matchingHelp = WORKSPACE_HELP_ARTICLES.filter(
    (h) =>
      !term ||
      h.title.toLowerCase().includes(term) ||
      h.summary.toLowerCase().includes(term) ||
      h.categoryLabel.toLowerCase().includes(term),
  )
    .slice(0, input.limit)
    .map((h) => ({
      slug: h.slug,
      title: h.title,
      categoryLabel: h.categoryLabel,
      route: `/help?article=${encodeURIComponent(h.slug)}`,
    }));

  return {
    query: input.q,
    groups: {
      navigation: dbResults.navigation.map((n) => ({
        key: n.key,
        label: n.label,
        sectionLabel: n.sectionLabel,
        route: n.route,
        iconName: n.iconName,
      })),
      modules: matchingModules,
      tasks: dbResults.tasks.map((t) => ({
        id: t.id,
        title: t.title,
        status: t.status,
        priority: t.priority,
        dueDate: t.due_date,
        route: `/tasks/${t.id}`,
      })),
      events: dbResults.events.map((e) => ({
        id: e.id,
        title: e.title,
        eventType: e.event_type,
        whenLabel: e.all_day
          ? `${e.start_date ?? ""} (All day)`
          : e.starts_at
            ? new Date(e.starts_at).toISOString().slice(0, 16).replace("T", " ")
            : "",
        route: `/calendar?eventId=${e.id}`,
      })),
      notes: dbResults.notes.map((n) => ({
        id: n.id,
        title: n.title,
        pinned: n.pinned,
        colorLabel: n.color_label,
        route: `/workspace/notes?noteId=${n.id}`,
      })),
      favorites: matchingFavs,
      help: matchingHelp,
    },
  };
}
