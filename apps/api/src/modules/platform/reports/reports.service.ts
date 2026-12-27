import crypto from "node:crypto";

import { evaluatePlatformPermission } from "@plantivo/authorization";
import type { ServerConfig } from "@plantivo/config/server";
import type {
  OperationalExportRecord,
  OperationalReportCatalogItem,
  OperationalReportPreview,
  PlatformPermissionCode,
  PlatformPrincipal,
} from "@plantivo/contracts";
import { recordAuditEvent, sanitizeAuditMetadata, withUserTransaction } from "@plantivo/database";
import { readPlatformExportFile, savePlatformExportFile } from "@plantivo/tenancy";
import type { exportReportSchema, z } from "@plantivo/validation";
import type { Pool } from "pg";

import { AppError } from "../../../common/errors.js";
import { listClientAdministrators } from "../administrators/administrators.service.js";
import { listModulesRegistry } from "../modules/modules-entitlements.service.js";
import { listBackgroundJobs } from "../monitoring/monitoring.service.js";
import { listOrganizations } from "../organizations/organizations.service.js";
import {
  listPlatformAuditLogs,
  listPlatformSecurityEvents,
} from "../security/security-audit.service.js";
import { listSubscriptions } from "../subscriptions/console-subscriptions.service.js";
import { listPlatformUsage } from "../usage/console-usage.service.js";

import {
  buildSafeCsvBuffer,
  buildSafeXlsxBuffer,
  type ReportCellValue,
} from "./spreadsheet-writer.js";

export type ReportCode = OperationalReportCatalogItem["reportCode"];
export type ExportReportInput = z.infer<typeof exportReportSchema>;

interface ReportDefinition {
  reportCode: ReportCode;
  title: string;
  description: string;
  category: string;
  requiredPermission: PlatformPermissionCode;
  exportPermission: PlatformPermissionCode;
}

export const OPERATIONAL_REPORT_CATALOG: readonly ReportDefinition[] = [
  {
    reportCode: "ORGANIZATION_DIRECTORY",
    title: "Organization Directory",
    description:
      "All tenant organizations with tenant codes, lifecycle status, industry, primary domain, plan, and aggregate organization counts.",
    category: "Customer Management",
    requiredPermission: "platform.reports.read",
    exportPermission: "platform.reports.export",
  },
  {
    reportCode: "ACTIVE_SUSPENDED_ORGANIZATIONS",
    title: "Active & Suspended Organizations",
    description:
      "Focused breakdown of operational active vs. suspended or archived tenant organizations for lifecycle review.",
    category: "Customer Management",
    requiredPermission: "platform.reports.read",
    exportPermission: "platform.reports.export",
  },
  {
    reportCode: "SUBSCRIPTION_STATUS",
    title: "Subscription Status Report",
    description:
      "Plan assignments, subscription versions, lifecycle states, and current period boundaries across customer workspaces.",
    category: "Commercial",
    requiredPermission: "platform.subscriptions.read",
    exportPermission: "platform.reports.export",
  },
  {
    reportCode: "TRIAL_EXPIRY",
    title: "Trial Expiry Schedule",
    description:
      "Trialing workspaces and upcoming renewal or expiry milestones sorted chronologically.",
    category: "Commercial",
    requiredPermission: "platform.subscriptions.read",
    exportPermission: "platform.reports.export",
  },
  {
    reportCode: "MODULE_ADOPTION",
    title: "Module Adoption & Licensing",
    description:
      "Registered Plantivo ERP modules, implementation state, included plans, active overrides, and workspace reach.",
    category: "Commercial",
    requiredPermission: "platform.modules.read",
    exportPermission: "platform.reports.export",
  },
  {
    reportCode: "RESOURCE_CONSUMPTION",
    title: "Resource Usage & Quota Health",
    description:
      "Configured limits, measured consumption, consumption percentages, and threshold status across tenants.",
    category: "Commercial",
    requiredPermission: "platform.usage.read",
    exportPermission: "platform.reports.export",
  },
  {
    reportCode: "PENDING_ADMIN_INVITATIONS",
    title: "Client Administrator Onboarding",
    description:
      "Tenant owners and company administrators with invitation state, MFA readiness, and last sign-in metadata.",
    category: "Customer Management",
    requiredPermission: "platform.tenant_admins.read",
    exportPermission: "platform.reports.export",
  },
  {
    reportCode: "PLATFORM_ADMIN_ACTIVITY",
    title: "Platform Administrative Activity",
    description:
      "Immutable audit ledger summary of administrative operations executed across Plantivo Console.",
    category: "Security & Audit",
    requiredPermission: "platform.audit.read",
    exportPermission: "platform.reports.export",
  },
  {
    reportCode: "PLATFORM_SECURITY_SUMMARY",
    title: "Platform Security Events",
    description:
      "Authentication anomalies, MFA challenges, session revocations, and privilege-change records in the platform realm.",
    category: "Security & Audit",
    requiredPermission: "platform.security.read",
    exportPermission: "platform.reports.export",
  },
  {
    reportCode: "BACKGROUND_JOB_SUMMARY",
    title: "Background Queue Operations",
    description:
      "Recent pg-boss queue executions, retry attempts, and sanitized failure categories across workers.",
    category: "System",
    requiredPermission: "platform.system.read",
    exportPermission: "platform.reports.export",
  },
];

