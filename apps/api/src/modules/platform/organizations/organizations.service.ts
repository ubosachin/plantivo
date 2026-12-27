import type { ServerConfig } from "@plantivo/config/server";
import {
  DEFAULT_PLANTIVO_BRANDING,
  type ModuleCode,
  type OrganizationDetailResponse,
  type OrganizationListItem,
  type PaginatedResult,
  type PlanCode,
  type PlatformAuditLogItem,
  type SubscriptionStatus,
  type TenantCompanyMetadataItem,
  type TenantEffectiveModuleItem,
  type TenantStatus,
  type TenantStatusHistoryItem,
  type UsageOverviewItem,
  type UsageResourceType,
  type UsageUnit,
} from "@plantivo/contracts";
import { recordAuditEvent, withUserTransaction } from "@plantivo/database";
import { getSubscriptionAccessMode } from "@plantivo/entitlements";
import type { tenantListQuerySchema, updateTenantMetadataSchema, z } from "@plantivo/validation";
import type { Pool, PoolClient } from "pg";

import { AppError } from "../../../common/errors.js";
import { rethrowBoundaryAppError } from "../console/console-auth.middleware.js";
import {
  evaluateUsageHealthStatus,
  getConfiguredWarningThreshold,
  getModuleImplementationState,
  insertDeduplicatedPlatformNotification,
} from "../console/console-helpers.js";

export type TenantListQuery = z.infer<typeof tenantListQuerySchema>;
export type UpdateTenantMetadataInput = z.infer<typeof updateTenantMetadataSchema>;

interface PerTenantAggregateRow {
  tenant_id: string;
  company_count: string;
  plant_count: string;
  warehouse_count: string;
  active_membership_count: string;
  pending_admin_invitations: string;
}

export async function loadPerTenantAggregateMap(
  client: PoolClient,
): Promise<Map<string, PerTenantAggregateRow>> {
  const res = await client.query<PerTenantAggregateRow>(
    `SELECT * FROM platform.get_per_tenant_aggregate_counts()`,
  );
  const map = new Map<string, PerTenantAggregateRow>();
  for (const r of res.rows) {
    map.set(r.tenant_id, r);
  }
  return map;
}

export async function loadLatestStorageLimitsMap(client: PoolClient): Promise<
  Map<
    string,
    {
      usedBytes: number;
      limitBytes: number | null;
      isUnlimited: boolean;
    }
  >
> {
  const res = await client.query<{
    tenant_id: string;
    used_bytes: string | null;
    tenant_limit: string | null;
    tenant_unlimited: boolean | null;
    plan_limit: string | null;
    plan_unlimited: boolean | null;
  }>(
    `SELECT
       t.id AS tenant_id,
       ur.quantity::text AS used_bytes,
       tul.limit_value::text AS tenant_limit,
       tul.is_unlimited AS tenant_unlimited,
       pul.limit_value::text AS plan_limit,
       pul.is_unlimited AS plan_unlimited
     FROM platform.tenants t
     LEFT JOIN platform.usage_records ur
       ON ur.tenant_id = t.id AND ur.resource_type = 'STORAGE_BYTES' AND ur.measurement_period = 'ALL_TIME'
     LEFT JOIN platform.usage_limits tul
       ON tul.tenant_id = t.id AND tul.resource_type = 'STORAGE_BYTES'
     LEFT JOIN LATERAL (
       SELECT s.plan_version_id
       FROM platform.subscriptions s
       WHERE s.tenant_id = t.id
       ORDER BY s.created_at DESC
       LIMIT 1
     ) sub ON true
     LEFT JOIN platform.usage_limits pul
       ON pul.plan_version_id = sub.plan_version_id AND pul.resource_type = 'STORAGE_BYTES'`,
  );

  const map = new Map<
    string,
    { usedBytes: number; limitBytes: number | null; isUnlimited: boolean }
  >();
  for (const row of res.rows) {
    const usedBytes = Number(row.used_bytes ?? "0");
    const isUnlimited =
      row.tenant_unlimited !== null
        ? Boolean(row.tenant_unlimited)
        : row.plan_unlimited !== null
          ? Boolean(row.plan_unlimited)
          : false;
    const limitBytes = isUnlimited
      ? null
      : row.tenant_limit !== null
        ? Number(row.tenant_limit)
        : row.plan_limit !== null
          ? Number(row.plan_limit)
          : null;
    map.set(row.tenant_id, { usedBytes, limitBytes, isUnlimited });
  }
  return map;
}

