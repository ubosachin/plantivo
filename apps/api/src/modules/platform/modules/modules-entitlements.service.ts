import type {
  EntitlementOverviewItem,
  ModuleCode,
  ModuleRegistryOverviewItem,
  PlanCode,
} from "@plantivo/contracts";
import { recordAuditEvent, withUserTransaction } from "@plantivo/database";
import type { patchEntitlementSchema, upsertEntitlementSchema, z } from "@plantivo/validation";
import type { Pool } from "pg";

import { AppError } from "../../../common/errors.js";
import { getModuleImplementationState } from "../console/console-helpers.js";

export type UpsertEntitlementInput = z.infer<typeof upsertEntitlementSchema>;
export type PatchEntitlementInput = z.infer<typeof patchEntitlementSchema>;

export async function listModulesRegistry(params: {
  platformPool: Pool;
  actorUserId: string;
}): Promise<ModuleRegistryOverviewItem[]> {
  return withUserTransaction(params.platformPool, params.actorUserId, async ({ client }) => {
    const [modsRes, planModsRes, overridesRes, depsRes, activeSubsRes] = await Promise.all([
      client.query<{
        id: string;
        module_code: ModuleCode;
        name: string;
        description: string | null;
        category: string;
        is_core: boolean;
        is_active: boolean;
      }>(`SELECT * FROM platform.modules ORDER BY is_core DESC, category ASC, name ASC`),
      client.query<{
        module_id: string;
        plan_version_id: string;
        plan_code: PlanCode;
        plan_name: string;
        version: number;
      }>(
        `SELECT pm.module_id, pv.id AS plan_version_id, p.plan_code, p.name AS plan_name, pv.version
         FROM platform.plan_modules pm
         INNER JOIN platform.plan_versions pv ON pv.id = pm.plan_version_id
         INNER JOIN platform.plans p ON p.id = pv.plan_id
         WHERE pm.enabled = true`,
      ),
      client.query<{
        module_id: string;
        tenant_id: string;
        entitlement_type: "ENABLE" | "DISABLE";
      }>(
        `SELECT module_id, tenant_id, entitlement_type
         FROM platform.tenant_entitlements
         WHERE effective_from <= now() AND (effective_until IS NULL OR effective_until > now())`,
      ),
      client.query<{
        module_id: string;
        module_code: ModuleCode;
        depends_on_module_id: string;
        depends_on_code: ModuleCode;
      }>(
        `SELECT md.module_id, m1.module_code, md.depends_on_module_id, m2.module_code AS depends_on_code
         FROM platform.module_dependencies md
         INNER JOIN platform.modules m1 ON m1.id = md.module_id
         INNER JOIN platform.modules m2 ON m2.id = md.depends_on_module_id`,
      ),
      client.query<{ tenant_id: string; plan_version_id: string }>(
        `SELECT s.tenant_id, s.plan_version_id
         FROM platform.subscriptions s
         INNER JOIN platform.tenants t ON t.id = s.tenant_id
         WHERE t.status IN ('ACTIVE', 'TRIAL')
           AND s.subscription_status IN ('ACTIVE', 'TRIALING', 'GRACE_PERIOD', 'PAST_DUE')`,
      ),
    ]);

    return modsRes.rows.map((m) => {
      const assocPvs = planModsRes.rows.filter((pm) => pm.module_id === m.id);
      const pvIdSet = new Set(assocPvs.map((a) => a.plan_version_id));
      const ovs = overridesRes.rows.filter((o) => o.module_id === m.id);
      const disabledTenantSet = new Set(
        ovs.filter((o) => o.entitlement_type === "DISABLE").map((o) => o.tenant_id),
      );
      const enabledTenantSet = new Set(
        ovs.filter((o) => o.entitlement_type === "ENABLE").map((o) => o.tenant_id),
      );

      let licensedTenantCount = 0;
      for (const sub of activeSubsRes.rows) {
        if (m.is_core) {
          licensedTenantCount += 1;
        } else if (enabledTenantSet.has(sub.tenant_id)) {
          licensedTenantCount += 1;
        } else if (pvIdSet.has(sub.plan_version_id) && !disabledTenantSet.has(sub.tenant_id)) {
          licensedTenantCount += 1;
        }
      }

      return {
        moduleId: m.id,
        moduleCode: m.module_code,
        name: m.name,
        description: m.description,
        category: m.category,
        isCore: m.is_core,
        isActive: m.is_active,
        implementationState: getModuleImplementationState({
          moduleCode: m.module_code,
          isActive: m.is_active,
        }),
        licensedTenantCount,
        activeOverrideCount: ovs.length,
        associatedPlanVersions: assocPvs.map((a) => ({
          planVersionId: a.plan_version_id,
          planCode: a.plan_code,
          planName: a.plan_name,
          version: a.version,
        })),
        dependencies: depsRes.rows
          .filter((d) => d.module_id === m.id)
          .map((d) => d.depends_on_code),
        dependents: depsRes.rows
          .filter((d) => d.depends_on_module_id === m.id)
          .map((d) => d.module_code),
      };
    });
  });
}

