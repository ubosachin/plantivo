"use client";

import type { UsageOverviewItem, UsageResourceType } from "@plantivo/contracts";
import {
  Button,
  Card,
  CardContent,
  DataTable,
  EmptyState,
  ErrorState,
  FilterBar,
  LoadingSkeleton,
  PageHeader,
  ProgressBar,
  StatCard,
  StatusBadge,
  formatBytes,
} from "@plantivo/ui";
import { USAGE_RESOURCES } from "@plantivo/validation";
import type { ColumnDef } from "@tanstack/react-table";
import { AlertOctagon, AlertTriangle, Gauge, Infinity as InfinityIcon } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import * as React from "react";

import { usePlatformAuth } from "../../hooks/use-platform-auth";
import {
  formatApiErrorMessage,
  hasPermission,
  useOrganizations,
  useUsageOverview,
} from "../../hooks/use-platform-console";
import { PermissionGuard } from "../layout/permission-guard";

import { EditUsageLimitDrawer } from "./organization-detail-drawers";

export function UsageLimitsView() {
  const searchParams = useSearchParams();
  const { data: me } = usePlatformAuth();
  const canManage = hasPermission(me, "platform.usage.manage");

  const [tenantId, setTenantId] = React.useState("");
  const [resourceType, setResourceType] = React.useState<UsageResourceType | "">(
    (searchParams.get("resourceType") ?? "") as UsageResourceType | "",
  );
  const [statusFilter, setStatusFilter] = React.useState("all");
  const [unlimitedFilter, setUnlimitedFilter] = React.useState<"all" | "unlimited" | "limited">(
    "all",
  );
  const [editTarget, setEditTarget] = React.useState<UsageOverviewItem | null>(null);

  const usageQuery = useUsageOverview({
    ...(tenantId ? { tenantId } : {}),
    ...(resourceType ? { resourceType } : {}),
    status: statusFilter,
    unlimitedFilter,
  });
  const orgsQuery = useOrganizations({ page: 1, pageSize: 100 });

  const columns = React.useMemo<ColumnDef<UsageOverviewItem>[]>(
    () => [
      {
        accessorKey: "tenantName",
        header: "Organization",
        cell: ({ row }) => (
          <Link
            href={`/organizations/${row.original.tenantId}`}
            className="font-medium hover:underline"
          >
            {row.original.tenantName}
          </Link>
        ),
      },
      { accessorKey: "resourceType", header: "Resource" },
      {
        accessorKey: "currentUsage",
        header: "Current",
        cell: ({ row }) =>
          row.original.resourceType === "STORAGE_BYTES"
            ? formatBytes(row.original.currentUsage)
            : (row.original.currentUsage ?? "Unavailable"),
      },
      {
        accessorKey: "limitValue",
        header: "Limit",
        cell: ({ row }) =>
          row.original.isUnlimited
            ? "Unlimited"
            : row.original.resourceType === "STORAGE_BYTES"
              ? formatBytes(row.original.limitValue)
              : (row.original.limitValue ?? "Unavailable"),
      },
      {
        accessorKey: "consumptionPercent",
        header: "Utilization",
        cell: ({ row }) => <ProgressBar valuePercent={row.original.consumptionPercent} />,
      },
      {
        accessorKey: "status",
        header: "Threshold",
        cell: ({ row }) => <StatusBadge status={row.original.status} />,
      },
      {
        id: "actions",
        header: "Actions",
        cell: ({ row }) =>
          canManage ? (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => setEditTarget(row.original)}
            >
              Edit Limit
            </Button>
          ) : null,
      },
    ],
    [canManage],
  );

  const summary = usageQuery.data?.summary;

  return (
    <PermissionGuard permission="platform.usage.read">
      <div className="space-y-5">
        <PageHeader
          eyebrow="Commercial · Quota Enforcement"
          title="Resource Usage & Quota Limits"
          description="Monitor real organization resource usage and safely override tenant quotas without deleting historical data."
          testId="usage-heading"
        />

        <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard
            label="Tracked Quotas"
            value={summary?.totalTrackedMetrics ?? 0}
            icon={<Gauge className="size-4" />}
          />
          <StatCard
            label="Approaching Limit"
            value={summary?.approachingLimitCount ?? 0}
            tone="warning"
            icon={<AlertTriangle className="size-4" />}
          />
          <StatCard
            label="Reached / Over Limit"
            value={(summary?.limitReachedCount ?? 0) + (summary?.overLimitCount ?? 0)}
            tone={
              summary && summary.limitReachedCount + summary.overLimitCount > 0
                ? "danger"
                : "neutral"
            }
            icon={<AlertOctagon className="size-4" />}
          />
          <StatCard
            label="Unlimited Allocations"
            value={summary?.unlimitedCount ?? 0}
            tone="accent"
            icon={<InfinityIcon className="size-4" />}
          />
        </div>

        <FilterBar
          hasActiveFilters={Boolean(
            tenantId || resourceType || statusFilter !== "all" || unlimitedFilter !== "all",
          )}
          onReset={() => {
            setTenantId("");
            setResourceType("");
            setStatusFilter("all");
            setUnlimitedFilter("all");
          }}
          onRefresh={() => void usageQuery.refetch()}
          isRefreshing={usageQuery.isFetching}
        >
          <select
            aria-label="Filter by organization"
            value={tenantId}
            onChange={(e) => setTenantId(e.target.value)}
            className="h-9 rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] px-2.5 text-xs"
          >
            <option value="">All Organizations</option>
            {(orgsQuery.data?.items ?? []).map((o) => (
              <option key={o.tenantId} value={o.tenantId}>
                {o.displayName} ({o.tenantCode})
              </option>
            ))}
          </select>
          <select
            aria-label="Filter by resource"
            value={resourceType}
            onChange={(e) => setResourceType(e.target.value as UsageResourceType | "")}
            className="h-9 rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] px-2.5 text-xs"
          >
            <option value="">All Resources</option>
            {USAGE_RESOURCES.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter by usage status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-9 rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] px-2.5 text-xs"
          >
            <option value="all">All Statuses</option>
            <option value="NORMAL">Normal</option>
            <option value="APPROACHING_LIMIT">Approaching Limit</option>
            <option value="LIMIT_REACHED">Limit Reached</option>
            <option value="OVER_LIMIT">Over Limit</option>
            <option value="UNLIMITED">Unlimited</option>
          </select>
          <select
            aria-label="Filter by unlimited flag"
            value={unlimitedFilter}
            onChange={(e) => setUnlimitedFilter(e.target.value as "all" | "unlimited" | "limited")}
            className="h-9 rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] px-2.5 text-xs"
          >
            <option value="all">Limited + Unlimited</option>
            <option value="limited">Finite Limits Only</option>
            <option value="unlimited">Unlimited Only</option>
          </select>
        </FilterBar>

        {usageQuery.error ? (
          <ErrorState
            title="Unable to Load Usage Overview"
            message={formatApiErrorMessage(usageQuery.error, "Usage telemetry failed.")}
          />
        ) : usageQuery.isLoading ? (
          <LoadingSkeleton rows={6} />
        ) : (
          <Card>
            <CardContent className="p-0">
              <DataTable
                data={usageQuery.data?.items ?? []}
                columns={columns}
                stickyHeader
                emptyContent={
                  <div className="p-6">
                    <EmptyState
                      title="No usage metrics matched"
                      description="Adjust organization or resource filters to inspect consumption."
                    />
                  </div>
                }
              />
            </CardContent>
          </Card>
        )}

        <EditUsageLimitDrawer
          open={editTarget !== null}
          onOpenChange={(o) => !o && setEditTarget(null)}
          usageItem={editTarget}
        />
      </div>
    </PermissionGuard>
  );
}
