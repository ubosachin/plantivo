"use client";

import type { ModuleRegistryOverviewItem } from "@plantivo/contracts";
import {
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
  SearchInput,
  StatusBadge,
  formatDisplayDate,
} from "@plantivo/ui";
import type { ColumnDef } from "@tanstack/react-table";
import Link from "next/link";
import * as React from "react";

import {
  formatApiErrorMessage,
  useModuleDetail,
  useModulesCatalog,
} from "../../hooks/use-platform-console";
import { PermissionGuard } from "../layout/permission-guard";

export function ModulesRegistryView() {
  const [search, setSearch] = React.useState("");
  const [categoryFilter, setCategoryFilter] = React.useState("all");
  const modulesQuery = useModulesCatalog();

  const items = React.useMemo(() => {
    let list = modulesQuery.data ?? [];
    if (categoryFilter !== "all") {
      list = list.filter((m) => m.category === categoryFilter);
    }
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      list = list.filter(
        (m) =>
          m.name.toLowerCase().includes(q) ||
          m.moduleCode.toLowerCase().includes(q) ||
          m.category.toLowerCase().includes(q),
      );
    }
    return list;
  }, [categoryFilter, modulesQuery.data, search]);

  const categories = React.useMemo(
    () => Array.from(new Set((modulesQuery.data ?? []).map((m) => m.category))).sort(),
    [modulesQuery.data],
  );

  const columns = React.useMemo<ColumnDef<ModuleRegistryOverviewItem>[]>(
    () => [
      {
        accessorKey: "name",
        header: "Module",
        cell: ({ row }) => (
          <Link
            href={`/modules/${row.original.moduleId}`}
            className="font-medium text-[var(--plantivo-text-primary)] hover:text-[var(--plantivo-accent)] hover:underline"
          >
            {row.original.name}
          </Link>
        ),
      },
      {
        accessorKey: "moduleCode",
        header: "Code",
        cell: ({ row }) => <span className="font-mono text-xs">{row.original.moduleCode}</span>,
      },
      { accessorKey: "category", header: "Category" },
      {
        accessorKey: "implementationState",
        header: "Implementation State",
        cell: ({ row }) => <StatusBadge status={row.original.implementationState} />,
      },
      { accessorKey: "licensedTenantCount", header: "Licensed Tenants" },
      { accessorKey: "activeOverrideCount", header: "Overrides" },
      {
        accessorKey: "dependencies",
        header: "Dependencies",
        cell: ({ row }) =>
          row.original.dependencies.length > 0 ? row.original.dependencies.join(", ") : "None",
      },
    ],
    [],
  );

  return (
    <PermissionGuard permission="platform.modules.read">
      <div className="space-y-5">
        <PageHeader
          eyebrow="Commercial · Module Licensing"
          title="ERP Module Registry"
          description="Authoritative registry distinguishing core implemented capabilities from future phase metadata-only modules."
          testId="modules-heading"
        />

        <FilterBar
          hasActiveFilters={Boolean(search || categoryFilter !== "all")}
          onReset={() => {
            setSearch("");
            setCategoryFilter("all");
          }}
          onRefresh={() => void modulesQuery.refetch()}
          isRefreshing={modulesQuery.isFetching}
        >
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Filter modules by name or code..."
            className="w-full sm:w-64"
          />
          <select
            aria-label="Filter by module category"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="h-9 rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] px-2.5 text-xs"
          >
            <option value="all">All Categories</option>
            {categories.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
        </FilterBar>

        {modulesQuery.error ? (
          <ErrorState
            title="Unable to Load Module Registry"
            message={formatApiErrorMessage(modulesQuery.error, "Modules query failed.")}
          />
        ) : modulesQuery.isLoading ? (
          <LoadingSkeleton rows={6} />
        ) : (
          <Card>
            <CardContent className="p-0">
              <DataTable
                data={items}
                columns={columns}
                stickyHeader
                emptyContent={
                  <div className="p-6">
                    <EmptyState
                      title="No matching modules"
                      description="Adjust module category or search filters."
                    />
                  </div>
                }
              />
            </CardContent>
          </Card>
        )}
      </div>
    </PermissionGuard>
  );
}

export function ModuleDetailView({ moduleId }: { moduleId: string }) {
  const detailQuery = useModuleDetail(moduleId);

  if (detailQuery.isLoading) return <LoadingSkeleton rows={5} />;
  if (detailQuery.error || !detailQuery.data) {
    return (
      <ErrorState
        title="Unable to Load Module Detail"
        message={formatApiErrorMessage(detailQuery.error, "Module record unavailable.")}
      />
    );
  }

  const { module: mod, tenantOverrides } = detailQuery.data;

  return (
    <PermissionGuard permission="platform.modules.read">
      <div className="space-y-6">
        <PageHeader
          eyebrow={`Module Registry · ${mod.moduleCode}`}
          title={mod.name}
          description={mod.description ?? `${mod.category} module configuration`}
          badge={<StatusBadge status={mod.implementationState} />}
        />

        <div className="grid gap-4 md:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Module Dependency Graph & Plan Inclusion</CardTitle>
              <CardDescription>
                Prerequisite rules enforced on tenant override activation.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-xs">
              <p>
                <strong>Core System Module:</strong>{" "}
                {mod.isCore ? "Yes (Mandatory across workspaces)" : "Optional"}
              </p>
              <p>
                <strong>Depends On:</strong>{" "}
                {mod.dependencies.length > 0 ? mod.dependencies.join(", ") : "No prerequisites"}
              </p>
              <p>
                <strong>Required By:</strong>{" "}
                {mod.dependents.length > 0 ? mod.dependents.join(", ") : "No dependents"}
              </p>
              <div>
                <strong>Included in Plan Versions:</strong>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {mod.associatedPlanVersions.map((pv) => (
                    <StatusBadge
                      key={pv.planVersionId}
                      status="ACTIVE"
                      label={`${pv.planName} v${pv.version}`}
                    />
                  ))}
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Active Tenant Overrides ({tenantOverrides.length})</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-xs">
              {tenantOverrides.length === 0 ? (
                <p className="text-[var(--plantivo-text-secondary)]">
                  No tenant-specific overrides configured for this module.
                </p>
              ) : (
                tenantOverrides.map((ov) => (
                  <div
                    key={ov.entitlementId}
                    className="flex items-center justify-between rounded border border-[var(--plantivo-border)] p-2.5"
                  >
                    <div>
                      <Link
                        href={`/organizations/${ov.tenantId}`}
                        className="font-semibold hover:underline"
                      >
                        {ov.tenantName}
                      </Link>
                      <p className="text-[var(--plantivo-text-secondary)]">
                        {ov.reason} · Expires {formatDisplayDate(ov.effectiveUntil)}
                      </p>
                    </div>
                    <StatusBadge status={ov.entitlementType} />
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </PermissionGuard>
  );
}