function getReportDefinition(reportCode: ReportCode): ReportDefinition {
  const def = OPERATIONAL_REPORT_CATALOG.find((item) => item.reportCode === reportCode);
  if (!def) {
    throw new AppError({
      statusCode: 404,
      code: "NOT_FOUND",
      message: `Operational report '${reportCode}' is not registered.`,
    });
  }
  return def;
}

function assertReportAuthorization(params: {
  principal: PlatformPrincipal;
  definition: ReportDefinition;
  forExport: boolean;
}) {
  const readDecision = evaluatePlatformPermission(
    params.principal,
    "platform.reports.read",
    `view report ${params.definition.reportCode}`,
  );
  if (!readDecision.allowed) {
    throw new AppError({
      statusCode: 403,
      code: "UNAUTHORIZED",
      message: readDecision.reason,
    });
  }

  const domainDecision = evaluatePlatformPermission(
    params.principal,
    params.definition.requiredPermission,
    `access ${params.definition.reportCode}`,
  );
  if (!domainDecision.allowed) {
    throw new AppError({
      statusCode: 403,
      code: "UNAUTHORIZED",
      message: domainDecision.reason,
    });
  }

  if (params.forExport) {
    const exportDecision = evaluatePlatformPermission(
      params.principal,
      params.definition.exportPermission,
      `export ${params.definition.reportCode}`,
    );
    if (!exportDecision.allowed) {
      throw new AppError({
        statusCode: 403,
        code: "UNAUTHORIZED",
        message: exportDecision.reason,
      });
    }
  }
}

export function listAuthorizedOperationalReports(
  principal: PlatformPrincipal,
): OperationalReportCatalogItem[] {
  const canReadCatalog = evaluatePlatformPermission(principal, "platform.reports.read").allowed;
  if (!canReadCatalog) return [];
  const canExportAny = evaluatePlatformPermission(principal, "platform.reports.export").allowed;

  return OPERATIONAL_REPORT_CATALOG.filter(
    (def) => evaluatePlatformPermission(principal, def.requiredPermission).allowed,
  ).map((def) => ({
    reportCode: def.reportCode,
    title: def.title,
    description: def.description,
    category: def.category,
    requiredPermission: def.requiredPermission,
    exportPermission: def.exportPermission,
    canExport: canExportAny && evaluatePlatformPermission(principal, def.exportPermission).allowed,
  }));
}

