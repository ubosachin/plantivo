"use client";

import type {
  DomainVerificationStatus,
  OrganizationListItem,
  SubscriptionStatus,
  TenantStatus,
} from "@plantivo/contracts";
import {
  Alert,
  Button,
  Card,
  CardContent,
  DataTable,
  EmptyState,
  ErrorState,
  FilterBar,
  LoadingSkeleton,
  OrganizationLogo,
  PageHeader,
  Pagination,
  ProgressBar,
  SearchInput,
  StatusBadge,
  formatBytes,
  formatDisplayDate,
} from "@plantivo/ui";
import type { ColumnDef, RowSelectionState, VisibilityState } from "@tanstack/react-table";
import { Building2, Columns3, Download, Eye, Plus, SlidersHorizontal } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import * as React from "react";

import { getPlatformApiClient, usePlatformAuth } from "../../hooks/use-platform-auth";
import {
  formatApiErrorMessage,
  hasPermission,
  useExportReport,
  useOrganizations,
  usePlansCatalog,
} from "../../hooks/use-platform-console";

export function OrganizationsDirectoryView() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { data: me } = usePlatformAuth();

  const canCreate = hasPermission(me, "platform.tenants.create");
  const canUpdate = hasPermission(me, "platform.tenants.update");
  const canExport = hasPermission(me, "platform.reports.export");

  const [searchInput, setSearchInput] = React.useState(searchParams.get("search") ?? "");
  const [debouncedSearch, setDebouncedSearch] = React.useState(searchParams.get("search") ?? "");
  const [showColumnsMenu, setShowColumnsMenu] = React.useState(false);
  const [rowSelection, setRowSelection] = React.useState<RowSelectionState>({});
  const [columnVisibility, setColumnVisibility] = React.useState<VisibilityState>({});
  const [exportMsg, setExportMsg] = React.useState<string | null>(null);

  const page = Number(searchParams.get("page") ?? "1") || 1;
  const status = (searchParams.get("status") ?? "") as TenantStatus | "";
  const subscriptionStatus = (searchParams.get("subscriptionStatus") ?? "") as
    SubscriptionStatus | "";
  const planCode = searchParams.get("planCode") ?? "";
  const domainStatus = (searchParams.get("domainStatus") ?? "") as DomainVerificationStatus | "";
  const usageThreshold = (searchParams.get("usageThreshold") ?? "all") as
    "all" | "approaching" | "reached" | "over";
  const sortBy = searchParams.get("sortBy") ?? "created_at";
  const sortDir = (searchParams.get("sortDir") ?? "desc") as "asc" | "desc";

  React.useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, 220);
    return () => clearTimeout(t);
  }, [searchInput]);

  function updateUrlParam(updates: Record<string, string>) {
    const next = new URLSearchParams(searchParams.toString());
    for (const [k, v] of Object.entries(updates)) {
      if (!v || v === "all") next.delete(k);
      else next.set(k, v);
    }
    const qs = next.toString();
    router.replace(`${pathname}${qs ? `?${qs}` : ""}`);
  }

  const orgsQuery = useOrganizations({
    page,
    pageSize: 20,
    ...(debouncedSearch ? { search: debouncedSearch } : {}),
    ...(status ? { status } : {}),
    ...(subscriptionStatus ? { subscriptionStatus } : {}),
    ...(planCode ? { planCode } : {}),
    ...(domainStatus ? { domainStatus } : {}),
    usageThreshold,
    sortBy,
    sortDir,
  });

  const plansQuery = usePlansCatalog();
  const exportMutation = useExportReport();

  const hasActiveFilters = Boolean(
    searchInput ||
    status ||
    subscriptionStatus ||
    planCode ||
    domainStatus ||
    usageThreshold !== "all",
  );

  async function handleExport(format: "csv" | "xlsx") {
    setExportMsg(null);
    const res = await exportMutation.mutateAsync({
      reportCode: "ORGANIZATION_DIRECTORY",
      format,
      ...(status ? { status } : {}),
    });
    const api = getPlatformApiClient();
    const url = api.platformConsole.buildExportDownloadUrl(res.exportId);
    window.open(url, "_blank", "noopener,noreferrer");
    setExportMsg(`Exported ${res.rowCount} organization row(s) as ${format.toUpperCase()}.`);
  }

  const columns = React.useMemo<ColumnDef<OrganizationListItem>[]>(
    () => [
      {
        id: "select",
        header: () => <span className="sr-only">Select</span>,
        cell: ({ row }) => (
          <input
            type="checkbox"
            aria-label={`Select ${row.original.displayName}`}
            checked={Boolean(rowSelection[row.original.tenantId])}
            onChange={(e) => {
              e.stopPropagation();
              setRowSelection((prev) => ({
                ...prev,
                [row.original.tenantId]: e.target.checked,
              }));
            }}
          />
        ),
      },
      {
        accessorKey: "displayName",
        header: "Organization",
        cell: ({ row }) => (
          <div className="flex items-center gap-2.5">
            <OrganizationLogo name={row.original.displayName} size="sm" />
            <div className="min-w-0">
              <Link
                href={`/organizations/${row.original.tenantId}`}
                className="block truncate font-semibold text-[var(--plantivo-text-primary)] hover:text-[var(--plantivo-accent)] hover:underline"
                data-testid={`org-link-${row.original.tenantCode}`}
              >
                {row.original.displayName}
              </Link>
              <span className="font-mono text-[11px] text-[var(--plantivo-text-secondary)]">
                {row.original.tenantCode} · {row.original.industry}
              </span>
            </div>
          </div>
        ),
      },
      {
        accessorKey: "primaryDomain",
        header: "Primary Domain",
        cell: ({ row }) =>
          row.original.primaryDomain ? (
            <div className="space-y-0.5">
              <p className="font-mono text-xs">{row.original.primaryDomain}</p>
              {row.original.domainStatus ? (
                <StatusBadge status={row.original.domainStatus} />
              ) : null}
            </div>
          ) : (
            <span className="text-xs text-[var(--plantivo-text-secondary)]">None</span>
          ),
      },
      {
        accessorKey: "planName",
        header: "Plan",
        cell: ({ row }) => row.original.planName ?? "Unassigned",
      },
      {
        accessorKey: "status",
        header: "Org Status",
        cell: ({ row }) => <StatusBadge status={row.original.status} />,
      },
      {
        accessorKey: "subscriptionStatus",
        header: "Subscription",
        cell: ({ row }) =>
          row.original.subscriptionStatus ? (
            <StatusBadge status={row.original.subscriptionStatus} />
          ) : (
            "—"
          ),
      },
      {
        accessorKey: "activeMemberships",
        header: "Members / Cos",
        cell: ({ row }) => (
          <span className="tabular-nums text-xs">
            {row.original.activeMemberships} users · {row.original.companyCount} cos
          </span>
        ),
      },
      {
        accessorKey: "usagePeakPercent",
        header: "Storage Usage",
        cell: ({ row }) => (
          <div className="w-32 space-y-1">
            <ProgressBar
              valuePercent={row.original.usagePeakPercent}
              label={formatBytes(row.original.storageUsedBytes)}
            />
          </div>
        ),
      },
      {
        accessorKey: "periodEnd",
        header: "Period End",
        cell: ({ row }) => formatDisplayDate(row.original.periodEnd),
      },
      {
        id: "actions",
        header: "Actions",
        cell: ({ row }) => (
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => router.push(`/organizations/${row.original.tenantId}`)}
              data-testid={`org-view-${row.original.tenantCode}`}
            >
              <Eye className="size-3.5" />
              Inspect
            </Button>
            {canUpdate ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => router.push(`/organizations/${row.original.tenantId}/edit`)}
              >
                <SlidersHorizontal className="size-3.5" />
              </Button>
            ) : null}
          </div>
        ),
      },
    ],
    [canUpdate, router, rowSelection],
  );

  const selectedCount = Object.values(rowSelection).filter(Boolean).length;
  const items = orgsQuery.data?.items ?? [];

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Customer Management · Directory"
        title="Organizations"
        description="Manage tenant workspaces, lifecycle states, subscriptions, module entitlements, and administrative onboarding."
        testId="organizations-heading"
        badge={
          orgsQuery.data ? (
            <span className="rounded-full bg-[var(--plantivo-surface-elevated)] px-2.5 py-0.5 text-xs font-medium text-[var(--plantivo-text-secondary)]">
              {orgsQuery.data.total} total
            </span>
          ) : undefined
        }
        actions={
          <>
            <div className="relative">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setShowColumnsMenu((v) => !v)}
              >
                <Columns3 className="size-3.5" />
                Columns
              </Button>
              {showColumnsMenu ? (
                <div className="absolute right-0 top-10 z-20 w-48 space-y-1.5 rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] p-2.5 text-xs shadow-md">
                  {[
                    { id: "primaryDomain", label: "Primary Domain" },
                    { id: "planName", label: "Plan" },
                    { id: "activeMemberships", label: "Members / Cos" },
                    { id: "usagePeakPercent", label: "Storage Usage" },
                    { id: "periodEnd", label: "Period End" },
                  ].map((c) => (
                    <label key={c.id} className="flex cursor-pointer items-center gap-2">
                      <input
                        type="checkbox"
                        checked={columnVisibility[c.id] !== false}
                        onChange={(e) =>
                          setColumnVisibility((prev) => ({ ...prev, [c.id]: e.target.checked }))
                        }
                      />
                      <span>{c.label}</span>
                    </label>
                  ))}
                </div>
              ) : null}
            </div>
            {canExport ? (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => void handleExport("csv")}
                disabled={exportMutation.isPending}
              >
                <Download className="size-3.5" />
                Export CSV
              </Button>
            ) : null}
            {canCreate ? (
              <Button
                type="button"
                size="sm"
                onClick={() => router.push("/organizations/new")}
                data-testid="organizations-new-btn"
              >
                <Plus className="size-3.5" />
                Create Organization
              </Button>
            ) : null}
          </>
        }
      />

      {exportMsg ? <Alert variant="success">{exportMsg}</Alert> : null}

      <FilterBar
        hasActiveFilters={hasActiveFilters}
        onReset={() => {
          setSearchInput("");
          router.replace(pathname);
        }}
        onRefresh={() => void orgsQuery.refetch()}
        isRefreshing={orgsQuery.isFetching}
      >
        <SearchInput
          value={searchInput}
          onChange={setSearchInput}
          placeholder="Search name, tenant code, domain..."
          className="w-full sm:w-64"
          testId="organizations-search-input"
        />

        <select
          aria-label="Filter by organization status"
          value={status}
          onChange={(e) => updateUrlParam({ status: e.target.value, page: "1" })}
          className="h-9 rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] px-2.5 text-xs"
          data-testid="organizations-status-filter"
        >
          <option value="">All Statuses</option>
          <option value="ACTIVE">ACTIVE</option>
          <option value="TRIAL">TRIAL</option>
          <option value="PROVISIONING">PROVISIONING</option>
          <option value="SUSPENDED">SUSPENDED</option>
          <option value="ARCHIVED">ARCHIVED</option>
        </select>

        <select
          aria-label="Filter by subscription status"
          value={subscriptionStatus}
          onChange={(e) => updateUrlParam({ subscriptionStatus: e.target.value, page: "1" })}
          className="h-9 rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] px-2.5 text-xs"
        >
          <option value="">All Subscriptions</option>
          <option value="ACTIVE">ACTIVE</option>
          <option value="TRIALING">TRIALING</option>
          <option value="PAST_DUE">PAST DUE</option>
          <option value="GRACE_PERIOD">GRACE PERIOD</option>
          <option value="EXPIRED">EXPIRED</option>
          <option value="SUSPENDED">SUSPENDED</option>
        </select>

        <select
          aria-label="Filter by plan"
          value={planCode}
          onChange={(e) => updateUrlParam({ planCode: e.target.value, page: "1" })}
          className="h-9 rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] px-2.5 text-xs"
        >
          <option value="">All Plans</option>
          {(plansQuery.data ?? []).map((p) => (
            <option key={p.planId} value={p.planCode}>
              {p.name}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by usage threshold"
          value={usageThreshold}
          onChange={(e) => updateUrlParam({ usageThreshold: e.target.value, page: "1" })}
          className="h-9 rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] px-2.5 text-xs"
        >
          <option value="all">All Usage Levels</option>
          <option value="approaching">Approaching Limit</option>
          <option value="reached">Limit Reached</option>
          <option value="over">Over Limit</option>
        </select>

        <select
          aria-label="Sort organizations"
          value={`${sortBy}:${sortDir}`}
          onChange={(e) => {
            const [sb, sd] = e.target.value.split(":");
            updateUrlParam({ sortBy: sb ?? "created_at", sortDir: sd ?? "desc" });
          }}
          className="h-9 rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] px-2.5 text-xs"
        >
          <option value="created_at:desc">Newest First</option>
          <option value="display_name:asc">Name (A-Z)</option>
          <option value="tenant_code:asc">Tenant Code (A-Z)</option>
          <option value="period_end:asc">Expiry Date (Soonest)</option>
        </select>
      </FilterBar>

      {selectedCount > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--plantivo-accent)]/40 bg-[var(--plantivo-accent)]/10 px-3.5 py-2 text-xs">
          <span className="font-medium">
            {selectedCount} organization{selectedCount === 1 ? "" : "s"} selected for directory
            inspection.
          </span>
          <div className="flex items-center gap-2">
            {canExport ? (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => void handleExport("xlsx")}
              >
                Export Summary XLSX
              </Button>
            ) : null}
            <Button type="button" size="sm" variant="ghost" onClick={() => setRowSelection({})}>
              Clear Selection
            </Button>
          </div>
        </div>
      ) : null}

      {orgsQuery.error ? (
        <ErrorState
          title="Unable to Load Organizations"
          message={formatApiErrorMessage(orgsQuery.error, "Organization query failed.")}
          onRetry={() => void orgsQuery.refetch()}
        />
      ) : orgsQuery.isLoading ? (
        <LoadingSkeleton rows={6} />
      ) : (
        <Card>
          <CardContent className="p-0">
            <DataTable
              data={items}
              columns={columns}
              stickyHeader
              getRowId={(r) => r.tenantId}
              columnVisibility={columnVisibility}
              rowSelection={rowSelection}
              testId="organizations-table"
              emptyContent={
                <div className="p-6">
                  <EmptyState
                    title="No matching organizations"
                    description="Adjust search filters or provision a new customer workspace."
                  />
                </div>
              }
            />
          </CardContent>
        </Card>
      )}

      {orgsQuery.data ? (
        <Pagination
          page={orgsQuery.data.page}
          totalPages={orgsQuery.data.totalPages}
          total={orgsQuery.data.total}
          pageSize={orgsQuery.data.pageSize}
          onPageChange={(nextPage) => updateUrlParam({ page: String(nextPage) })}
        />
      ) : null}

      <div className="flex items-center gap-2 text-[11px] text-[var(--plantivo-text-secondary)]">
        <Building2 className="size-3.5" />
        <span>
          Organizations are preserved non-destructively. Bulk suspension is intentionally disabled
          to prevent accidental multi-tenant outage.
        </span>
      </div>
    </div>
  );
}
