"use client";

import type { WorkspaceModuleAvailabilityStatus, WorkspaceModuleItem } from "@plantivo/contracts";
import {
  Badge,
  Button,
  Card,
  CardContent,
  DataTable,
  EmptyState,
  FilterBar,
  PageHeader,
  SearchInput,
  StatusBadge,
} from "@plantivo/ui";
import type { ColumnDef } from "@tanstack/react-table";
import { ArrowRight, Grid2x2, LayoutGrid, List, Lock, Star } from "lucide-react";
import Link from "next/link";
import * as React from "react";

import { useFavoriteMutations, useFavorites, useWorkspaceModules } from "../../hooks/use-workspace";
import { useWorkspaceUi } from "../../providers/workspace-context";

const AVAILABILITY_META: Record<
  WorkspaceModuleAvailabilityStatus,
  { label: string; statusBadge: string }
> = {
  AVAILABLE_AUTHORIZED: { label: "Available & Authorized", statusBadge: "ACTIVE" },
  LICENSED_UNIMPLEMENTED: { label: "Licensed (Planned Release)", statusBadge: "REGISTERED" },
  DISABLED_BY_ADMIN: { label: "Disabled by Administrator", statusBadge: "DISABLED" },
  NOT_IN_PLAN: { label: "Not Included in Plan", statusBadge: "UNAVAILABLE" },
  RESTRICTED_BY_PERMISSION: { label: "Restricted by Role Permission", statusBadge: "WARNING" },
};

