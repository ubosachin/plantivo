"use client";

import type {
  ClientAdministratorItem,
  DateRangePreset,
  OrganizationListItem,
  PlatformAuditLogItem,
  PlatformBackgroundJobItem,
  SubscriptionOverviewItem,
  UsageOverviewItem,
} from "@plantivo/contracts";
import {
  ActivityFeed,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  ChartCard,
  DataTable,
  DateRangePicker,
  EmptyState,
  ErrorState,
  PageHeader,
  ProgressBar,
  StatCard,
  StatusBadge,
  TrendIndicator,
  formatBytes,
  formatDisplayDate,
  formatDisplayDateTime,
} from "@plantivo/ui";
import type { ColumnDef } from "@tanstack/react-table";
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Clock,
  CreditCard,
  Download,
  Factory,
  HardDrive,
  Layers,
  MailQuestion,
  PauseCircle,
  Plus,
  RefreshCw,
  Users,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import * as React from "react";

import { usePlatformAuth } from "../../hooks/use-platform-auth";
import {
  formatApiErrorMessage,
  hasPermission,
  useDashboardSummary,
  useDashboardTrends,
  useModuleAdoption,
  usePlanDistribution,
} from "../../hooks/use-platform-console";

import { CreationTrendChart, DistributionBarChart } from "./console-charts";

