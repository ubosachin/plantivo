"use client";

import type { SubscriptionOverviewItem } from "@plantivo/contracts";
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  DataTable,
  EmptyState,
  ErrorState,
  FilterBar,
  LoadingSkeleton,
  PageHeader,
  Pagination,
  SearchInput,
  StatusBadge,
  formatBytes,
  formatDisplayDate,
} from "@plantivo/ui";
import type { ColumnDef } from "@tanstack/react-table";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import * as React from "react";

import { usePlatformAuth } from "../../hooks/use-platform-auth";
import {
  formatApiErrorMessage,
  hasPermission,
  usePlansCatalog,
  useSubscriptionsList,
} from "../../hooks/use-platform-console";
import { PermissionGuard } from "../layout/permission-guard";

import { AssignSubscriptionDrawer } from "./organization-detail-drawers";

export function SubscriptionsView() {
  const searchParams = useSearchParams();
  const { data: me } = usePlatformAuth();
  const canAssign = hasPermission(me, "platform.subscriptions.assign");

  const [status, setStatus] = React.useState(searchParams.get("status") ?? "all");
  const [expiringDays, setExpiringDays] = React.useState<string>("");
  const [search, setSearch] = React.useState("");
  const [page, setPage] = React.useState(1);
  const [assignTarget, setAssignTarget] = React.useState<SubscriptionOverviewItem | null>(null);

  const subsQuery = useSubscriptionsList({
    status,
    ...(expiringDays ? { expiringWithinDays: Number(expiringDays) } : {}),
    ...(search.trim() ? { search: search.trim() } : {}),
    page,
    pageSize: 20,
  });
  const plansQuery = usePlansCatalog();

  const columns = React.useMemo<ColumnDef<SubscriptionOverviewItem>[]>(
    () => [
      {
        accessorKey: "tenantName",
        header: "Organization",
        cell: ({ row }) => (
          <Link
            href={`/organizations/${row.original.tenantId}`}
            className="font-medium hover:text-[var(--plantivo-accent)] hover:underline"
          >
            {row.original.tenantName}
          </Link>
        ),
      },
      { accessorKey: "planName", header: "Plan" },
      {
        accessorKey: "planVersion",
        header: "Version",
        cell: ({ row }) => <span className="font-mono text-xs">v{row.original.planVersion}</span>,
      },
      {
        accessorKey: "subscriptionStatus",
        header: "Status",
        cell: ({ row }) => <StatusBadge status={row.original.subscriptionStatus} />,
      },
      { accessorKey: "billingCycle", header: "Cycle" },
      {
        accessorKey: "currentPeriodEnd",
        header: "Period End",
        cell: ({ row }) => formatDisplayDate(row.original.currentPeriodEnd),
      },
      {
        accessorKey: "daysRemaining",
        header: "Days Left",
        cell: ({ row }) =>
          row.original.daysRemaining === null
            ? "—"
            : row.original.daysRemaining <= 0
              ? "Expired"
              : `${row.original.daysRemaining}d`,
      },
      {
        id: "actions",
        header: "Actions",
        cell: ({ row }) =>
          canAssign ? (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => setAssignTarget(row.original)}
            >
              Change Plan
            </Button>
          ) : null,
      },
    ],
    [canAssign],
  );

  return (
    <PermissionGuard permission="platform.subscriptions.read">
      <div className="space-y-6">
        <PageHeader
          eyebrow="Commercial · Contracts"
          title="Subscriptions & Plan Catalog"
          description="Monitor tenant subscription lifecycle states, upcoming expirations, and contractual plan versions. Payment gateway billing belongs to Phase 4."
          testId="subscriptions-heading"
        />

        {/* Plan Catalog Cards */}
        <section className="grid gap-4 md:grid-cols-3">
          {(plansQuery.data ?? []).map((plan) => {
            const ver = plan.versions.find((v) => v.status === "ACTIVE") ?? plan.versions[0];
            return (
              <Card key={plan.planId}>
                <CardHeader>
                  <div className="flex items-center justify-between">
                    <CardTitle>{plan.name}</CardTitle>
                    <StatusBadge status={plan.status} />
                  </div>
                  <CardDescription>{plan.description ?? plan.planCode}</CardDescription>
                </CardHeader>
                <CardContent className="space-y-2 text-xs">
                  {ver ? (
                    <>
                      <p className="font-medium text-[var(--plantivo-text-primary)]">
                        Active Version: v{ver.version} · {ver.moduleCodes.length} modules
                      </p>
                      <div className="space-y-1 text-[var(--plantivo-text-secondary)]">
                        {ver.limits.slice(0, 4).map((l) => (
                          <p key={l.resourceType} className="flex justify-between">
                            <span>{l.resourceType}</span>
                            <span className="font-mono text-[var(--plantivo-text-primary)]">
                              {l.isUnlimited
                                ? "Unlimited"
                                : l.resourceType === "STORAGE_BYTES"
                                  ? formatBytes(l.limitValue)
                                  : l.limitValue}
                            </span>
                          </p>
                        ))}
                      </div>
                    </>
                  ) : null}
                </CardContent>
              </Card>
            );
          })}
        </section>

        <FilterBar
          hasActiveFilters={Boolean(search || status !== "all" || expiringDays)}
          onReset={() => {
            setSearch("");
            setStatus("all");
            setExpiringDays("");
            setPage(1);
          }}
          onRefresh={() => void subsQuery.refetch()}
          isRefreshing={subsQuery.isFetching}
        >
          <SearchInput
            value={search}
            onChange={(v) => {
              setSearch(v);
              setPage(1);
            }}
            placeholder="Search organization or code..."
            className="w-full sm:w-64"
          />
          <select
            aria-label="Subscription status filter"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
            className="h-9 rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] px-2.5 text-xs"
          >
            <option value="all">All Statuses</option>
            <option value="ACTIVE">ACTIVE</option>
            <option value="TRIALING">TRIALING</option>
            <option value="PAST_DUE">PAST DUE</option>
            <option value="GRACE_PERIOD">GRACE PERIOD</option>
            <option value="EXPIRED">EXPIRED</option>
            <option value="SUSPENDED">SUSPENDED</option>
            <option value="CANCELLED">CANCELLED</option>
          </select>
          <select
            aria-label="Expiring within days"
            value={expiringDays}
            onChange={(e) => {
              setExpiringDays(e.target.value);
              setPage(1);
            }}
            className="h-9 rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] px-2.5 text-xs"
          >
            <option value="">Any Renewal Horizon</option>
            <option value="7">Expiring within 7 days</option>
            <option value="30">Expiring within 30 days</option>
            <option value="90">Expiring within 90 days</option>
          </select>
        </FilterBar>

        {subsQuery.error ? (
          <ErrorState
            title="Unable to Load Subscriptions"
            message={formatApiErrorMessage(subsQuery.error, "Subscription query failed.")}
          />
        ) : subsQuery.isLoading ? (
          <LoadingSkeleton rows={6} />
        ) : (
          <Card>
            <CardContent className="p-0">
              <DataTable
                data={subsQuery.data?.items ?? []}
                columns={columns}
                stickyHeader
                emptyContent={
                  <div className="p-6">
                    <EmptyState
                      title="No subscriptions matched"
                      description="Adjust status or horizon filters to inspect tenant agreements."
                    />
                  </div>
                }
              />
            </CardContent>
          </Card>
        )}

        {subsQuery.data ? (
          <Pagination
            page={subsQuery.data.page}
            totalPages={subsQuery.data.totalPages}
            total={subsQuery.data.total}
            pageSize={subsQuery.data.pageSize}
            onPageChange={setPage}
          />
        ) : null}

        <AssignSubscriptionDrawer
          open={assignTarget !== null}
          onOpenChange={(o) => !o && setAssignTarget(null)}
          tenantId={assignTarget?.tenantId ?? ""}
          currentPlanVersionId={assignTarget?.planVersionId}
        />
      </div>
    </PermissionGuard>
  );
}
