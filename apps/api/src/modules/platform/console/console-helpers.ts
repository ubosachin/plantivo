import type {
  DateRangePreset,
  ModuleCode,
  PlatformRole,
  UsageStatus,
} from "@plantivo/contracts";
import type { PoolClient } from "pg";

export function resolveDateRangeWindow(params: {
  preset: DateRangePreset;
  from?: string | undefined;
  to?: string | undefined;
  now?: Date;
}): { preset: DateRangePreset; from: Date; to: Date; comparisonNote: string } {
  const now = params.now ?? new Date();
  const to = params.preset === "custom" && params.to ? new Date(params.to) : now;

  let from: Date;
  switch (params.preset) {
    case "today": {
      from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
      break;
    }
    case "7d": {
      from = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
      break;
    }
    case "90d": {
      from = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);
      break;
    }
    case "fy": {
      // Indian standard Apr 1 - Mar 31 financial year window for INR default platform config
      const year = now.getUTCMonth() >= 3 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
      from = new Date(Date.UTC(year, 3, 1));
      break;
    }
    case "custom": {
      from = params.from
        ? new Date(params.from)
        : new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
      break;
    }
    case "30d":
    default: {
      from = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
      break;
    }
  }

  return {
    preset: params.preset,
    from,
    to,
    comparisonNote:
      "Period-over-period comparison is shown only where recorded historical snapshots exist.",
  };
}

export function isModuleImplementedInCurrentPhase(moduleCode: ModuleCode): boolean {
  return moduleCode === "CORE";
}

export function getModuleImplementationState(params: {
  moduleCode: ModuleCode;
  isActive: boolean;
}): "AVAILABLE" | "UNDER_DEVELOPMENT" | "REGISTERED" | "DISABLED" {
  if (!params.isActive) return "DISABLED";
  if (params.moduleCode === "CORE") return "AVAILABLE";
  return "REGISTERED";
}

export function evaluateUsageHealthStatus(params: {
  currentUsage: number | null;
  limitValue: number | null;
  isUnlimited: boolean;
  warningThresholdPercent: number;
}): {
  status: UsageStatus;
  consumptionPercent: number | null;
  remainingAllowance: number | null;
} {
  if (params.isUnlimited) {
    return { status: "UNLIMITED", consumptionPercent: null, remainingAllowance: null };
  }
  if (params.currentUsage === null || params.limitValue === null) {
    return { status: "UNAVAILABLE", consumptionPercent: null, remainingAllowance: null };
  }
  if (params.limitValue === 0) {
    return {
      status: params.currentUsage > 0 ? "OVER_LIMIT" : "LIMIT_REACHED",
      consumptionPercent: params.currentUsage > 0 ? 100 : 0,
      remainingAllowance: Math.max(0, -params.currentUsage),
    };
  }

  const pct = Math.min(999, Math.round((params.currentUsage / params.limitValue) * 100));
  const remaining = Math.max(0, params.limitValue - params.currentUsage);

  if (params.currentUsage > params.limitValue) {
    return { status: "OVER_LIMIT", consumptionPercent: pct, remainingAllowance: 0 };
  }
  if (params.currentUsage === params.limitValue) {
    return { status: "LIMIT_REACHED", consumptionPercent: 100, remainingAllowance: 0 };
  }
  if (pct >= params.warningThresholdPercent) {
    return { status: "APPROACHING_LIMIT", consumptionPercent: pct, remainingAllowance: remaining };
  }
  return { status: "NORMAL", consumptionPercent: pct, remainingAllowance: remaining };
}

export async function getConfiguredWarningThreshold(client: PoolClient): Promise<number> {
  const res = await client.query<{ setting_value: { usageWarningThresholdPercent?: number } }>(
    `SELECT setting_value FROM platform.platform_settings WHERE setting_key = 'organization_defaults' LIMIT 1`,
  );
  const val = res.rows[0]?.setting_value?.usageWarningThresholdPercent;
  return typeof val === "number" && val >= 50 && val <= 99 ? val : 80;
}

export async function insertDeduplicatedPlatformNotification(
  client: PoolClient,
  input: {
    category: string;
    severity: "info" | "warning" | "high" | "critical";
    title: string;
    message: string;
    relatedTenantId?: string | null;
    relatedResource?: string | null;
    targetRoles?: PlatformRole[];
    deduplicationKey?: string | null;
  },
): Promise<string | null> {
  const targetRoles = input.targetRoles ?? ["PLATFORM_OWNER", "PLATFORM_ADMIN"];
  const res = await client.query<{ id: string }>(
    `INSERT INTO platform.platform_notifications (
      category, severity, title, message, related_tenant_id, related_resource, target_roles, deduplication_key
    ) VALUES ($1, $2, $3, $4, $5, $6, $7::text[], $8)
    ON CONFLICT DO NOTHING
    RETURNING id`,
    [
      input.category,
      input.severity,
      input.title,
      input.message,
      input.relatedTenantId ?? null,
      input.relatedResource ?? null,
      targetRoles,
      input.deduplicationKey ?? null,
    ],
  );
  return res.rows[0]?.id ?? null;
}

export function sanitizeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  const raw = String(value);
  // Prevent CSV/Excel formula injection on leading =, +, -, @, tab, or CR
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  const escaped = safe.replace(/"/g, '""');
  return `"${escaped}"`;
}