export function DashboardView() {
  const router = useRouter();
  const { data: me } = usePlatformAuth();
  const [range, setRange] = React.useState<{
    preset: DateRangePreset;
    from?: string | undefined;
    to?: string | undefined;
  }>({ preset: "30d" });

  const summaryQuery = useDashboardSummary(range);
  const trendsQuery = useDashboardTrends(range);
  const planDistQuery = usePlanDistribution();
  const modAdoptionQuery = useModuleAdoption();

  const canCreateOrg = hasPermission(me, "platform.tenants.create");
  const canExport = hasPermission(me, "platform.reports.export");

  const recentOrgCols = React.useMemo<ColumnDef<OrganizationListItem>[]>(
    () => [
      {
        accessorKey: "displayName",
        header: "Organization",
        cell: ({ row }) => (
          <Link
            href={`/organizations/${row.original.tenantId}`}
            className="font-medium text-[var(--plantivo-text-primary)] hover:underline"
          >
            {row.original.displayName}
          </Link>
        ),
      },
      {
        accessorKey: "tenantCode",
        header: "Code",
        cell: ({ row }) => <span className="font-mono text-xs">{row.original.tenantCode}</span>,
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => <StatusBadge status={row.original.status} />,
      },
      {
        accessorKey: "planName",
        header: "Plan",
        cell: ({ row }) => row.original.planName ?? "—",
      },
      {
        accessorKey: "createdAt",
        header: "Created",
        cell: ({ row }) => formatDisplayDate(row.original.createdAt),
      },
    ],
    [],
  );

  const subCols = React.useMemo<ColumnDef<SubscriptionOverviewItem>[]>(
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
      { accessorKey: "planName", header: "Plan" },
      {
        accessorKey: "subscriptionStatus",
        header: "Status",
        cell: ({ row }) => <StatusBadge status={row.original.subscriptionStatus} />,
      },
      {
        accessorKey: "currentPeriodEnd",
        header: "Ends",
        cell: ({ row }) => formatDisplayDate(row.original.currentPeriodEnd),
      },
    ],
    [],
  );

  const usageCols = React.useMemo<ColumnDef<UsageOverviewItem>[]>(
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
        accessorKey: "consumptionPercent",
        header: "Utilization",
        cell: ({ row }) => <ProgressBar valuePercent={row.original.consumptionPercent} />,
      },
      {
        accessorKey: "status",
        header: "Health",
        cell: ({ row }) => <StatusBadge status={row.original.status} />,
      },
    ],
    [],
  );

  const invCols = React.useMemo<ColumnDef<ClientAdministratorItem>[]>(
    () => [
      { accessorKey: "displayName", header: "Administrator" },
      { accessorKey: "tenantName", header: "Organization" },
      {
        accessorKey: "invitationStatus",
        header: "Invitation",
        cell: ({ row }) => <StatusBadge status={row.original.invitationStatus} />,
      },
      {
        accessorKey: "invitationExpiresAt",
        header: "Expires",
        cell: ({ row }) => formatDisplayDate(row.original.invitationExpiresAt),
      },
    ],
    [],
  );

  const jobCols = React.useMemo<ColumnDef<PlatformBackgroundJobItem>[]>(
    () => [
      { accessorKey: "queueName", header: "Queue" },
      {
        accessorKey: "tenantName",
        header: "Organization",
        cell: ({ row }) => row.original.tenantName ?? "Platform",
      },
      {
        accessorKey: "status",
        header: "State",
        cell: ({ row }) => <StatusBadge status={row.original.status} />,
      },
      {
        accessorKey: "safeFailureCategory",
        header: "Note",
        cell: ({ row }) => row.original.safeFailureCategory ?? "—",
      },
    ],
    [],
  );

  const summary = summaryQuery.data;
  const trends = trendsQuery.data;
  const planDist = planDistQuery.data ?? [];
  const modAdoption = (modAdoptionQuery.data ?? []).slice(0, 8);

  const kpis = summary?.kpis;
  const todayLabel = new Date().toLocaleDateString("en-US", {
    weekday: "long",
    year: "numeric",
    month: "short",
    day: "2-digit",
  });

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={todayLabel}
        title={`Welcome back, ${me?.displayName ?? "Operator"}`}
        description="Operational SaaS control plane metrics synchronized live from PostgreSQL across customer workspaces, licensing, usage limits, and background workers."
        testId="console-dashboard-heading"
        badge={
          summary ? (
            <span className="text-[11px] text-[var(--plantivo-text-secondary)]">
              Updated {formatDisplayDateTime(summary.lastUpdatedAt)}
            </span>
          ) : undefined
        }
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
              disabled={summaryQuery.isFetching}
            >
              <RefreshCw className={`size-3.5 ${summaryQuery.isFetching ? "animate-spin" : ""}`} />
              Refresh
            </Button>
            {canExport ? (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => router.push("/reports")}
              >
                <Download className="size-3.5" />
                Export Reports
              </Button>
            ) : null}
            {canCreateOrg ? (
              <Button
                type="button"
                size="sm"
                onClick={() => router.push("/organizations/new")}
                data-testid="dashboard-create-org-btn"
              >
                <Plus className="size-3.5" />
                Create Organization
              </Button>
            ) : null}
          </>
        }
      />

      {summaryQuery.error ? (
        <ErrorState
          title="Unable to Load Console Telemetry"
          message={formatApiErrorMessage(summaryQuery.error, "Dashboard metrics query failed.")}
          onRetry={() => void summaryQuery.refetch()}
        />
      ) : null}

      {/* 12 Operational KPI Cards */}
      <section
        aria-label="Platform Key Performance Indicators"
        className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4"
      >
        <StatCard
          label="Total Organizations"
          value={kpis?.totalOrganizations ?? 0}
          description="Provisioned customer workspaces"
          icon={<Building2 className="size-4" />}
          href="/organizations"
          loading={summaryQuery.isLoading}
          trend={<TrendIndicator available={trends?.comparisonAvailable} />}
        />
        <StatCard
          label="Active Organizations"
          value={kpis?.activeOrganizations ?? 0}
          description="Operational customer tenants"
          icon={<CheckCircle2 className="size-4" />}
          tone="success"
          href="/organizations?status=ACTIVE"
          loading={summaryQuery.isLoading}
        />
        <StatCard
          label="Trial Organizations"
          value={kpis?.trialOrganizations ?? 0}
          description="Active evaluation workspaces"
          icon={<Clock className="size-4" />}
          tone="accent"
          href="/organizations?status=TRIAL"
          loading={summaryQuery.isLoading}
        />
        <StatCard
          label="Suspended Organizations"
          value={kpis?.suspendedOrganizations ?? 0}
          description="Restricted customer access"
          icon={<PauseCircle className="size-4" />}
          tone={kpis && kpis.suspendedOrganizations > 0 ? "danger" : "neutral"}
          href="/organizations?status=SUSPENDED"
          loading={summaryQuery.isLoading}
        />
        <StatCard
          label="Active Subscriptions"
          value={kpis?.activeSubscriptions ?? 0}
          description="Active or trialing agreements"
          icon={<CreditCard className="size-4" />}
          href="/subscriptions?status=ACTIVE"
          loading={summaryQuery.isLoading}
        />
        <StatCard
          label="Expired Subscriptions"
          value={kpis?.expiredSubscriptions ?? 0}
          description="Requiring renewal attention"
          icon={<AlertTriangle className="size-4" />}
          tone={kpis && kpis.expiredSubscriptions > 0 ? "danger" : "neutral"}
          href="/subscriptions?status=EXPIRED"
          loading={summaryQuery.isLoading}
        />
        <StatCard
          label="Total Companies"
          value={kpis?.totalCompanies ?? 0}
          description="Aggregate tenant legal entities"
          icon={<Layers className="size-4" />}
          loading={summaryQuery.isLoading}
        />
        <StatCard
          label="Manufacturing Plants"
          value={kpis?.manufacturingPlants ?? 0}
          description="Registered production facilities"
          icon={<Factory className="size-4" />}
          loading={summaryQuery.isLoading}
        />
        <StatCard
          label="Active User Memberships"
          value={kpis?.activeUserMemberships ?? 0}
          description="Distinct active tenant memberships"
          icon={<Users className="size-4" />}
          loading={summaryQuery.isLoading}
        />
        <StatCard
          label="Recorded Storage Usage"
          value={formatBytes(kpis?.storageUsageBytes)}
          description="Measured tenant asset storage"
          icon={<HardDrive className="size-4" />}
          href="/usage?resourceType=STORAGE_BYTES"
          loading={summaryQuery.isLoading}
        />
        <StatCard
          label="Subscriptions Expiring Soon"
          value={kpis?.subscriptionsExpiringSoon ?? 0}
          description="Renewal or expiry within 30 days"
          icon={<Clock className="size-4" />}
          tone={kpis && kpis.subscriptionsExpiringSoon > 0 ? "warning" : "neutral"}
          href="/subscriptions"
          loading={summaryQuery.isLoading}
        />
        <StatCard
          label="Pending Admin Invitations"
          value={kpis?.pendingAdminInvitations ?? 0}
          description="Unactivated client administrator invites"
          icon={<MailQuestion className="size-4" />}
          tone={kpis && kpis.pendingAdminInvitations > 0 ? "warning" : "neutral"}
          href="/client-administrators?invitationStatus=pending"
          loading={summaryQuery.isLoading}
        />
      </section>

      {/* Analytical Charts */}
      <section className="grid gap-4 lg:grid-cols-2">
        <ChartCard
          title="Organization Creation & Active Trend"
          description={summary?.range.comparisonNote}
          badgeText={trends?.comparisonAvailable ? "Snapshots Available" : "Baseline Series"}
          isEmpty={!trends || trends.points.length === 0}
        >
          <CreationTrendChart data={trends?.points ?? []} />
        </ChartCard>

        <ChartCard
          title="Plan & Subscription Distribution"
          description="Active and trialing organizations by contractual plan"
          isEmpty={planDist.length === 0}
        >
          <DistributionBarChart
            data={planDist.map((p) => ({
              planName: p.planName,
              organizationCount: p.organizationCount,
            }))}
            nameKey="planName"
            valueKey="organizationCount"
            valueLabel="Organizations"
            barColor="#123B36"
          />
        </ChartCard>

        <ChartCard
          title="Module Licensing Adoption"
          description="Licensed workspaces across core and registered ERP modules"
          isEmpty={modAdoption.length === 0}
        >
          <DistributionBarChart
            data={modAdoption.map((m) => ({
              moduleCode: m.moduleCode,
              licensedTenantCount: m.licensedTenantCount,
            }))}
            nameKey="moduleCode"
            valueKey="licensedTenantCount"
            valueLabel="Licensed Workspaces"
            barColor="#14B88A"
          />
        </ChartCard>

        <ChartCard
          title="Industry & Expiration Distribution"
          description="Recorded customer industry vertical mix"
          isEmpty={!trends || trends.industryDistribution.length === 0}
        >
          <DistributionBarChart
            data={trends?.industryDistribution ?? []}
            nameKey="industry"
            valueKey="count"
            valueLabel="Organizations"
            barColor="#185348"
          />
        </ChartCard>
      </section>

      {/* Operational Action Queues & Tables */}
      <section className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <CardTitle>Recently Created Organizations</CardTitle>
            <Link
              href="/organizations"
              className="text-xs font-medium text-[var(--plantivo-accent)] hover:underline"
            >
              View All
            </Link>
          </CardHeader>
          <CardContent className="p-0">
            <DataTable
              data={summary?.recentOrganizations ?? []}
              columns={recentOrgCols}
              emptyContent={
                <div className="p-4">
                  <EmptyState
                    title="No organizations created"
                    description="Use the Create Organization wizard to provision a workspace."
                  />
                </div>
              }
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <CardTitle>Expiring Subscriptions & Trials</CardTitle>
            <Link
              href="/subscriptions"
              className="text-xs font-medium text-[var(--plantivo-accent)] hover:underline"
            >
              Manage Subscriptions
            </Link>
          </CardHeader>
          <CardContent className="p-0">
            <DataTable
              data={[
                ...(summary?.trialsEndingSoon ?? []),
                ...(summary?.expiringSubscriptions ?? []),
              ].slice(0, 6)}
              columns={subCols}
              emptyContent={
                <div className="p-4">
                  <EmptyState
                    title="No urgent expirations"
                    description="No trials or subscriptions expire inside the upcoming threshold."
                  />
                </div>
              }
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <CardTitle>Usage Quota Alerts</CardTitle>
            <Link
              href="/usage"
              className="text-xs font-medium text-[var(--plantivo-accent)] hover:underline"
            >
              Quota Console
            </Link>
          </CardHeader>
          <CardContent className="p-0">
            <DataTable
              data={summary?.approachingUsageLimits ?? []}
              columns={usageCols}
              emptyContent={
                <div className="p-4">
                  <EmptyState
                    title="All quotas nominal"
                    description="No tenant resources are currently approaching configured thresholds."
                  />
                </div>
              }
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <CardTitle>Pending Administrator Invitations</CardTitle>
            <Link
              href="/client-administrators"
              className="text-xs font-medium text-[var(--plantivo-accent)] hover:underline"
            >
              Directory
            </Link>
          </CardHeader>
          <CardContent className="p-0">
            <DataTable
              data={summary?.pendingInvitations ?? []}
              columns={invCols}
              emptyContent={
                <div className="p-4">
                  <EmptyState
                    title="No pending invitations"
                    description="All invited client administrators have completed activation."
                  />
                </div>
              }
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <CardTitle>Background Jobs Needing Attention</CardTitle>
            <Link
              href="/system/jobs"
              className="text-xs font-medium text-[var(--plantivo-accent)] hover:underline"
            >
              Job Monitor
            </Link>
          </CardHeader>
          <CardContent className="p-0">
            <DataTable
              data={summary?.jobsNeedingAttention ?? []}
              columns={jobCols}
              emptyContent={
                <div className="p-4">
                  <EmptyState
                    title="Worker queues healthy"
                    description="No failed or retry-queued pg-boss jobs require operator attention."
                  />
                </div>
              }
            />
          </CardContent>
        </Card>

        <ActivityFeed
          title="Recent Platform Activity"
          items={(summary?.recentActivity ?? []).map((item: PlatformAuditLogItem) => ({
            id: item.id,
            title: item.eventType.replace(/_/g, " "),
            subtitle: item.targetTenantName
              ? `${item.targetTenantName} (${item.entityType})`
              : item.entityType,
            status: item.outcome,
            actor: item.actorEmail ?? item.actorType,
            reason: item.reason,
            timestamp: item.createdAt,
          }))}
        />
      </section>
    </div>
  );
}