export async function listOrganizations(params: {
  platformPool: Pool;
  actorUserId: string;
  query: TenantListQuery;
}): Promise<PaginatedResult<OrganizationListItem>> {
  return withUserTransaction(params.platformPool, params.actorUserId, async ({ client }) => {
    const conditions: string[] = [];
    const values: unknown[] = [];

    if (params.query.search) {
      values.push(`%${params.query.search.toLowerCase()}%`);
      const p = `$${values.length}`;
      conditions.push(
        `(lower(t.display_name) LIKE ${p} OR lower(t.tenant_code) LIKE ${p} OR lower(t.slug) LIKE ${p} OR lower(coalesce(pd.hostname, '')) LIKE ${p})`,
      );
    }
    if (params.query.status) {
      values.push(params.query.status);
      conditions.push(`t.status = $${values.length}`);
    }
    if (params.query.subscriptionStatus) {
      values.push(params.query.subscriptionStatus);
      conditions.push(`sub.subscription_status = $${values.length}`);
    }
    if (params.query.planCode) {
      values.push(params.query.planCode);
      conditions.push(`p.plan_code = $${values.length}`);
    }
    if (params.query.industry) {
      values.push(params.query.industry.toLowerCase());
      conditions.push(`lower(t.industry) = $${values.length}`);
    }
    if (params.query.domainStatus) {
      values.push(params.query.domainStatus);
      conditions.push(`pd.verification_status = $${values.length}`);
    }
    if (params.query.createdFrom) {
      values.push(params.query.createdFrom);
      conditions.push(`t.created_at >= $${values.length}::timestamptz`);
    }
    if (params.query.createdTo) {
      values.push(params.query.createdTo);
      conditions.push(`t.created_at <= $${values.length}::timestamptz`);
    }
    if (params.query.expiryBefore) {
      values.push(params.query.expiryBefore);
      conditions.push(`sub.current_period_end <= $${values.length}::timestamptz`);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
    const sortColMap: Record<TenantListQuery["sortBy"], string> = {
      created_at: "t.created_at",
      display_name: "t.display_name",
      tenant_code: "t.tenant_code",
      status: "t.status",
      period_end: "sub.current_period_end",
    };
    const sortCol = sortColMap[params.query.sortBy];
    const sortDir = params.query.sortDir === "asc" ? "ASC" : "DESC";

    const sql = `
      SELECT
        t.id AS tenant_id,
        t.tenant_code,
        t.slug,
        t.display_name,
        t.legal_name,
        t.industry,
        t.country,
        t.status,
        t.version,
        t.created_at,
        pd.hostname AS primary_domain,
        pd.verification_status AS domain_status,
        p.plan_code,
        p.name AS plan_name,
        sub.subscription_status,
        sub.current_period_end,
        sub.trial_ends_at
      FROM platform.tenants t
      LEFT JOIN LATERAL (
        SELECT td.hostname, td.verification_status
        FROM platform.tenant_domains td
        WHERE td.tenant_id = t.id
        ORDER BY td.is_primary DESC, td.created_at ASC
        LIMIT 1
      ) pd ON true
      LEFT JOIN LATERAL (
        SELECT s.plan_version_id, s.subscription_status, s.current_period_end, s.trial_ends_at
        FROM platform.subscriptions s
        WHERE s.tenant_id = t.id
        ORDER BY s.created_at DESC
        LIMIT 1
      ) sub ON true
      LEFT JOIN platform.plan_versions pv ON pv.id = sub.plan_version_id
      LEFT JOIN platform.plans p ON p.id = pv.plan_id
      ${whereClause}
      ORDER BY ${sortCol} ${sortDir} NULLS LAST, t.id ASC
    `;

    const [rowsRes, aggMap, storageMap, thresholdPct] = await Promise.all([
      client.query<{
        tenant_id: string;
        tenant_code: string;
        slug: string;
        display_name: string;
        legal_name: string | null;
        industry: string;
        country: string | null;
        status: TenantStatus;
        version: number;
        created_at: Date;
        primary_domain: string | null;
        domain_status: OrganizationListItem["domainStatus"];
        plan_code: PlanCode | null;
        plan_name: string | null;
        subscription_status: SubscriptionStatus | null;
        current_period_end: Date | null;
        trial_ends_at: Date | null;
      }>(sql, values),
      loadPerTenantAggregateMap(client),
      loadLatestStorageLimitsMap(client),
      getConfiguredWarningThreshold(client),
    ]);

    let items: OrganizationListItem[] = rowsRes.rows.map((r) => {
      const agg = aggMap.get(r.tenant_id);
      const storage = storageMap.get(r.tenant_id);
      const usedBytes = storage?.usedBytes ?? 0;
      const limitBytes = storage?.limitBytes ?? null;
      const usageEval = evaluateUsageHealthStatus({
        currentUsage: usedBytes,
        limitValue: limitBytes,
        isUnlimited: storage?.isUnlimited ?? false,
        warningThresholdPercent: thresholdPct,
      });

      return {
        tenantId: r.tenant_id,
        tenantCode: r.tenant_code,
        slug: r.slug,
        displayName: r.display_name,
        legalName: r.legal_name,
        industry: r.industry,
        country: r.country,
        status: r.status,
        primaryDomain: r.primary_domain,
        domainStatus: r.domain_status,
        planCode: r.plan_code,
        planName: r.plan_name,
        subscriptionStatus: r.subscription_status,
        activeMemberships: Number(agg?.active_membership_count ?? "0"),
        companyCount: Number(agg?.company_count ?? "0"),
        plantCount: Number(agg?.plant_count ?? "0"),
        storageUsedBytes: usedBytes,
        storageLimitBytes: limitBytes,
        usagePeakPercent: usageEval.consumptionPercent,
        periodEnd: r.current_period_end ? new Date(r.current_period_end).toISOString() : null,
        trialEndsAt: r.trial_ends_at ? new Date(r.trial_ends_at).toISOString() : null,
        version: r.version,
        createdAt: new Date(r.created_at).toISOString(),
      };
    });

    if (params.query.usageThreshold !== "all") {
      items = items.filter((it) => {
        if (it.usagePeakPercent === null) return false;
        if (params.query.usageThreshold === "approaching") {
          return it.usagePeakPercent >= thresholdPct;
        }
        if (params.query.usageThreshold === "reached") {
          return it.usagePeakPercent >= 100;
        }
        return it.usagePeakPercent > 100;
      });
    }

    const total = items.length;
    const offset = (params.query.page - 1) * params.query.pageSize;
    const paged = items.slice(offset, offset + params.query.pageSize);
    return {
      items: paged,
      total,
      page: params.query.page,
      pageSize: params.query.pageSize,
      totalPages: Math.max(1, Math.ceil(total / params.query.pageSize)),
    };
  });
}

async function computeTenantUsageInTx(
  client: PoolClient,
  tenantId: string,
  tenantName: string,
  tenantCode: string,
  planVersionId: string | null,
  aggCounts: PerTenantAggregateRow | undefined,
  warningThresholdPercent: number,
): Promise<UsageOverviewItem[]> {
  const DEFAULT_UNITS: Record<UsageResourceType, UsageUnit> = {
    MAX_USERS: "COUNT",
    MAX_COMPANIES: "COUNT",
    MAX_PLANTS: "COUNT",
    MAX_WAREHOUSES: "COUNT",
    STORAGE_BYTES: "BYTES",
    MONTHLY_API_CALLS: "REQUESTS",
    MONTHLY_EXPORTS: "EXPORTS",
  };

  const [limitsRes, usageRes] = await Promise.all([
    client.query<{
      plan_version_id: string | null;
      tenant_id: string | null;
      resource_type: UsageResourceType;
      unit: UsageUnit;
      limit_value: string | null;
      is_unlimited: boolean;
    }>(
      `SELECT plan_version_id, tenant_id, resource_type, unit, limit_value::text, is_unlimited
       FROM platform.usage_limits
       WHERE tenant_id = $1 OR ($2::uuid IS NOT NULL AND plan_version_id = $2::uuid)`,
      [tenantId, planVersionId],
    ),
    client.query<{
      resource_type: UsageResourceType;
      quantity: string;
      last_calculated_at: Date;
    }>(
      `SELECT resource_type, quantity::text, last_calculated_at
       FROM platform.usage_records
       WHERE tenant_id = $1
       ORDER BY last_calculated_at DESC`,
      [tenantId],
    ),
  ]);

  const usageMap = new Map<UsageResourceType, { qty: number; calculatedAt: string }>();
  for (const r of usageRes.rows) {
    if (!usageMap.has(r.resource_type)) {
      usageMap.set(r.resource_type, {
        qty: Number(r.quantity),
        calculatedAt: new Date(r.last_calculated_at).toISOString(),
      });
    }
  }

  // Derive live structural counts from approved boundary aggregates
  const liveCountMap = new Map<UsageResourceType, number>([
    ["MAX_USERS", Number(aggCounts?.active_membership_count ?? "0")],
    ["MAX_COMPANIES", Number(aggCounts?.company_count ?? "0")],
    ["MAX_PLANTS", Number(aggCounts?.plant_count ?? "0")],
    ["MAX_WAREHOUSES", Number(aggCounts?.warehouse_count ?? "0")],
  ]);

  const resources: UsageResourceType[] = [
    "MAX_USERS",
    "MAX_COMPANIES",
    "MAX_PLANTS",
    "MAX_WAREHOUSES",
    "STORAGE_BYTES",
    "MONTHLY_API_CALLS",
    "MONTHLY_EXPORTS",
  ];

  return resources.map((resourceType) => {
    const tenantLimit = limitsRes.rows.find(
      (l) => l.tenant_id === tenantId && l.resource_type === resourceType,
    );
    const planLimit = limitsRes.rows.find(
      (l) => l.plan_version_id !== null && l.resource_type === resourceType,
    );
    const chosen = tenantLimit ?? planLimit;
    const isUnlimited = chosen ? chosen.is_unlimited : false;
    const limitValue = chosen && !chosen.is_unlimited ? Number(chosen.limit_value ?? "0") : null;
    const source: UsageOverviewItem["source"] = tenantLimit
      ? isUnlimited
        ? "UNLIMITED"
        : "TENANT_OVERRIDE"
      : planLimit
        ? isUnlimited
          ? "UNLIMITED"
          : "PLAN_DEFAULT"
        : "UNLIMITED";

    const recorded = usageMap.get(resourceType);
    const currentUsage = liveCountMap.has(resourceType)
      ? (liveCountMap.get(resourceType) ?? 0)
      : recorded
        ? recorded.qty
        : null;

    const evaluated = evaluateUsageHealthStatus({
      currentUsage,
      limitValue,
      isUnlimited: chosen ? isUnlimited : true,
      warningThresholdPercent,
    });

    return {
      tenantId,
      tenantName,
      tenantCode,
      resourceType,
      unit: chosen?.unit ?? DEFAULT_UNITS[resourceType],
      currentUsage,
      limitValue,
      isUnlimited: chosen ? isUnlimited : true,
      remainingAllowance: evaluated.remainingAllowance,
      consumptionPercent: evaluated.consumptionPercent,
      lastCalculatedAt: recorded?.calculatedAt ?? null,
      status: evaluated.status,
      source,
    };
  });
}

export async function getOrganizationDetail(params: {
  platformPool: Pool;
  actorUserId: string;
  tenantId: string;
}): Promise<OrganizationDetailResponse> {
  return withUserTransaction(params.platformPool, params.actorUserId, async ({ client }) => {
    const tenantRes = await client.query<{
      id: string;
      tenant_code: string;
      slug: string;
      display_name: string;
      legal_name: string | null;
      industry: string;
      country: string | null;
      status: TenantStatus;
      default_timezone: string;
      default_currency: string;
      default_language: string;
      primary_contact_email: string | null;
      primary_contact_phone: string | null;
      suspended_at: Date | null;
      suspension_reason: string | null;
      suspension_reference: string | null;
      archived_at: Date | null;
      archive_reason: string | null;
      version: number;
      created_at: Date;
    }>(`SELECT * FROM platform.tenants WHERE id = $1 LIMIT 1`, [params.tenantId]);

    const t = tenantRes.rows[0];
    if (!t) {
      throw new AppError({
        statusCode: 404,
        code: "TENANT_NOT_FOUND",
        message: "Organization was not found.",
      });
    }

    const [
      aggMap,
      thresholdPct,
      brandingRes,
      domainsRes,
      subRes,
      modulesRes,
      entitlementsRes,
      depsRes,
      statusHistRes,
      companiesRes,
      adminsRes,
      secSumRes,
      secEventsRes,
      auditRes,
    ] = await Promise.all([
      loadPerTenantAggregateMap(client),
      getConfiguredWarningThreshold(client),
      client.query<{
        display_name: string;
        logo_object_key: string | null;
        favicon_object_key: string | null;
        login_image_object_key: string | null;
        primary_color: string;
        secondary_color: string;
        accent_color: string;
        support_email: string | null;
        support_phone: string | null;
      }>(`SELECT * FROM platform.tenant_branding WHERE tenant_id = $1 LIMIT 1`, [params.tenantId]),
      client.query<{
        id: string;
        hostname: string;
        domain_type: "SUBDOMAIN" | "CUSTOM_DOMAIN";
        verification_status: "PENDING" | "VERIFIED" | "FAILED" | "REVOKED";
        verified_at: Date | null;
        is_primary: boolean;
        created_at: Date;
        updated_at: Date;
      }>(
        `SELECT * FROM platform.tenant_domains WHERE tenant_id = $1 ORDER BY is_primary DESC, created_at ASC`,
        [params.tenantId],
      ),
      client.query<{
        id: string;
        plan_id: string;
        plan_code: PlanCode;
        plan_name: string;
        plan_version_id: string;
        plan_version: number;
        billing_cycle: "MONTHLY" | "ANNUAL" | "CUSTOM";
        subscription_status: SubscriptionStatus;
        starts_at: Date;
        trial_ends_at: Date | null;
        current_period_start: Date;
        current_period_end: Date;
        grace_period_ends_at: Date | null;
        cancel_at_period_end: boolean;
        created_at: Date;
      }>(
        `SELECT
           s.*,
           pv.version AS plan_version,
           p.id AS plan_id,
           p.plan_code,
           p.name AS plan_name
         FROM platform.subscriptions s
         INNER JOIN platform.plan_versions pv ON pv.id = s.plan_version_id
         INNER JOIN platform.plans p ON p.id = pv.plan_id
         WHERE s.tenant_id = $1
         ORDER BY s.created_at DESC
         LIMIT 1`,
        [params.tenantId],
      ),
      client.query<{
        id: string;
        module_code: ModuleCode;
        name: string;
        category: string;
        description: string | null;
        is_core: boolean;
        is_active: boolean;
      }>(`SELECT * FROM platform.modules ORDER BY is_core DESC, name ASC`),
      client.query<{
        id: string;
        module_id: string;
        entitlement_type: "ENABLE" | "DISABLE";
        reason: string;
        effective_from: Date;
        effective_until: Date | null;
      }>(`SELECT * FROM platform.tenant_entitlements WHERE tenant_id = $1`, [params.tenantId]),
      client.query<{ module_id: string; depends_on_code: ModuleCode }>(
        `SELECT md.module_id, m.module_code AS depends_on_code
         FROM platform.module_dependencies md
         INNER JOIN platform.modules m ON m.id = md.depends_on_module_id`,
      ),
      client.query<{
        id: string;
        previous_status: TenantStatus;
        new_status: TenantStatus;
        reason: string;
        reference_code: string | null;
        request_id: string;
        created_at: Date;
        actor_name: string | null;
        actor_email: string | null;
      }>(
        `SELECT tsh.*, u.display_name AS actor_name, u.normalized_email AS actor_email
         FROM platform.tenant_status_history tsh
         LEFT JOIN identity.users u ON u.id = tsh.actor_id
         WHERE tsh.tenant_id = $1
         ORDER BY tsh.created_at DESC
         LIMIT 30`,
        [params.tenantId],
      ),
      client.query<{
        company_id: string;
        company_code: string;
        legal_name: string;
        display_name: string;
        status: "active" | "inactive";
        branch_count: string;
        plant_count: string;
        warehouse_count: string;
        active_membership_count: string;
      }>(`SELECT * FROM platform.get_tenant_company_metadata($1)`, [params.tenantId]),
      client.query<{
        tenant_membership_id: string;
        user_id: string;
        tenant_id: string;
        tenant_name: string;
        tenant_code: string;
        display_name: string;
        normalized_email: string;
        membership_type: "OWNER" | "ADMIN";
        membership_status: "invited" | "active" | "inactive" | "suspended" | "disabled";
        user_status: "invited" | "active" | "inactive" | "suspended" | "disabled";
        mfa_enabled: boolean;
        latest_invitation_id: string | null;
        invitation_status: "pending" | "accepted" | "revoked" | "expired" | "none";
        invitation_expires_at: Date | null;
        invited_at: Date | null;
        accepted_at: Date | null;
      }>(`SELECT * FROM platform.list_tenant_admin_directory($1)`, [params.tenantId]),
      client.query<{
        active_sessions_count: string;
        mfa_enabled_admins_count: string;
        total_admins_count: string;
        failed_logins_24h: string;
        pending_invitations_count: string;
      }>(`SELECT * FROM platform.get_tenant_security_summary($1)`, [params.tenantId]),
      client.query<{
        id: string;
        event_type: string;
        severity: string;
        created_at: Date;
        request_id: string;
      }>(`SELECT * FROM platform.list_tenant_recent_security_events($1, 20)`, [params.tenantId]),
      client.query<{
        id: string;
        created_at: Date;
        actor_user_id: string | null;
        actor_name: string | null;
        actor_email: string | null;
        actor_type: string;
        event_type: string;
        target_tenant_id: string | null;
        entity_type: string;
        entity_id: string;
        outcome: "success" | "denied" | "failure";
        request_id: string;
        safe_metadata: Record<string, unknown>;
      }>(
        `SELECT pal.*, u.display_name AS actor_name, u.normalized_email AS actor_email
         FROM audit.platform_audit_logs pal
         LEFT JOIN identity.users u ON u.id = pal.actor_user_id
         WHERE pal.target_tenant_id = $1
         ORDER BY pal.created_at DESC
         LIMIT 50`,
        [params.tenantId],
      ),
    ]);

    const agg = aggMap.get(t.id);
    const sub = subRes.rows[0] ?? null;
    const planModulesSet = new Set<string>();
    if (sub) {
      const pmRes = await client.query<{ module_id: string }>(
        `SELECT module_id FROM platform.plan_modules WHERE plan_version_id = $1 AND enabled = true`,
        [sub.plan_version_id],
      );
      for (const r of pmRes.rows) planModulesSet.add(r.module_id);
    }

    const accessMode = getSubscriptionAccessMode(
      t.status,
      sub
        ? {
            subscriptionStatus: sub.subscription_status,
            currentPeriodEnd: new Date(sub.current_period_end),
            trialEndsAt: sub.trial_ends_at ? new Date(sub.trial_ends_at) : null,
            gracePeriodEndsAt: sub.grace_period_ends_at ? new Date(sub.grace_period_ends_at) : null,
          }
        : null,
    );

    const depMap = new Map<string, ModuleCode[]>();
    for (const d of depsRes.rows) {
      const arr = depMap.get(d.module_id) ?? [];
      arr.push(d.depends_on_code);
      depMap.set(d.module_id, arr);
    }

    const now = new Date();
    const modules: TenantEffectiveModuleItem[] = modulesRes.rows.map((m) => {
      const ov = entitlementsRes.rows.find((e) => e.module_id === m.id);
      const ovActive =
        ov &&
        new Date(ov.effective_from) <= now &&
        (!ov.effective_until || new Date(ov.effective_until) > now)
          ? ov
          : null;
      const includedInPlan = planModulesSet.has(m.id);
      const subEligible =
        accessMode === "FULL" || accessMode === "TRIAL" || accessMode === "GRACE_READ_ONLY";
      let effectiveAllowed = false;
      if (m.is_active && subEligible) {
        if (m.is_core) effectiveAllowed = true;
        else if (ovActive) effectiveAllowed = ovActive.entitlement_type === "ENABLE";
        else effectiveAllowed = includedInPlan;
      }

      return {
        moduleId: m.id,
        moduleCode: m.module_code,
        moduleName: m.name,
        category: m.category,
        description: m.description,
        isCore: m.is_core,
        isActive: m.is_active,
        implementationState: getModuleImplementationState({
          moduleCode: m.module_code,
          isActive: m.is_active,
        }),
        includedInPlan,
        overrideType: ovActive ? ovActive.entitlement_type : null,
        overrideId: ov ? ov.id : null,
        overrideReason: ov ? ov.reason : null,
        effectiveFrom: ov ? new Date(ov.effective_from).toISOString() : null,
        effectiveUntil: ov?.effective_until ? new Date(ov.effective_until).toISOString() : null,
        effectiveAllowed,
        accessMode,
        dependencies: depMap.get(m.id) ?? [],
      };
    });

    const usage = await computeTenantUsageInTx(
      client,
      t.id,
      t.display_name,
      t.tenant_code,
      sub?.plan_version_id ?? null,
      agg,
      thresholdPct,
    );

    const storageUsageItem = usage.find((u) => u.resourceType === "STORAGE_BYTES");
    const peakPct = usage.reduce<number | null>((max, u) => {
      if (u.consumptionPercent === null) return max;
      return max === null ? u.consumptionPercent : Math.max(max, u.consumptionPercent);
    }, null);

    const primaryDom = domainsRes.rows.find((d) => d.is_primary) ?? domainsRes.rows[0] ?? null;
    const bRow = brandingRes.rows[0];
    const branding = {
      displayName: bRow?.display_name ?? t.display_name,
      tagline: DEFAULT_PLANTIVO_BRANDING.tagline,
      logoObjectKey: bRow?.logo_object_key ?? null,
      faviconObjectKey: bRow?.favicon_object_key ?? null,
      loginImageObjectKey: bRow?.login_image_object_key ?? null,
      primaryColor: bRow?.primary_color ?? DEFAULT_PLANTIVO_BRANDING.primaryColor,
      secondaryColor: bRow?.secondary_color ?? DEFAULT_PLANTIVO_BRANDING.secondaryColor,
      accentColor: bRow?.accent_color ?? DEFAULT_PLANTIVO_BRANDING.accentColor,
      supportEmail: bRow?.support_email ?? t.primary_contact_email ?? null,
      supportPhone: bRow?.support_phone ?? t.primary_contact_phone ?? null,
    };

    const secSum = secSumRes.rows[0];

    const companies: TenantCompanyMetadataItem[] = companiesRes.rows.map((c) => ({
      companyId: c.company_id,
      companyCode: c.company_code,
      legalName: c.legal_name,
      displayName: c.display_name,
      status: c.status,
      branchCount: Number(c.branch_count),
      plantCount: Number(c.plant_count),
      warehouseCount: Number(c.warehouse_count),
      activeMembershipCount: Number(c.active_membership_count),
    }));

    const statusHistory: TenantStatusHistoryItem[] = statusHistRes.rows.map((s) => ({
      id: s.id,
      previousStatus: s.previous_status,
      newStatus: s.new_status,
      reason: s.reason,
      referenceCode: s.reference_code,
      actorName: s.actor_name,
      actorEmail: s.actor_email,
      requestId: s.request_id,
      createdAt: new Date(s.created_at).toISOString(),
    }));

    const recentActivity: PlatformAuditLogItem[] = auditRes.rows.map((a) => ({
      id: a.id,
      createdAt: new Date(a.created_at).toISOString(),
      actorUserId: a.actor_user_id,
      actorName: a.actor_name,
      actorEmail: a.actor_email,
      actorType: a.actor_type,
      actorRole: null,
      eventType: a.event_type,
      targetTenantId: a.target_tenant_id,
      targetTenantName: t.display_name,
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
      organization: {
        tenantId: t.id,
        tenantCode: t.tenant_code,
        slug: t.slug,
        displayName: t.display_name,
        legalName: t.legal_name,
        industry: t.industry,
        country: t.country,
        status: t.status,
        primaryDomain: primaryDom?.hostname ?? null,
        domainStatus: primaryDom?.verification_status ?? null,
        planCode: sub?.plan_code ?? null,
        planName: sub?.plan_name ?? null,
        subscriptionStatus: sub?.subscription_status ?? null,
        activeMemberships: Number(agg?.active_membership_count ?? "0"),
        companyCount: Number(agg?.company_count ?? "0"),
        plantCount: Number(agg?.plant_count ?? "0"),
        storageUsedBytes: storageUsageItem?.currentUsage ?? 0,
        storageLimitBytes: storageUsageItem?.limitValue ?? null,
        usagePeakPercent: peakPct,
        periodEnd: sub ? new Date(sub.current_period_end).toISOString() : null,
        trialEndsAt: sub?.trial_ends_at ? new Date(sub.trial_ends_at).toISOString() : null,
        version: t.version,
        createdAt: new Date(t.created_at).toISOString(),
        defaultTimezone: t.default_timezone,
        defaultCurrency: t.default_currency,
        defaultLanguage: t.default_language,
        primaryContactEmail: t.primary_contact_email,
        primaryContactPhone: t.primary_contact_phone,
        suspendedAt: t.suspended_at ? new Date(t.suspended_at).toISOString() : null,
        suspensionReason: t.suspension_reason,
        suspensionReference: t.suspension_reference,
        archivedAt: t.archived_at ? new Date(t.archived_at).toISOString() : null,
        archiveReason: t.archive_reason,
      },
      branding,
      statusHistory,
      companies,
      administrators: adminsRes.rows.map((a) => ({
        tenantMembershipId: a.tenant_membership_id,
        userId: a.user_id,
        tenantId: a.tenant_id,
        tenantName: a.tenant_name,
        tenantCode: a.tenant_code,
        displayName: a.display_name,
        normalizedEmail: a.normalized_email,
        membershipType: a.membership_type,
        membershipStatus: a.membership_status,
        userStatus: a.user_status,
        mfaEnabled: a.mfa_enabled,
        latestInvitationId: a.latest_invitation_id,
        invitationStatus: a.invitation_status,
        invitationExpiresAt: a.invitation_expires_at
          ? new Date(a.invitation_expires_at).toISOString()
          : null,
        invitedAt: a.invited_at ? new Date(a.invited_at).toISOString() : null,
        acceptedAt: a.accepted_at ? new Date(a.accepted_at).toISOString() : null,
      })),
      subscription: sub
        ? {
            subscriptionId: sub.id,
            tenantId: t.id,
            tenantName: t.display_name,
            tenantCode: t.tenant_code,
            planId: sub.plan_id,
            planCode: sub.plan_code,
            planName: sub.plan_name,
            planVersionId: sub.plan_version_id,
            planVersion: sub.plan_version,
            billingCycle: sub.billing_cycle,
            subscriptionStatus: sub.subscription_status,
            startsAt: new Date(sub.starts_at).toISOString(),
            trialEndsAt: sub.trial_ends_at ? new Date(sub.trial_ends_at).toISOString() : null,
            currentPeriodStart: new Date(sub.current_period_start).toISOString(),
            currentPeriodEnd: new Date(sub.current_period_end).toISOString(),
            gracePeriodEndsAt: sub.grace_period_ends_at
              ? new Date(sub.grace_period_ends_at).toISOString()
              : null,
            daysRemaining: Math.ceil(
              (new Date(sub.current_period_end).getTime() - Date.now()) / (24 * 60 * 60 * 1000),
            ),
            cancelAtPeriodEnd: sub.cancel_at_period_end,
            createdAt: new Date(sub.created_at).toISOString(),
          }
        : null,
      modules,
      usage,
      domains: domainsRes.rows.map((d) => ({
        domainId: d.id,
        tenantId: t.id,
        tenantName: t.display_name,
        tenantCode: t.tenant_code,
        hostname: d.hostname,
        domainType: d.domain_type,
        verificationStatus: d.verification_status,
        verifiedAt: d.verified_at ? new Date(d.verified_at).toISOString() : null,
        isPrimary: d.is_primary,
        createdAt: new Date(d.created_at).toISOString(),
        updatedAt: new Date(d.updated_at).toISOString(),
      })),
      securitySummary: {
        activeSessionsCount: Number(secSum?.active_sessions_count ?? "0"),
        mfaEnabledAdminsCount: Number(secSum?.mfa_enabled_admins_count ?? "0"),
        totalAdminsCount: Number(secSum?.total_admins_count ?? "0"),
        failedLoginsLast24h: Number(secSum?.failed_logins_24h ?? "0"),
        pendingInvitationsCount: Number(secSum?.pending_invitations_count ?? "0"),
        recentEvents: secEventsRes.rows.map((e) => ({
          id: e.id,
          eventType: e.event_type,
          severity: e.severity,
          createdAt: new Date(e.created_at).toISOString(),
          requestId: e.request_id,
        })),
      },
      recentActivity,
    };
  });
}

export async function updateOrganizationMetadata(params: {
  platformPool: Pool;
  actorUserId: string;
  tenantId: string;
  input: UpdateTenantMetadataInput;
  requestId: string;
}): Promise<OrganizationDetailResponse["organization"]> {
  try {
    await withUserTransaction(params.platformPool, params.actorUserId, async ({ client }) => {
      const prevRes = await client.query<{
        display_name: string;
        industry: string;
        default_timezone: string;
        default_currency: string;
        default_language: string;
        version: number;
      }>(`SELECT * FROM platform.tenants WHERE id = $1 FOR UPDATE`, [params.tenantId]);
      const prev = prevRes.rows[0];
      if (!prev) {
        throw new AppError({
          statusCode: 404,
          code: "TENANT_NOT_FOUND",
          message: "Organization was not found.",
        });
      }
      if (prev.version !== params.input.expectedVersion) {
        throw new AppError({
          statusCode: 409,
          code: "CONFLICT",
          message: "Organization record was modified concurrently; refresh and retry.",
        });
      }

      await client.query(
        `UPDATE platform.tenants
         SET display_name = $2,
             legal_name = $3,
             industry = $4,
             country = $5,
             default_timezone = $6,
             default_currency = $7,
             default_language = $8,
             primary_contact_email = $9,
             primary_contact_phone = $10,
             version = version + 1,
             updated_at = now()
         WHERE id = $1`,
        [
          params.tenantId,
          params.input.displayName,
          params.input.legalName ?? null,
          params.input.industry,
          params.input.country ?? null,
          params.input.defaultTimezone,
          params.input.defaultCurrency,
          params.input.defaultLanguage,
          params.input.primaryContactEmail ?? null,
          params.input.primaryContactPhone ?? null,
        ],
      );

      await client.query(
        `UPDATE platform.tenant_branding
         SET display_name = $2, updated_at = now()
         WHERE tenant_id = $1`,
        [params.tenantId, params.input.displayName],
      );

      await recordAuditEvent(client, {
        scope: "PLATFORM",
        tenantId: params.tenantId,
        actorUserId: params.actorUserId,
        actorType: "PLATFORM_ADMIN",
        eventType: "TENANT_UPDATED",
        entityType: "tenant",
        entityId: params.tenantId,
        requestId: params.requestId,
        outcome: "success",
        safeMetadata: {
          before: {
            displayName: prev.display_name,
            industry: prev.industry,
            timezone: prev.default_timezone,
            currency: prev.default_currency,
            language: prev.default_language,
          },
          after: {
            displayName: params.input.displayName,
            industry: params.input.industry,
            timezone: params.input.defaultTimezone,
            currency: params.input.defaultCurrency,
            language: params.input.defaultLanguage,
          },
        },
      });
    });

    const detail = await getOrganizationDetail({
      platformPool: params.platformPool,
      actorUserId: params.actorUserId,
      tenantId: params.tenantId,
    });
    return detail.organization;
  } catch (err) {
    rethrowBoundaryAppError(err);
  }
}

export async function transitionOrganizationLifecycle(params: {
  platformPool: Pool;
  config: ServerConfig;
  actorUserId: string;
  tenantId: string;
  targetStatus: "SUSPENDED" | "ACTIVE" | "TRIAL" | "ARCHIVED";
  confirmOrganizationName?: string | undefined;
  reason: string;
  referenceCode?: string | undefined;
  expectedVersion: number;
  requestId: string;
}): Promise<{
  tenantId: string;
  previousStatus: TenantStatus;
  newStatus: TenantStatus;
  newVersion: number;
  revokedSessionsCount: number;
}> {
  try {
    return await withUserTransaction(
      params.platformPool,
      params.actorUserId,
      async ({ client }) => {
        const tenantRes = await client.query<{ display_name: string }>(
          `SELECT display_name FROM platform.tenants WHERE id = $1 LIMIT 1`,
          [params.tenantId],
        );
        const t = tenantRes.rows[0];
        if (!t) {
          throw new AppError({
            statusCode: 404,
            code: "TENANT_NOT_FOUND",
            message: "Organization was not found.",
          });
        }

        if (params.targetStatus === "SUSPENDED" || params.targetStatus === "ARCHIVED") {
          if (
            !params.confirmOrganizationName ||
            params.confirmOrganizationName.trim().toLowerCase() !==
              t.display_name.trim().toLowerCase()
          ) {
            throw new AppError({
              statusCode: 400,
              code: "VALIDATION_ERROR",
              message: `Confirmation organization name must match '${t.display_name}'.`,
            });
          }
        }

        const res = await client.query<{
          tenant_id: string;
          previous_status: TenantStatus;
          new_status: TenantStatus;
          new_version: number;
          revoked_sessions_count: number;
        }>(`SELECT * FROM platform.transition_tenant_lifecycle($1, $2, $3, $4, $5, $6, $7)`, [
          params.tenantId,
          params.targetStatus,
          params.reason,
          params.referenceCode ?? null,
          params.actorUserId,
          params.requestId,
          params.expectedVersion,
        ]);
        const row = res.rows[0]!;

        const eventType =
          params.targetStatus === "SUSPENDED"
            ? "TENANT_SUSPENDED"
            : params.targetStatus === "ARCHIVED"
              ? "TENANT_ARCHIVED"
              : "TENANT_REACTIVATED";

        await recordAuditEvent(client, {
          scope: "PLATFORM",
          tenantId: params.tenantId,
          actorUserId: params.actorUserId,
          actorType: "PLATFORM_ADMIN",
          eventType,
          entityType: "tenant",
          entityId: params.tenantId,
          requestId: params.requestId,
          outcome: "success",
          safeMetadata: {
            previousStatus: row.previous_status,
            newStatus: row.new_status,
            reason: params.reason,
            referenceCode: params.referenceCode ?? null,
            revokedSessionsCount: row.revoked_sessions_count,
          },
        });

        if (params.targetStatus === "SUSPENDED") {
          await insertDeduplicatedPlatformNotification(client, {
            category: "ORGANIZATION_SUSPENDED",
            severity: "high",
            title: `Organization Suspended: ${t.display_name}`,
            message: `Organization workspace was suspended (${params.reason}). ${row.revoked_sessions_count} active session(s) revoked.`,
            relatedTenantId: params.tenantId,
            relatedResource: `/organizations/${params.tenantId}`,
            targetRoles: [
              "PLATFORM_OWNER",
              "PLATFORM_ADMIN",
              "PLATFORM_SUPPORT",
              "PLATFORM_AUDITOR",
            ],
            deduplicationKey: `org-suspended-${params.tenantId}-${row.new_version}`,
          });
        }

        return {
          tenantId: row.tenant_id,
          previousStatus: row.previous_status,
          newStatus: row.new_status,
          newVersion: row.new_version,
          revokedSessionsCount: row.revoked_sessions_count,
        };
      },
    );
  } catch (err) {
    rethrowBoundaryAppError(err);
  }
}