export async function getModuleDetail(params: {
  platformPool: Pool;
  actorUserId: string;
  moduleId: string;
}) {
  const [modules, entitlements] = await Promise.all([
    listModulesRegistry({ platformPool: params.platformPool, actorUserId: params.actorUserId }),
    listTenantEntitlements({
      platformPool: params.platformPool,
      actorUserId: params.actorUserId,
      moduleId: params.moduleId,
    }),
  ]);
  const mod = modules.find((m) => m.moduleId === params.moduleId);
  if (!mod) {
    throw new AppError({
      statusCode: 404,
      code: "NOT_FOUND",
      message: "Module registry record not found.",
    });
  }
  return { module: mod, tenantOverrides: entitlements };
}

export async function listTenantEntitlements(params: {
  platformPool: Pool;
  actorUserId: string;
  tenantId?: string | undefined;
  moduleId?: string | undefined;
}): Promise<EntitlementOverviewItem[]> {
  return withUserTransaction(params.platformPool, params.actorUserId, async ({ client }) => {
    const conditions: string[] = [];
    const values: unknown[] = [];
    if (params.tenantId) {
      values.push(params.tenantId);
      conditions.push(`te.tenant_id = $${values.length}`);
    }
    if (params.moduleId) {
      values.push(params.moduleId);
      conditions.push(`te.module_id = $${values.length}`);
    }
    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

    const res = await client.query<{
      id: string;
      tenant_id: string;
      tenant_name: string;
      tenant_code: string;
      module_id: string;
      module_code: ModuleCode;
      module_name: string;
      entitlement_type: "ENABLE" | "DISABLE";
      effective_from: Date;
      effective_until: Date | null;
      reason: string;
      created_at: Date;
      updated_at: Date;
    }>(
      `SELECT
         te.*,
         t.display_name AS tenant_name,
         t.tenant_code,
         m.module_code,
         m.name AS module_name
       FROM platform.tenant_entitlements te
       INNER JOIN platform.tenants t ON t.id = te.tenant_id
       INNER JOIN platform.modules m ON m.id = te.module_id
       ${whereClause}
       ORDER BY te.updated_at DESC`,
      values,
    );

    return res.rows.map((r) => ({
      entitlementId: r.id,
      tenantId: r.tenant_id,
      tenantName: r.tenant_name,
      tenantCode: r.tenant_code,
      moduleId: r.module_id,
      moduleCode: r.module_code,
      moduleName: r.module_name,
      entitlementType: r.entitlement_type,
      effectiveFrom: new Date(r.effective_from).toISOString(),
      effectiveUntil: r.effective_until ? new Date(r.effective_until).toISOString() : null,
      reason: r.reason,
      createdAt: new Date(r.created_at).toISOString(),
      updatedAt: new Date(r.updated_at).toISOString(),
    }));
  });
}

