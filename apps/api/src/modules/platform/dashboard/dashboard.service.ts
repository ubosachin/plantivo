import type {
  DateRangePreset,
  ModuleAdoptionItem,
  ModuleCode,
  PlanCode,
  PlanDistributionItem,
  PlatformAuditLogItem,
  PlatformDashboardSummaryResponse,
  PlatformDashboardTrendsResponse,
  PlatformNotificationItem,
  PlatformRole,
} from "@plantivo/contracts";
import { withUserTransaction } from "@plantivo/database";
import type { Pool } from "pg";

import { listClientAdministrators } from "../administrators/administrators.service.js";
import {
  getConfiguredWarningThreshold,
  resolveDateRangeWindow,
} from "../console/console-helpers.js";
import { listModulesRegistry } from "../modules/modules-entitlements.service.js";
import { listBackgroundJobs } from "../monitoring/monitoring.service.js";
import { listPlatformNotifications } from "../notifications/notifications.service.js";
import { listOrganizations } from "../organizations/organizations.service.js";
import { listSubscriptions } from "../subscriptions/console-subscriptions.service.js";
import { listPlatformUsage } from "../usage/console-usage.service.js";

export async function getDashboardSummary(params: {
  platformPool: Pool;
  actorUserId: string;
  actorRole: PlatformRole;
  platformMembershipId: string;
  preset: DateRangePreset;
  from?: string | undefined;
  to?: string | undefined;
}): Promise<PlatformDashboardSummaryResponse> {
  const window = resolveDateRangeWindow({
    preset: params.preset,
    from: params.from,
    to: params.to,
  });

  const baseData = await withUserTransaction(
    params.platformPool,
    params.actorUserId,
    async ({ client }) => {
      const [statusCountsRes, globalAggRes, subCountsRes, auditRes, thresholdPct] =
        await Promise.all([
          client.query<{
            total_orgs: string;
            active_orgs: string;
            trial_orgs: string;
            suspended_orgs: string;
          }>(
            `SELECT
               count(*)::text AS total_orgs,
               count(*) FILTER (WHERE status = 'ACTIVE')::text AS active_orgs,
               count(*) FILTER (WHERE status = 'TRIAL')::text AS trial_orgs,
               count(*) FILTER (WHERE status = 'SUSPENDED')::text AS suspended_orgs
             FROM platform.tenants
             WHERE created_at <= $1::timestamptz`,
            [window.to.toISOString()],
          ),
          client.query<{
            total_companies: string;
            total_plants: string;
            total_warehouses: string;
            active_user_memberships: string;
            pending_tenant_invitations: string;
            total_storage_bytes: string;
          }>(`SELECT * FROM platform.get_global_console_counts()`),
          client.query<{
            expired_subs: string;
            active_subs: string;
            expiring_soon: string;
          }>(
            `SELECT
               count(*) FILTER (WHERE subscription_status = 'EXPIRED')::text AS expired_subs,
               count(*) FILTER (WHERE subscription_status IN ('ACTIVE','TRIALING'))::text AS active_subs,
               count(*) FILTER (
                 WHERE subscription_status IN ('ACTIVE','TRIALING','GRACE_PERIOD','PAST_DUE')
                   AND current_period_end <= now() + interval '30 days'
               )::text AS expiring_soon
             FROM platform.subscriptions`,
          ),
          client.query<{
            id: string;
            created_at: Date;
            actor_user_id: string | null;
            actor_name: string | null;
            actor_email: string | null;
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
               pal.*, u.display_name AS actor_name, u.normalized_email AS actor_email,
               t.display_name AS target_tenant_name
             FROM audit.platform_audit_logs pal
             LEFT JOIN identity.users u ON u.id = pal.actor_user_id
             LEFT JOIN platform.tenants t ON t.id = pal.target_tenant_id
             WHERE pal.created_at >= $1::timestamptz AND pal.created_at <= $2::timestamptz
             ORDER BY pal.created_at DESC
             LIMIT 12`,
            [window.from.toISOString(), window.to.toISOString()],
          ),
          getConfiguredWarningThreshold(client),
        ]);

      return {
        statusCounts: statusCountsRes.rows[0],
        globalAgg: globalAggRes.rows[0],
        subCounts: subCountsRes.rows[0],
        auditRows: auditRes.rows,
        thresholdPct,
      };
    },
  );

  const [orgsPage, trialsPage, expiringPage, usageItems, pendingInvPage, jobsList] =
    await Promise.all([
      listOrganizations({
        platformPool: params.platformPool,
        actorUserId: params.actorUserId,
        query: {
          page: 1,
          pageSize: 6,
          sortBy: "created_at",
          sortDir: "desc",
          usageThreshold: "all",
        },
      }),
      listSubscriptions({
        platformPool: params.platformPool,
        actorUserId: params.actorUserId,
        status: "TRIALING",
        page: 1,
        pageSize: 6,
      }),
      listSubscriptions({
        platformPool: params.platformPool,
        actorUserId: params.actorUserId,
        expiringWithinDays: 30,
        page: 1,
        pageSize: 6,
      }),
      listPlatformUsage({
        platformPool: params.platformPool,
        actorUserId: params.actorUserId,
      }),
      listClientAdministrators({
        platformPool: params.platformPool,
        actorUserId: params.actorUserId,
        invitationStatus: "pending",
        page: 1,
        pageSize: 6,
      }),
      listBackgroundJobs({
        platformPool: params.platformPool,
        actorUserId: params.actorUserId,
        status: "failed",
        limit: 8,
      }),
    ]);

  const approachingUsageLimits = usageItems
    .filter(
      (u) =>
        u.status === "APPROACHING_LIMIT" ||
        u.status === "LIMIT_REACHED" ||
        u.status === "OVER_LIMIT",
    )
    .slice(0, 8);

  const recentActivity: PlatformAuditLogItem[] = baseData.auditRows.map((a) => ({
    id: a.id,
    createdAt: new Date(a.created_at).toISOString(),
    actorUserId: a.actor_user_id,
    actorName: a.actor_name,
    actorEmail: a.actor_email,
    actorType: a.actor_type,
    actorRole: null,
    eventType: a.event_type,
    targetTenantId: a.target_tenant_id,
    targetTenantName: a.target_tenant_name,
    entityType: a.entity_type,
    entityId: a.entity_id,
    outcome: a.outcome,
    requestId: a.request_id,
    reason:
      typeof a.safe_metadata?.["reason"] === "string"
        ? (a.safe_metadata["reason"] as string)
        : null,
    safeMetadata: a.safe_metadata ?? {},
  }));

  return {
    range: {
      preset: window.preset,
      from: window.from.toISOString(),
      to: window.to.toISOString(),
      comparisonNote: window.comparisonNote,
    },
    kpis: {
      totalOrganizations: Number(baseData.statusCounts?.total_orgs ?? "0"),
      activeOrganizations: Number(baseData.statusCounts?.active_orgs ?? "0"),
      trialOrganizations: Number(baseData.statusCounts?.trial_orgs ?? "0"),
      suspendedOrganizations: Number(baseData.statusCounts?.suspended_orgs ?? "0"),
      expiredSubscriptions: Number(baseData.subCounts?.expired_subs ?? "0"),
      activeSubscriptions: Number(baseData.subCounts?.active_subs ?? "0"),
      totalCompanies: Number(baseData.globalAgg?.total_companies ?? "0"),
      manufacturingPlants: Number(baseData.globalAgg?.total_plants ?? "0"),
      activeUserMemberships: Number(baseData.globalAgg?.active_user_memberships ?? "0"),
      storageUsageBytes: Number(baseData.globalAgg?.total_storage_bytes ?? "0"),
      subscriptionsExpiringSoon: Number(baseData.subCounts?.expiring_soon ?? "0"),
      pendingAdminInvitations: Number(baseData.globalAgg?.pending_tenant_invitations ?? "0"),
    },
    recentOrganizations: orgsPage.items,
    trialsEndingSoon: trialsPage.items,
    expiringSubscriptions: expiringPage.items,
    approachingUsageLimits,
    pendingInvitations: pendingInvPage.items,
    recentActivity,
    jobsNeedingAttention: jobsList,
    lastUpdatedAt: new Date().toISOString(),
  };
}

export async function getDashboardTrends(params: {
  platformPool: Pool;
  actorUserId: string;
  preset: DateRangePreset;
  from?: string | undefined;
  to?: string | undefined;
}): Promise<PlatformDashboardTrendsResponse> {
  const window = resolveDateRangeWindow({
    preset: params.preset,
    from: params.from,
    to: params.to,
  });

  return withUserTransaction(params.platformPool, params.actorUserId, async ({ client }) => {
    const [snapshotsRes, createdRes, expBucketsRes, industryRes] = await Promise.all([
      client.query<{ snapshot_date: Date | string; total_bytes: string }>(
        `SELECT snapshot_date, COALESCE(sum(quantity), 0)::text AS total_bytes
         FROM platform.usage_snapshots
         WHERE resource_type = 'STORAGE_BYTES'
           AND snapshot_date >= $1::date
           AND snapshot_date <= $2::date
         GROUP BY snapshot_date
         ORDER BY snapshot_date ASC`,
        [window.from.toISOString().slice(0, 10), window.to.toISOString().slice(0, 10)],
      ),
      client.query<{ day: string; created_cnt: string }>(
        `SELECT to_char(date_trunc('day', created_at), 'YYYY-MM-DD') AS day, count(*)::text AS created_cnt
         FROM platform.tenants
         WHERE created_at >= $1::timestamptz AND created_at <= $2::timestamptz
         GROUP BY 1
         ORDER BY 1 ASC`,
        [window.from.toISOString(), window.to.toISOString()],
      ),
      client.query<{
        exp_7d: string;
        exp_30d: string;
        exp_90d: string;
        expired_cnt: string;
      }>(
        `SELECT
           count(*) FILTER (WHERE subscription_status IN ('ACTIVE','TRIALING','GRACE_PERIOD') AND current_period_end > now() AND current_period_end <= now() + interval '7 days')::text AS exp_7d,
           count(*) FILTER (WHERE subscription_status IN ('ACTIVE','TRIALING','GRACE_PERIOD') AND current_period_end > now() + interval '7 days' AND current_period_end <= now() + interval '30 days')::text AS exp_30d,
           count(*) FILTER (WHERE subscription_status IN ('ACTIVE','TRIALING','GRACE_PERIOD') AND current_period_end > now() + interval '30 days' AND current_period_end <= now() + interval '90 days')::text AS exp_90d,
           count(*) FILTER (WHERE subscription_status = 'EXPIRED')::text AS expired_cnt
         FROM platform.subscriptions`,
      ),
      client.query<{ industry: string; cnt: string }>(
        `SELECT industry, count(*)::text AS cnt
         FROM platform.tenants
         WHERE status <> 'ARCHIVED'
         GROUP BY industry
         ORDER BY count(*) DESC, industry ASC`,
      ),
    ]);

    const activeTotalRes = await client.query<{ cnt: string }>(
      `SELECT count(*)::text AS cnt FROM platform.tenants WHERE status IN ('ACTIVE','TRIAL')`,
    );
    const activeBaseline = Number(activeTotalRes.rows[0]?.cnt ?? "0");
    const createdByDay = new Map<string, number>();
    for (const r of createdRes.rows) createdByDay.set(r.day, Number(r.created_cnt));

    const snapshotDates = new Map<string, number>();
    for (const r of snapshotsRes.rows) {
      const isoDay =
        typeof r.snapshot_date === "string"
          ? r.snapshot_date.slice(0, 10)
          : new Date(r.snapshot_date).toISOString().slice(0, 10);
      snapshotDates.set(isoDay, Number(r.total_bytes));
    }

    const allDays = new Set<string>([...createdByDay.keys(), ...snapshotDates.keys()]);
    const sortedDays = [...allDays].sort();

    const points = sortedDays.map((day) => ({
      date: day,
      organizationsCreated: createdByDay.get(day) ?? 0,
      activeOrganizations: activeBaseline,
      storageBytes: snapshotDates.get(day) ?? 0,
    }));

    const exp = expBucketsRes.rows[0];
    return {
      points,
      upcomingExpirations: [
        { bucket: "Expired", count: Number(exp?.expired_cnt ?? "0") },
        { bucket: "0-7 Days", count: Number(exp?.exp_7d ?? "0") },
        { bucket: "8-30 Days", count: Number(exp?.exp_30d ?? "0") },
        { bucket: "31-90 Days", count: Number(exp?.exp_90d ?? "0") },
      ],
      industryDistribution: industryRes.rows.map((i) => ({
        industry: i.industry,
        count: Number(i.cnt),
      })),
      comparisonAvailable: snapshotsRes.rows.length > 1,
    };
  });
}

export async function getDashboardPlanDistribution(params: {
  platformPool: Pool;
  actorUserId: string;
}): Promise<PlanDistributionItem[]> {
  return withUserTransaction(params.platformPool, params.actorUserId, async ({ client }) => {
    const res = await client.query<{
      plan_code: PlanCode;
      plan_name: string;
      org_cnt: string;
      active_cnt: string;
      trial_cnt: string;
    }>(
      `SELECT
         p.plan_code,
         p.name AS plan_name,
         count(DISTINCT s.tenant_id)::text AS org_cnt,
         count(DISTINCT s.tenant_id) FILTER (WHERE s.subscription_status = 'ACTIVE')::text AS active_cnt,
         count(DISTINCT s.tenant_id) FILTER (WHERE s.subscription_status = 'TRIALING')::text AS trial_cnt
       FROM platform.plans p
       LEFT JOIN platform.plan_versions pv ON pv.plan_id = p.id
       LEFT JOIN platform.subscriptions s
         ON s.plan_version_id = pv.id
         AND s.subscription_status IN ('ACTIVE','TRIALING','PAST_DUE','GRACE_PERIOD')
       GROUP BY p.id, p.plan_code, p.name
       ORDER BY count(DISTINCT s.tenant_id) DESC, p.plan_code ASC`,
    );

    return res.rows.map((r) => ({
      planCode: r.plan_code,
      planName: r.plan_name,
      organizationCount: Number(r.org_cnt),
      activeCount: Number(r.active_cnt),
      trialCount: Number(r.trial_cnt),
    }));
  });
}

export async function getDashboardModuleAdoption(params: {
  platformPool: Pool;
  actorUserId: string;
}): Promise<ModuleAdoptionItem[]> {
  const mods = await listModulesRegistry({
    platformPool: params.platformPool,
    actorUserId: params.actorUserId,
  });

  const overrideCounts = await withUserTransaction(
    params.platformPool,
    params.actorUserId,
    async ({ client }) => {
      const res = await client.query<{
        module_code: ModuleCode;
        enables: string;
        disables: string;
      }>(
        `SELECT
           m.module_code,
           count(*) FILTER (WHERE te.entitlement_type = 'ENABLE')::text AS enables,
           count(*) FILTER (WHERE te.entitlement_type = 'DISABLE')::text AS disables
         FROM platform.tenant_entitlements te
         INNER JOIN platform.modules m ON m.id = te.module_id
         WHERE te.effective_from <= now() AND (te.effective_until IS NULL OR te.effective_until > now())
         GROUP BY m.module_code`,
      );
      const map = new Map<ModuleCode, { e: number; d: number }>();
      for (const r of res.rows)
        map.set(r.module_code, { e: Number(r.enables), d: Number(r.disables) });
      return map;
    },
  );

  return mods.map((m) => {
    const ov = overrideCounts.get(m.moduleCode);
    return {
      moduleCode: m.moduleCode,
      moduleName: m.name,
      category: m.category,
      isCore: m.isCore,
      isImplemented: m.moduleCode === "CORE",
      licensedTenantCount: m.licensedTenantCount,
      overrideEnableCount: ov?.e ?? 0,
      overrideDisableCount: ov?.d ?? 0,
    };
  });
}

export async function getDashboardAlerts(params: {
  platformPool: Pool;
  actorUserId: string;
  actorRole: PlatformRole;
  platformMembershipId: string;
}): Promise<PlatformNotificationItem[]> {
  const res = await listPlatformNotifications({
    ...params,
    page: 1,
    pageSize: 10,
  });
  return res.items;
}
