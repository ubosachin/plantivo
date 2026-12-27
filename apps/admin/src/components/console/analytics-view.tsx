"use client";

import type {
  DateRangePreset,
  ModuleAdoptionItem,
  PlanDistributionItem,
} from "@plantivo/contracts";
import {
  Button,
  ChartCard,
  DataTable,
  DateRangePicker,
  EmptyState,
  PageHeader,
  StatusBadge,
  formatBytes,
} from "@plantivo/ui";
import type { ColumnDef } from "@tanstack/react-table";
import { RefreshCw } from "lucide-react";
import * as React from "react";

import {
  useDashboardSummary,
  useDashboardTrends,
  useModuleAdoption,
  usePlanDistribution,
} from "../../hooks/use-platform-console";

import { CreationTrendChart, DistributionBarChart } from "./console-charts";

export function AnalyticsView() {
  const [range, setRange] = React.useState<{
    preset: DateRangePreset;
    from?: string | undefined;
    to?: string | undefined;
  }>({ preset: "90d" });

  const summaryQuery = useDashboardSummary(range);
  const trendsQuery = useDashboardTrends(range);
  const planQuery = usePlanDistribution();
  const moduleQuery = useModuleAdoption();

  const planCols = React.useMemo<ColumnDef<PlanDistributionItem>[]>(
    () => [
      { accessorKey: "planName", header: "Plan" },
      { accessorKey: "planCode", header: "Code" },
      { accessorKey: "organizationCount", header: "Assigned Tenants" },
      { accessorKey: "activeCount", header: "Active" },
      { accessorKey: "trialCount", header: "Trialing" },
    ],
    [],
  );

  const modCols = React.useMemo<ColumnDef<ModuleAdoptionItem>[]>(
    () => [
      { accessorKey: "moduleCode", header: "Code" },
      { accessorKey: "moduleName", header: "Module" },
      { accessorKey: "category", header: "Category" },
      {
        accessorKey: "isImplemented",
        header: "Implementation",
        cell: ({ row }) => (
          <StatusBadge status={row.original.isImplemented ? "AVAILABLE" : "REGISTERED"} />
        ),
      },
      { accessorKey: "licensedTenantCount", header: "Licensed Workspaces" },
      { accessorKey: "overrideEnableCount", header: "Overrides (+)" },
      { accessorKey: "overrideDisableCount", header: "Overrides (-)" },
    ],
    [],
  );

  const trends = trendsQuery.data;
  const summary = summaryQuery.data;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Overview · Telemetry"
        title="Platform Operational Analytics"
        description="Subscription composition, expiration horizon, recorded storage snapshots, and module adoption across tenants. No commercial MRR/ARR pricing figures are synthesized."
        testId="analytics-heading"
        actions={
          <>
            <DateRangePicker
              preset={range.preset}
              from={range.from}
              to={range.to}
              onChange={setRange}
            />
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => {
                void summaryQuery.refetch();
                void trendsQuery.refetch();
              }}
            >
              <RefreshCw className="size-3.5" />
              Refresh
            </Button>
          </>
        }
      />

      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard
          title="Tenant Growth & Active Baseline"
          description={
            trends?.comparisonAvailable
              ? `Cumulative active trend · ${formatBytes(summary?.kpis.storageUsageBytes)} total recorded storage`
              : "Historical period comparison is unavailable until multiple snapshots accumulate."
          }
          isEmpty={!trends || trends.points.length === 0}
        >
          <CreationTrendChart data={trends?.points ?? []} />
        </ChartCard>

        <ChartCard
          title="Upcoming Subscription Expiration Horizon"
          description="Count of tenant subscriptions grouped by expiry window"
          isEmpty={!trends || trends.upcomingExpirations.length === 0}
        >
          <DistributionBarChart
            data={trends?.upcomingExpirations ?? []}
            nameKey="bucket"
            valueKey="count"
            valueLabel="Subscriptions"
            barColor="#B45309"
          />
        </ChartCard>
      </div>

      <ChartCard
        title="Plan Distribution Summary"
        description="Subscription counts mapped from versioned contracts"
        isEmpty={(planQuery.data ?? []).length === 0}
      >
        <DataTable
          data={planQuery.data ?? []}
          columns={planCols}
          emptyContent={
            <EmptyState title="No plans available" description="No subscription plans found." />
          }
        />
      </ChartCard>

      <ChartCard
        title="Module Registry Adoption & Overrides"
        description="Distinguishes active Phase 1–3 foundation modules (CORE) from registered roadmap metadata modules."
        isEmpty={(moduleQuery.data ?? []).length === 0}
      >
        <DataTable
          data={moduleQuery.data ?? []}
          columns={modCols}
          stickyHeader
          emptyContent={
            <EmptyState title="No modules registered" description="Module catalog is empty." />
          }
        />
      </ChartCard>
    </div>
  );
}