async function generateReportDataset(params: {
  platformPool: Pool;
  actorUserId: string;
  definition: ReportDefinition;
  filters: {
    tenantId?: string | undefined;
    status?: string | undefined;
    from?: string | undefined;
    to?: string | undefined;
  };
}): Promise<{
  columns: Array<{ key: string; label: string }>;
  rows: Array<Record<string, ReportCellValue>>;
}> {
  const { reportCode } = params.definition;

  switch (reportCode) {
    case "ORGANIZATION_DIRECTORY":
    case "ACTIVE_SUSPENDED_ORGANIZATIONS": {
      const result = await listOrganizations({
        platformPool: params.platformPool,
        actorUserId: params.actorUserId,
        query: {
          page: 1,
          pageSize: 100,
          sortBy: "created_at",
          sortDir: "desc",
          usageThreshold: "all",
          ...(params.filters.status
            ? {
                status: params.filters.status as
                  "ACTIVE" | "SUSPENDED" | "TRIAL" | "ARCHIVED" | "PROVISIONING",
              }
            : {}),
          ...(params.filters.from ? { createdFrom: params.filters.from } : {}),
          ...(params.filters.to ? { createdTo: params.filters.to } : {}),
        },
      });
      const items =
        reportCode === "ACTIVE_SUSPENDED_ORGANIZATIONS"
          ? result.items.filter((i) =>
              params.filters.status
                ? i.status === params.filters.status
                : i.status === "ACTIVE" || i.status === "SUSPENDED" || i.status === "ARCHIVED",
            )
          : result.items.filter((i) =>
              params.filters.tenantId ? i.tenantId === params.filters.tenantId : true,
            );

      return {
        columns: [
          { key: "tenantCode", label: "Tenant Code" },
          { key: "displayName", label: "Organization Name" },
          { key: "industry", label: "Industry" },
          { key: "status", label: "Organization Status" },
          { key: "subscriptionStatus", label: "Subscription Status" },
          { key: "planName", label: "Plan" },
          { key: "primaryDomain", label: "Primary Domain" },
          { key: "companyCount", label: "Companies" },
          { key: "plantCount", label: "Plants" },
          { key: "activeMembershipCount", label: "Active Memberships" },
          { key: "createdAt", label: "Created At" },
        ],
        rows: items.map((item) => ({
          tenantCode: item.tenantCode,
          displayName: item.displayName,
          industry: item.industry,
          status: item.status,
          subscriptionStatus: item.subscriptionStatus ?? "NONE",
          planName: item.planName ?? "UNASSIGNED",
          primaryDomain: item.primaryDomain ?? "NONE",
          companyCount: item.companyCount,
          plantCount: item.plantCount,
          activeMembershipCount: item.activeMemberships,
          createdAt: item.createdAt,
        })),
      };
    }

    case "SUBSCRIPTION_STATUS":
    case "TRIAL_EXPIRY": {
      const subs = await listSubscriptions({
        platformPool: params.platformPool,
        actorUserId: params.actorUserId,
        status:
          reportCode === "TRIAL_EXPIRY"
            ? (params.filters.status ?? "TRIALING")
            : params.filters.status,
        page: 1,
        pageSize: 100,
      });
      const rows = subs.items
        .filter((s) => (params.filters.tenantId ? s.tenantId === params.filters.tenantId : true))
        .map((s) => ({
          tenantCode: s.tenantCode,
          tenantName: s.tenantName,
          planCode: s.planCode,
          planName: s.planName,
          planVersion: `v${s.planVersion}`,
          subscriptionStatus: s.subscriptionStatus,
          billingCycle: s.billingCycle,
          trialEndsAt: s.trialEndsAt ?? "",
          currentPeriodStart: s.currentPeriodStart,
          currentPeriodEnd: s.currentPeriodEnd,
          gracePeriodEndsAt: s.gracePeriodEndsAt ?? "",
        }));

      return {
        columns: [
          { key: "tenantCode", label: "Tenant Code" },
          { key: "tenantName", label: "Organization Name" },
          { key: "planCode", label: "Plan Code" },
          { key: "planName", label: "Plan Name" },
          { key: "planVersion", label: "Version" },
          { key: "subscriptionStatus", label: "Status" },
          { key: "billingCycle", label: "Cycle" },
          { key: "trialEndsAt", label: "Trial Ends At" },
          { key: "currentPeriodStart", label: "Period Start" },
          { key: "currentPeriodEnd", label: "Period End" },
          { key: "gracePeriodEndsAt", label: "Grace Ends At" },
        ],
        rows,
      };
    }

    case "MODULE_ADOPTION": {
      const mods = await listModulesRegistry({
        platformPool: params.platformPool,
        actorUserId: params.actorUserId,
      });
      return {
        columns: [
          { key: "moduleCode", label: "Module Code" },
          { key: "name", label: "Module Name" },
          { key: "category", label: "Category" },
          { key: "isCore", label: "Core Module" },
          { key: "implementationState", label: "Implementation State" },
          { key: "licensedTenantCount", label: "Active Workspaces" },
          { key: "activeOverrideCount", label: "Tenant Overrides" },
          { key: "associatedPlanVersions", label: "Included Plans" },
        ],
        rows: mods.map((m) => ({
          moduleCode: m.moduleCode,
          name: m.name,
          category: m.category,
          isCore: m.isCore,
          implementationState: m.implementationState,
          licensedTenantCount: m.licensedTenantCount,
          activeOverrideCount: m.activeOverrideCount,
          associatedPlanVersions: m.associatedPlanVersions
            .map((p) => `${p.planCode}:v${p.version}`)
            .join("; "),
        })),
      };
    }

    case "RESOURCE_CONSUMPTION": {
      const items = await listPlatformUsage({
        platformPool: params.platformPool,
        actorUserId: params.actorUserId,
        tenantId: params.filters.tenantId,
        statusFilter: params.filters.status,
      });
      return {
        columns: [
          { key: "tenantCode", label: "Tenant Code" },
          { key: "tenantName", label: "Organization Name" },
          { key: "resourceType", label: "Resource" },
          { key: "unit", label: "Unit" },
          { key: "currentUsage", label: "Current Usage" },
          { key: "effectiveLimit", label: "Effective Limit" },
          { key: "isUnlimited", label: "Unlimited" },
          { key: "consumptionPercent", label: "Consumed %" },
          { key: "status", label: "Threshold Status" },
        ],
        rows: items.map((u) => ({
          tenantCode: u.tenantCode,
          tenantName: u.tenantName,
          resourceType: u.resourceType,
          unit: u.unit,
          currentUsage: u.currentUsage,
          effectiveLimit: u.limitValue,
          isUnlimited: u.isUnlimited,
          consumptionPercent: u.consumptionPercent,
          status: u.status,
        })),
      };
    }

    case "PENDING_ADMIN_INVITATIONS": {
      const admins = await listClientAdministrators({
        platformPool: params.platformPool,
        actorUserId: params.actorUserId,
        tenantId: params.filters.tenantId,
        invitationStatus: params.filters.status ?? "all",
        page: 1,
        pageSize: 100,
      });
      return {
        columns: [
          { key: "tenantCode", label: "Tenant Code" },
          { key: "tenantName", label: "Organization Name" },
          { key: "displayName", label: "Administrator Name" },
          { key: "normalizedEmail", label: "Email" },
          { key: "membershipType", label: "Role" },
          { key: "membershipStatus", label: "Membership Status" },
          { key: "invitationStatus", label: "Invitation Status" },
          { key: "mfaEnabled", label: "MFA Enabled" },
          { key: "invitedAt", label: "Invited At" },
          { key: "acceptedAt", label: "Accepted At" },
        ],
        rows: admins.items.map((a) => ({
          tenantCode: a.tenantCode,
          tenantName: a.tenantName,
          displayName: a.displayName,
          normalizedEmail: a.normalizedEmail,
          membershipType: a.membershipType,
          membershipStatus: a.membershipStatus,
          invitationStatus: a.invitationStatus,
          mfaEnabled: a.mfaEnabled,
          invitedAt: a.invitedAt ?? "",
          acceptedAt: a.acceptedAt ?? "",
        })),
      };
    }

    case "PLATFORM_ADMIN_ACTIVITY": {
      const logs = await listPlatformAuditLogs({
        platformPool: params.platformPool,
        actorUserId: params.actorUserId,
        tenantId: params.filters.tenantId,
        from: params.filters.from,
        to: params.filters.to,
        page: 1,
        pageSize: 100,
      });
      return {
        columns: [
          { key: "createdAt", label: "Timestamp" },
          { key: "eventType", label: "Action" },
          { key: "outcome", label: "Outcome" },
          { key: "actorEmail", label: "Actor Email" },
          { key: "actorRole", label: "Actor Role" },
          { key: "targetTenantName", label: "Target Organization" },
          { key: "entityType", label: "Entity Type" },
          { key: "reason", label: "Reason" },
          { key: "requestId", label: "Request ID" },
        ],
        rows: logs.items.map((l) => ({
          createdAt: l.createdAt,
          eventType: l.eventType,
          outcome: l.outcome,
          actorEmail: l.actorEmail ?? "",
          actorRole: l.actorRole ?? "",
          targetTenantName: l.targetTenantName ?? "",
          entityType: l.entityType,
          reason: l.reason ?? "",
          requestId: l.requestId,
        })),
      };
    }

    case "PLATFORM_SECURITY_SUMMARY": {
      const events = await listPlatformSecurityEvents({
        platformPool: params.platformPool,
        actorUserId: params.actorUserId,
        from: params.filters.from,
        to: params.filters.to,
        page: 1,
        pageSize: 100,
      });
      return {
        columns: [
          { key: "createdAt", label: "Timestamp" },
          { key: "eventType", label: "Security Event" },
          { key: "severity", label: "Severity" },
          { key: "actorEmail", label: "Actor Email" },
          { key: "outcome", label: "Outcome" },
          { key: "networkReference", label: "Network Reference" },
          { key: "requestId", label: "Request ID" },
        ],
        rows: events.items.map((e) => ({
          createdAt: e.createdAt,
          eventType: e.eventType,
          severity: e.severity,
          actorEmail: e.actorEmail ?? "",
          outcome: e.outcome,
          networkReference: e.networkReference,
          requestId: e.requestId,
        })),
      };
    }

    case "BACKGROUND_JOB_SUMMARY": {
      const jobs = await listBackgroundJobs({
        platformPool: params.platformPool,
        actorUserId: params.actorUserId,
        tenantId: params.filters.tenantId,
        status: params.filters.status,
        limit: 100,
      });
      return {
        columns: [
          { key: "jobId", label: "Job ID" },
          { key: "queueName", label: "Queue" },
          { key: "jobCategory", label: "Category" },
          { key: "tenantName", label: "Tenant" },
          { key: "status", label: "Status" },
          { key: "attemptCount", label: "Attempts" },
          { key: "retryLimit", label: "Retry Limit" },
          { key: "safeFailureCategory", label: "Failure Category" },
          { key: "createdAt", label: "Created At" },
        ],
        rows: jobs.map((j) => ({
          jobId: j.jobId,
          queueName: j.queueName,
          jobCategory: j.jobCategory,
          tenantName: j.tenantName ?? "",
          status: j.status,
          attemptCount: j.attemptCount,
          retryLimit: j.retryLimit,
          safeFailureCategory: j.safeFailureCategory ?? "",
          createdAt: j.createdAt,
        })),
      };
    }
  }
}