export function ModuleLauncherView() {
  const { density } = useWorkspaceUi();
  const modulesQuery = useWorkspaceModules();
  const favQuery = useFavorites();
  const { addFavorite, removeFavorite } = useFavoriteMutations();

  const [viewMode, setViewMode] = React.useState<"grid" | "list">("grid");
  const [search, setSearch] = React.useState("");
  const [categoryFilter, setCategoryFilter] = React.useState("ALL");
  const [tab, setTab] = React.useState<"directory" | "admin">("directory");

  const data = modulesQuery.data;
  const activeSource = React.useMemo(
    () =>
      tab === "admin" && data?.adminAvailabilityOverview
        ? data.adminAvailabilityOverview
        : (data?.modules ?? []),
    [data, tab],
  );

  const categories = React.useMemo(
    () => Array.from(new Set(activeSource.map((m) => m.category))).sort(),
    [activeSource],
  );

  const filtered = React.useMemo(
    () =>
      activeSource.filter((m) => {
        if (categoryFilter !== "ALL" && m.category !== categoryFilter) return false;
        if (!search.trim()) return true;
        const q = search.toLowerCase();
        return (
          m.name.toLowerCase().includes(q) ||
          m.moduleCode.toLowerCase().includes(q) ||
          (m.description ?? "").toLowerCase().includes(q)
        );
      }),
    [activeSource, categoryFilter, search],
  );

  const favorites = favQuery.data ?? [];

  function toggleFavorite(mod: WorkspaceModuleItem) {
    if (!mod.navigationKey) return;
    const existing = favorites.find((f) => f.navigationKey === mod.navigationKey);
    if (existing) {
      removeFavorite.mutate(existing.id);
    } else {
      addFavorite.mutate({ navigationKey: mod.navigationKey, pinned: false });
    }
  }

  const columns = React.useMemo<ColumnDef<WorkspaceModuleItem>[]>(
    () => [
      {
        accessorKey: "name",
        header: "Module",
        cell: ({ row }) => (
          <div>
            <p className="font-semibold text-[var(--plantivo-text-primary)]">{row.original.name}</p>
            <p className="font-mono text-[10px] text-[var(--plantivo-text-secondary)]">
              {row.original.moduleCode}
            </p>
          </div>
        ),
      },
      { accessorKey: "category", header: "Category" },
      {
        id: "status",
        header: "Availability",
        cell: ({ row }) => {
          const meta = AVAILABILITY_META[row.original.availabilityStatus];
          return <StatusBadge status={meta.statusBadge} label={meta.label} />;
        },
      },
      {
        id: "action",
        header: "Action",
        cell: ({ row }) =>
          row.original.destinationRoute ? (
            <Link
              href={row.original.destinationRoute}
              prefetch={false}
              className="inline-flex items-center gap-1 text-xs font-medium text-[var(--plantivo-accent)] hover:underline"
            >
              Open <ArrowRight className="size-3" />
            </Link>
          ) : (
            <span className="inline-flex items-center gap-1 text-[11px] text-[var(--plantivo-text-secondary)]">
              <Lock className="size-3" /> Not active
            </span>
          ),
      },
    ],
    [],
  );

  return (
    <div className="space-y-5">
      <PageHeader
        title="Module Launcher"
        description="Discover ERP applications licensed under your organization subscription and enabled for your account role."
        testId="module-launcher-heading"
        actions={
          <div className="flex items-center gap-2">
            {data?.isTenantAdminOverviewEligible ? (
              <div className="inline-flex rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setTab("directory")}
                  data-testid="modules-tab-directory"
                  className={`rounded px-2.5 py-1 font-medium ${
                    tab === "directory"
                      ? "bg-[var(--plantivo-primary)] text-white"
                      : "text-[var(--plantivo-text-secondary)]"
                  }`}
                >
                  My Applications
                </button>
                <button
                  type="button"
                  onClick={() => setTab("admin")}
                  data-testid="modules-tab-admin"
                  className={`rounded px-2.5 py-1 font-medium ${
                    tab === "admin"
                      ? "bg-[var(--plantivo-primary)] text-white"
                      : "text-[var(--plantivo-text-secondary)]"
                  }`}
                >
                  Organization Catalog (27)
                </button>
              </div>
            ) : null}

            <div className="inline-flex rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] p-0.5">
              <Button
                type="button"
                variant={viewMode === "grid" ? "primary" : "ghost"}
                size="sm"
                className="h-7 px-2"
                aria-label="Grid view"
                onClick={() => setViewMode("grid")}
              >
                <LayoutGrid className="size-3.5" />
              </Button>
              <Button
                type="button"
                variant={viewMode === "list" ? "primary" : "ghost"}
                size="sm"
                className="h-7 px-2"
                aria-label="List view"
                onClick={() => setViewMode("list")}
              >
                <List className="size-3.5" />
              </Button>
            </div>
          </div>
        }
      />

      <FilterBar
        hasActiveFilters={Boolean(search || categoryFilter !== "ALL")}
        onReset={() => {
          setSearch("");
          setCategoryFilter("ALL");
        }}
        onRefresh={() => void modulesQuery.refetch()}
        isRefreshing={modulesQuery.isFetching}
      >
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Search modules..."
          className="w-60"
          testId="modules-search-input"
        />
        <select
          aria-label="Filter by category"
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="h-9 rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] px-2.5 text-xs text-[var(--plantivo-text-primary)]"
        >
          <option value="ALL">All Categories</option>
          {categories.map((cat) => (
            <option key={cat} value={cat}>
              {cat}
            </option>
          ))}
        </select>
      </FilterBar>

      {filtered.length === 0 ? (
        <EmptyState
          title="No matching modules found"
          description="Adjust your search filter or review organization module availability with your administrator."
        />
      ) : viewMode === "list" ? (
        <Card>
          <CardContent className="p-0">
            <DataTable
              data={filtered}
              columns={columns}
              compact={density === "compact"}
              getRowId={(r) => r.moduleCode}
              testId="modules-launcher-table"
            />
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((mod) => {
            const meta = AVAILABILITY_META[mod.availabilityStatus];
            const isAvailable = mod.availabilityStatus === "AVAILABLE_AUTHORIZED";
            return (
              <Card
                key={mod.moduleCode}
                data-testid={`module-card-${mod.moduleCode}`}
                className={isAvailable ? "border-[var(--plantivo-accent)]/40" : "opacity-85"}
              >
                <CardContent className="flex h-full flex-col justify-between gap-3 pt-4">
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <span className="flex size-9 items-center justify-center rounded-md bg-[var(--plantivo-primary)]/10 text-[var(--plantivo-accent)]">
                          <Grid2x2 className="size-4.5" />
                        </span>
                        <div>
                          <p className="text-sm font-semibold text-[var(--plantivo-text-primary)]">
                            {mod.name}
                          </p>
                          <p className="font-mono text-[10px] text-[var(--plantivo-text-secondary)]">
                            {mod.moduleCode} · {mod.category}
                          </p>
                        </div>
                      </div>
                      {mod.navigationKey ? (
                        <button
                          type="button"
                          onClick={() => toggleFavorite(mod)}
                          aria-label={`Toggle favorite ${mod.name}`}
                          className="rounded p-1 hover:bg-[var(--plantivo-surface-elevated)]"
                        >
                          <Star
                            className={`size-4 ${
                              mod.isFavorite
                                ? "fill-amber-400 text-amber-400"
                                : "text-[var(--plantivo-text-secondary)]"
                            }`}
                          />
                        </button>
                      ) : null}
                    </div>
                    <p className="text-xs text-[var(--plantivo-text-secondary)]">
                      {mod.description}
                    </p>
                  </div>

                  <div className="flex items-center justify-between gap-2 border-t border-[var(--plantivo-border)] pt-3">
                    <StatusBadge status={meta.statusBadge} label={meta.label} />
                    {mod.destinationRoute ? (
                      <Link
                        href={mod.destinationRoute}
                        prefetch={false}
                        className="inline-flex items-center gap-1 text-xs font-medium text-[var(--plantivo-accent)] hover:underline"
                      >
                        Open Workspace <ArrowRight className="size-3" />
                      </Link>
                    ) : (
                      <Badge variant="neutral">Read-Only Metadata</Badge>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
