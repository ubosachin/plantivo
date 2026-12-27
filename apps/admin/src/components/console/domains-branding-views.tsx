"use client";

import type { DomainRegistryItem, DomainVerificationStatus } from "@plantivo/contracts";
import {
  Alert,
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
  OrganizationLogo,
  PageHeader,
  ProgressBar,
  SearchInput,
  StatusBadge,
  formatDisplayDate,
} from "@plantivo/ui";
import type { ColumnDef } from "@tanstack/react-table";
import { Plus } from "lucide-react";
import Link from "next/link";
import * as React from "react";

import { usePlatformAuth } from "../../hooks/use-platform-auth";
import {
  formatApiErrorMessage,
  hasPermission,
  useBrandingList,
  useDomainMutations,
  useDomainsList,
  useOrganizations,
} from "../../hooks/use-platform-console";
import { PermissionGuard } from "../layout/permission-guard";
import { useReauthDialog } from "../layout/reauth-context";

import { RegisterDomainDrawer } from "./organization-detail-drawers";

export function DomainsRegistryView() {
  const reauth = useReauthDialog();
  const { data: me } = usePlatformAuth();
  const canManage = hasPermission(me, "platform.domains.manage");

  const [search, setSearch] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState<DomainVerificationStatus | "">("");
  const [typeFilter, setTypeFilter] = React.useState<"SUBDOMAIN" | "CUSTOM_DOMAIN" | "">("");
  const [registerTenantId, setRegisterTenantId] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  const domainsQuery = useDomainsList({
    ...(search.trim() ? { search: search.trim() } : {}),
    ...(statusFilter ? { verificationStatus: statusFilter } : {}),
    ...(typeFilter ? { domainType: typeFilter } : {}),
  });
  const orgsQuery = useOrganizations({ page: 1, pageSize: 100 });
  const { setPrimaryMutation, removeMutation } = useDomainMutations();

  const columns = React.useMemo<ColumnDef<DomainRegistryItem>[]>(
    () => [
      {
        accessorKey: "hostname",
        header: "Hostname",
        cell: ({ row }) => <span className="font-mono text-xs">{row.original.hostname}</span>,
      },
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
      { accessorKey: "domainType", header: "Type" },
      {
        accessorKey: "verificationStatus",
        header: "Verification",
        cell: ({ row }) => <StatusBadge status={row.original.verificationStatus} />,
      },
      {
        accessorKey: "isPrimary",
        header: "Primary",
        cell: ({ row }) =>
          row.original.isPrimary ? <StatusBadge status="ACTIVE" label="Primary" /> : "No",
      },
      {
        accessorKey: "updatedAt",
        header: "Updated",
        cell: ({ row }) => formatDisplayDate(row.original.updatedAt),
      },
      {
        id: "actions",
        header: "Actions",
        cell: ({ row }) => (
          <div className="flex gap-1.5">
            {canManage &&
            row.original.verificationStatus === "VERIFIED" &&
            !row.original.isPrimary ? (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={async () => {
                  try {
                    await setPrimaryMutation.mutateAsync({
                      tenantId: row.original.tenantId,
                      domainId: row.original.domainId,
                    });
                    setNotice(`Promoted ${row.original.hostname} as primary workspace domain.`);
                  } catch (err) {
                    setNotice(reauth.handleMutationError(err));
                  }
                }}
              >
                Set Primary
              </Button>
            ) : null}
            {canManage &&
            !row.original.isPrimary &&
            row.original.verificationStatus !== "VERIFIED" ? (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={async () => {
                  try {
                    await removeMutation.mutateAsync({
                      tenantId: row.original.tenantId,
                      domainId: row.original.domainId,
                    });
                    setNotice(`Removed unverified domain ${row.original.hostname}.`);
                  } catch (err) {
                    setNotice(reauth.handleMutationError(err));
                  }
                }}
              >
                Remove
              </Button>
            ) : null}
          </div>
        ),
      },
    ],
    [canManage, reauth, removeMutation, setPrimaryMutation],
  );

  return (
    <PermissionGuard permission="platform.domains.read">
      <div className="space-y-5">
        <PageHeader
          eyebrow="Customer Management · Routing"
          title="Workspace Domain Registry"
          description="Monitor verified workspace subdomains and pending custom hostnames. Automated DNS/TLS provisioning belongs to a later infrastructure phase."
          testId="domains-heading"
          actions={
            canManage && (orgsQuery.data?.items.length ?? 0) > 0 ? (
              <Button
                type="button"
                size="sm"
                onClick={() => setRegisterTenantId(orgsQuery.data!.items[0]!.tenantId)}
              >
                <Plus className="size-3.5" />
                Register Domain
              </Button>
            ) : null
          }
        />

        {notice ? <Alert variant="info">{notice}</Alert> : null}

        <FilterBar
          hasActiveFilters={Boolean(search || statusFilter || typeFilter)}
          onReset={() => {
            setSearch("");
            setStatusFilter("");
            setTypeFilter("");
          }}
          onRefresh={() => void domainsQuery.refetch()}
          isRefreshing={domainsQuery.isFetching}
        >
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Search hostname or organization..."
            className="w-full sm:w-64"
          />
          <select
            aria-label="Filter by verification status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as DomainVerificationStatus | "")}
            className="h-9 rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] px-2.5 text-xs"
          >
            <option value="">All Verification States</option>
            <option value="VERIFIED">VERIFIED</option>
            <option value="PENDING">PENDING</option>
            <option value="FAILED">FAILED</option>
            <option value="REVOKED">REVOKED</option>
          </select>
          <select
            aria-label="Filter by domain type"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as "SUBDOMAIN" | "CUSTOM_DOMAIN" | "")}
            className="h-9 rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] px-2.5 text-xs"
          >
            <option value="">All Types</option>
            <option value="SUBDOMAIN">SUBDOMAIN</option>
            <option value="CUSTOM_DOMAIN">CUSTOM DOMAIN</option>
          </select>
        </FilterBar>

        {domainsQuery.error ? (
          <ErrorState
            title="Unable to Load Domain Registry"
            message={formatApiErrorMessage(domainsQuery.error, "Domains query failed.")}
          />
        ) : domainsQuery.isLoading ? (
          <LoadingSkeleton rows={6} />
        ) : (
          <Card>
            <CardContent className="p-0">
              <DataTable
                data={domainsQuery.data ?? []}
                columns={columns}
                stickyHeader
                emptyContent={
                  <div className="p-6">
                    <EmptyState
                      title="No domains matched"
                      description="Adjust domain filters or register a workspace hostname."
                    />
                  </div>
                }
              />
            </CardContent>
          </Card>
        )}

        <RegisterDomainDrawer
          open={registerTenantId !== null}
          onOpenChange={(o) => !o && setRegisterTenantId(null)}
          tenantId={registerTenantId ?? ""}
        />
      </div>
    </PermissionGuard>
  );
}