export async function previewOperationalReport(params: {
  platformPool: Pool;
  principal: PlatformPrincipal;
  reportCode: ReportCode;
  filters: {
    tenantId?: string | undefined;
    status?: string | undefined;
    from?: string | undefined;
    to?: string | undefined;
  };
}): Promise<OperationalReportPreview> {
  const definition = getReportDefinition(params.reportCode);
  assertReportAuthorization({ principal: params.principal, definition, forExport: false });

  const dataset = await generateReportDataset({
    platformPool: params.platformPool,
    actorUserId: params.principal.userId,
    definition,
    filters: params.filters,
  });

  return {
    reportCode: definition.reportCode,
    title: definition.title,
    generatedAt: new Date().toISOString(),
    columns: dataset.columns,
    rows: dataset.rows.map((row) => {
      const normalized: Record<string, string | number | boolean | null> = {};
      for (const [k, v] of Object.entries(row)) {
        normalized[k] = v === undefined ? null : v;
      }
      return normalized;
    }),
    totalRows: dataset.rows.length,
  };
}

export async function createOperationalReportExport(params: {
  platformPool: Pool;
  config: ServerConfig;
  principal: PlatformPrincipal;
  platformMembershipId: string;
  reportCode: ReportCode;
  input: ExportReportInput;
  requestId: string;
}): Promise<OperationalExportRecord> {
  const definition = getReportDefinition(params.reportCode);
  assertReportAuthorization({ principal: params.principal, definition, forExport: true });

  const dataset = await generateReportDataset({
    platformPool: params.platformPool,
    actorUserId: params.principal.userId,
    definition,
    filters: {
      tenantId: params.input.tenantId,
      status: params.input.status,
      from: params.input.from,
      to: params.input.to,
    },
  });

  const exportId = crypto.randomUUID();
  const body =
    params.input.format === "xlsx"
      ? buildSafeXlsxBuffer(definition.title.slice(0, 28), dataset.columns, dataset.rows)
      : buildSafeCsvBuffer(dataset.columns, dataset.rows);

  const contentType =
    params.input.format === "xlsx"
      ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      : "text/csv; charset=utf-8";

  const storageObjectKey = await savePlatformExportFile(params.config, {
    exportId,
    format: params.input.format,
    contentType,
    body,
  });

  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

  await withUserTransaction(params.platformPool, params.principal.userId, async ({ client }) => {
    const safeFilters = sanitizeAuditMetadata({
      tenantId: params.input.tenantId ?? null,
      status: params.input.status ?? null,
      from: params.input.from ?? null,
      to: params.input.to ?? null,
    });

    await client.query(
      `INSERT INTO platform.platform_exports (
        id, report_code, format, filters, row_count, storage_object_key,
        requested_by_membership_id, requested_by_user_id, request_id, expires_at
      ) VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7, $8, $9, $10)`,
      [
        exportId,
        definition.reportCode,
        params.input.format,
        JSON.stringify(safeFilters),
        dataset.rows.length,
        storageObjectKey,
        params.platformMembershipId,
        params.principal.userId,
        params.requestId,
        expiresAt.toISOString(),
      ],
    );

    await recordAuditEvent(client, {
      scope: "PLATFORM",
      actorUserId: params.principal.userId,
      actorType: "PLATFORM_ADMIN",
      eventType: "PLATFORM_REPORT_EXPORTED",
      entityType: "platform_export",
      entityId: exportId,
      requestId: params.requestId,
      outcome: "success",
      safeMetadata: {
        reportCode: definition.reportCode,
        format: params.input.format,
        rowCount: dataset.rows.length,
      },
    });
  });

  return {
    exportId,
    reportCode: definition.reportCode,
    format: params.input.format,
    rowCount: dataset.rows.length,
    downloadUrl: `/api/v1/platform/exports/${exportId}/download`,
    expiresAt: expiresAt.toISOString(),
    createdAt: new Date().toISOString(),
  };
}