export async function upsertTenantEntitlement(params: {
  platformPool: Pool;
  actorUserId: string;
  tenantId: string;
  input: UpsertEntitlementInput;
  requestId: string;
}) {
  return withUserTransaction(params.platformPool, params.actorUserId, async ({ client }) => {
    const modRes = await client.query<{ id: string; module_code: ModuleCode; is_core: boolean }>(
      `SELECT id, module_code, is_core FROM platform.modules WHERE id = $1 LIMIT 1`,
      [params.input.moduleId],
    );
    const mod = modRes.rows[0];
    if (!mod) {
      throw new AppError({ statusCode: 404, code: "NOT_FOUND", message: "Module not found." });
    }

    if (mod.is_core && params.input.entitlementType === "DISABLE") {
      throw new AppError({
        statusCode: 400,
        code: "VALIDATION_ERROR",
        message: "CORE authentication & security module cannot be disabled.",
      });
    }

    const effectiveFrom = params.input.effectiveFrom
      ? new Date(params.input.effectiveFrom)
      : new Date();
    const effectiveUntil = params.input.effectiveUntil
      ? new Date(params.input.effectiveUntil)
      : null;

    if (effectiveUntil && effectiveUntil <= effectiveFrom) {
      throw new AppError({
        statusCode: 400,
        code: "VALIDATION_ERROR",
        message: "Entitlement expiration must be later than effective start time.",
      });
    }

    const enabledDependencies: ModuleCode[] = [];

    // Enforce configurable module dependency rules
    if (params.input.entitlementType === "ENABLE") {
      const depsRes = await client.query<{
        depends_on_module_id: string;
        depends_on_code: ModuleCode;
        is_mandatory: boolean;
      }>(
        `SELECT md.depends_on_module_id, m.module_code AS depends_on_code, md.is_mandatory
         FROM platform.module_dependencies md
         INNER JOIN platform.modules m ON m.id = md.depends_on_module_id
         WHERE md.module_id = $1 AND md.is_mandatory = true`,
        [mod.id],
      );

      if (depsRes.rows.length > 0) {
        const subRes = await client.query<{ plan_version_id: string }>(
          `SELECT plan_version_id FROM platform.subscriptions
           WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT 1`,
          [params.tenantId],
        );
        const pvId = subRes.rows[0]?.plan_version_id ?? null;

        for (const dep of depsRes.rows) {
          const ovCheck = await client.query<{ entitlement_type: string }>(
            `SELECT entitlement_type FROM platform.tenant_entitlements
             WHERE tenant_id = $1 AND module_id = $2
               AND effective_from <= now() AND (effective_until IS NULL OR effective_until > now())
             LIMIT 1`,
            [params.tenantId, dep.depends_on_module_id],
          );
          const ov = ovCheck.rows[0]?.entitlement_type;
          let depAllowed = false;
          if (ov === "ENABLE") depAllowed = true;
          else if (ov === "DISABLE") depAllowed = false;
          else if (pvId) {
            const pmCheck = await client.query<{ enabled: boolean }>(
              `SELECT enabled FROM platform.plan_modules
               WHERE plan_version_id = $1 AND module_id = $2 LIMIT 1`,
              [pvId, dep.depends_on_module_id],
            );
            depAllowed = pmCheck.rows[0]?.enabled === true;
          }

          if (!depAllowed) {
            if (!params.input.enableMissingDependencies) {
              throw new AppError({
                statusCode: 400,
                code: "MODULE_DEPENDENCY_VIOLATION",
                message: `Enabling ${mod.module_code} requires prerequisite module ${dep.depends_on_code}.`,
                details: { missingDependency: dep.depends_on_code },
              });
            }
            await client.query(
              `INSERT INTO platform.tenant_entitlements (
                tenant_id, module_id, entitlement_type, effective_from, effective_until, reason
              ) VALUES ($1, $2, 'ENABLE', $3, $4, $5)
              ON CONFLICT (tenant_id, module_id) DO UPDATE
                SET entitlement_type = 'ENABLE', effective_from = EXCLUDED.effective_from,
                    effective_until = EXCLUDED.effective_until, reason = EXCLUDED.reason, updated_at = now()`,
              [
                params.tenantId,
                dep.depends_on_module_id,
                effectiveFrom.toISOString(),
                effectiveUntil ? effectiveUntil.toISOString() : null,
                `Auto-enabled dependency for ${mod.module_code}: ${params.input.reason}`,
              ],
            );
            enabledDependencies.push(dep.depends_on_code);
          }
        }
      }
    }

    const upRes = await client.query<{ id: string }>(
      `INSERT INTO platform.tenant_entitlements (
        tenant_id, module_id, entitlement_type, effective_from, effective_until, reason
      ) VALUES ($1, $2, $3, $4, $5, $6)
      ON CONFLICT (tenant_id, module_id) DO UPDATE
        SET entitlement_type = EXCLUDED.entitlement_type,
            effective_from = EXCLUDED.effective_from,
            effective_until = EXCLUDED.effective_until,
            reason = EXCLUDED.reason,
            updated_at = now()
      RETURNING id`,
      [
        params.tenantId,
        mod.id,
        params.input.entitlementType,
        effectiveFrom.toISOString(),
        effectiveUntil ? effectiveUntil.toISOString() : null,
        params.input.reason,
      ],
    );
    const entId = upRes.rows[0]!.id;

    await recordAuditEvent(client, {
      scope: "PLATFORM",
      tenantId: params.tenantId,
      actorUserId: params.actorUserId,
      actorType: "PLATFORM_ADMIN",
      eventType:
        params.input.entitlementType === "ENABLE"
          ? "MODULE_ENTITLEMENT_ENABLED"
          : "MODULE_ENTITLEMENT_DISABLED",
      entityType: "tenant_entitlement",
      entityId: entId,
      requestId: params.requestId,
      outcome: "success",
      safeMetadata: {
        moduleCode: mod.module_code,
        entitlementType: params.input.entitlementType,
        effectiveUntil: effectiveUntil ? effectiveUntil.toISOString() : null,
        reason: params.input.reason,
      },
    });

    return {
      entitlementId: entId,
      moduleCode: mod.module_code,
      entitlementType: params.input.entitlementType,
      enabledDependencies,
    };
  });
}