export function BrandingOverviewView() {
  const brandingQuery = useBrandingList();

  return (
    <PermissionGuard permission="platform.branding.read">
      <div className="space-y-5">
        <PageHeader
          eyebrow="Customer Management · White-Label Preview"
          title="Tenant Branding Overview"
          description="Read-only overview of tenant white-label colors, logos, support emails, and Plantivo branding fallbacks."
          testId="branding-heading"
        />

        {brandingQuery.error ? (
          <ErrorState
            title="Unable to Load Branding Overview"
            message={formatApiErrorMessage(brandingQuery.error, "Branding query failed.")}
          />
        ) : brandingQuery.isLoading ? (
          <LoadingSkeleton rows={4} variant="cards" />
        ) : (
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {(brandingQuery.data ?? []).map((item) => (
              <Card key={item.tenantId}>
                <CardHeader className="flex-row items-center gap-3 space-y-0">
                  <OrganizationLogo
                    name={item.branding.displayName}
                    primaryColor={item.branding.primaryColor}
                    accentColor={item.branding.accentColor}
                  />
                  <div className="min-w-0 flex-1">
                    <CardTitle className="truncate">
                      <Link href={`/organizations/${item.tenantId}`} className="hover:underline">
                        {item.tenantName}
                      </Link>
                    </CardTitle>
                    <CardDescription>{item.tenantCode}</CardDescription>
                  </div>
                </CardHeader>
                <CardContent className="space-y-3 text-xs">
                  <div>
                    <span className="text-[var(--plantivo-text-secondary)]">Completeness</span>
                    <ProgressBar valuePercent={item.completenessPercent} />
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className="size-4 rounded border border-black/10"
                      style={{ backgroundColor: item.branding.primaryColor }}
                      title={item.branding.primaryColor}
                    />
                    <span
                      className="size-4 rounded border border-black/10"
                      style={{ backgroundColor: item.branding.secondaryColor }}
                      title={item.branding.secondaryColor}
                    />
                    <span
                      className="size-4 rounded border border-black/10"
                      style={{ backgroundColor: item.branding.accentColor }}
                      title={item.branding.accentColor}
                    />
                    <span className="font-mono text-[11px] text-[var(--plantivo-text-secondary)]">
                      {item.branding.primaryColor} / {item.branding.accentColor}
                    </span>
                  </div>
                  <p className="truncate text-[var(--plantivo-text-secondary)]">
                    Support: {item.branding.supportEmail ?? "Default Plantivo support"}
                  </p>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </div>
    </PermissionGuard>
  );
}