export async function downloadOperationalExport(params: {
  platformPool: Pool;
  config: ServerConfig;
  principal: PlatformPrincipal;
  exportId: string;
}): Promise<{
  fileName: string;
  contentType: string;
  body: Buffer;
}> {
  const record = await withUserTransaction(
    params.platformPool,
    params.principal.userId,
    async ({ client }) => {
      const res = await client.query<{
        id: string;
        report_code: ReportCode;
        format: "csv" | "xlsx";
        storage_object_key: string;
        expires_at: Date;
      }>(
        `SELECT id, report_code, format, storage_object_key, expires_at
         FROM platform.platform_exports
         WHERE id = $1`,
        [params.exportId],
      );
      return res.rows[0] ?? null;
    },
  );

  if (!record) {
    throw new AppError({
      statusCode: 404,
      code: "NOT_FOUND",
      message: "Requested platform export record does not exist.",
    });
  }

  const definition = getReportDefinition(record.report_code);
  assertReportAuthorization({ principal: params.principal, definition, forExport: true });

  if (new Date(record.expires_at).getTime() <= Date.now()) {
    throw new AppError({
      statusCode: 410,
      code: "CHALLENGE_EXPIRED",
      message: "This export file has expired. Generate a fresh export from Operational Reports.",
    });
  }

  const body = await readPlatformExportFile(params.config, record.storage_object_key);
  const contentType =
    record.format === "xlsx"
      ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      : "text/csv; charset=utf-8";

  return {
    fileName: `plantivo-${record.report_code.toLowerCase()}-${record.id.slice(0, 8)}.${record.format}`,
    contentType,
    body,
  };
}