export async function patchTenantEntitlement(params: {
  platformPool: Pool;
  actorUserId: string;
  tenantId: string;
  entitlementId: string;
  input: PatchEntitlementInput;
  requestId: string;
}) {
  return withUserTransaction(params.platformPool, params.actorUserId, async ({ client }) => {
    const existing = await client.query<{
      id: string;
      module_id: string;
      module_code: ModuleCode;
      is_core: boolean;
      entitlement_type: "ENABLE" | "DISABLE";
      effective_from: Date;
    }>(
      `SELECT te.id, te.module_id, m.module_code, m.is_core, te.entitlement_type, te.effective_from
       FROM platform.tenant_entitlements te
       INNER JOIN platform.modules m ON m.id = te.module_id
       WHERE te.id = $1 AND te.tenant_id = $2
       FOR UPDATE`,
      [params.entitlementId, params.tenantId],
    );
    const row = existing.rows[0];
    if (!row) {
      throw new AppError({
        statusCode: 404,
        code: "NOT_FOUND",
        message: "Entitlement override not found.",
      });
    }
    const nextType = params.input.entitlementType ?? row.entitlement_type;
    if (row.is_core && nextType === "DISABLE") {
      throw new AppError({
        statusCode: 400,
        code: "VALIDATION_ERROR",
        message: "CORE module cannot be disabled.",
      });
    }

    await client.query(
      `UPDATE platform.tenant_entitlements
       SET entitlement_type = $2,
           effective_until = $3,
           reason = $4,
           updated_at = now()
       WHERE id = $1`,
      [
        params.entitlementId,
        nextType,
        params.input.effectiveUntil === undefined ? null : params.input.effectiveUntil,
        params.input.reason,
      ],
    );

    await recordAuditEvent(client, {
      scope: "PLATFORM",
      tenantId: params.tenantId,
      actorUserId: params.actorUserId,
      actorType: "PLATFORM_ADMIN",
      eventType:
        nextType === "ENABLE" ? "MODULE_ENTITLEMENT_ENABLED" : "MODULE_ENTITLEMENT_DISABLED",
      entityType: "tenant_entitlement",
      entityId: params.entitlementId,
      requestId: params.requestId,
      outcome: "success",
      safeMetadata: {
        moduleCode: row.module_code,
        entitlementType: nextType,
        reason: params.input.reason,
      },
    });

    return {
      entitlementId: params.entitlementId,
      moduleCode: row.module_code,
      entitlementType: nextType,
    };
  });
}

export async function revokeTenantEntitlement(params: {
  platformPool: Pool;
  actorUserId: string;
  tenantId: string;
  entitlementId: string;
  reason: string;
  requestId: string;
}) {
  return withUserTransaction(params.platformPool, params.actorUserId, async ({ client }) => {
    const res = await client.query<{
      id: string;
      module_code: ModuleCode;
      entitlement_type: string;
    }>(
      `DELETE FROM platform.tenant_entitlements te
       USING platform.modules m
       WHERE te.id = $1 AND te.tenant_id = $2 AND m.id = te.module_id
       RETURNING te.id, m.module_code, te.entitlement_type`,
      [params.entitlementId, params.tenantId],
    );
    const deleted = res.rows[0];
    if (!deleted) {
      throw new AppError({
        statusCode: 404,
        code: "NOT_FOUND",
        message: "Entitlement override not found.",
      });
    }

    await recordAuditEvent(client, {
      scope: "PLATFORM",
      tenantId: params.tenantId,
      actorUserId: params.actorUserId,
      actorType: "PLATFORM_ADMIN",
      eventType: "MODULE_ENTITLEMENT_REVOKED",
      entityType: "tenant_entitlement",
      entityId: deleted.id,
      requestId: params.requestId,
      outcome: "success",
      safeMetadata: {
        moduleCode: deleted.module_code,
        restoredPlanDefault: true,
        reason: params.reason,
      },
    });

    return { entitlementId: deleted.id, restoredPlanDefault: true };
  });
}
