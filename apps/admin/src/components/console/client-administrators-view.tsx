"use client";

import type { ClientAdministratorItem } from "@plantivo/contracts";
import {
  Alert,
  Button,
  Card,
  CardContent,
  DataTable,
  EmptyState,
  ErrorState,
  FilterBar,
  FormDrawer,
  Input,
  Label,
  LoadingSkeleton,
  PageHeader,
  Pagination,
  SearchInput,
  StatusBadge,
  formatDisplayDate,
} from "@plantivo/ui";
import type { ColumnDef } from "@tanstack/react-table";
import { UserPlus } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import * as React from "react";

import { usePlatformAuth } from "../../hooks/use-platform-auth";
import {
  formatApiErrorMessage,
  hasPermission,
  useClientAdministrators,
  useClientAdminMutations,
  useOrganizationDetail,
  useOrganizations,
} from "../../hooks/use-platform-console";
import { PermissionGuard } from "../layout/permission-guard";
import { useReauthDialog } from "../layout/reauth-context";

export function ClientAdministratorsView() {
  const searchParams = useSearchParams();
  const reauth = useReauthDialog();
  const { data: me } = usePlatformAuth();

  const [search, setSearch] = React.useState("");
  const [tenantFilter, setTenantFilter] = React.useState(searchParams.get("tenantId") ?? "");
  const [invitationFilter, setInvitationFilter] = React.useState(
    searchParams.get("invitationStatus") ?? "all",
  );
  const [membershipFilter, setMembershipFilter] = React.useState("all");
  const [page, setPage] = React.useState(1);
  const [notice, setNotice] = React.useState<string | null>(null);

  const [inviteOpen, setInviteOpen] = React.useState(false);
  const [selectedTenantId, setSelectedTenantId] = React.useState("");
  const [companyId, setCompanyId] = React.useState("");
  const [fullName, setFullName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [employeeCode, setEmployeeCode] = React.useState("EMP-ADM-1");
  const [role, setRole] = React.useState<"OWNER" | "ADMIN">("ADMIN");
  const [drawerErr, setDrawerErr] = React.useState<string | null>(null);

  const canInvite = hasPermission(me, "platform.tenant_admins.invite");
  const canResend = hasPermission(me, "platform.tenant_admins.resend");
  const canRevoke = hasPermission(me, "platform.tenant_admins.revoke");

  const adminsQuery = useClientAdministrators({
    ...(tenantFilter ? { tenantId: tenantFilter } : {}),
    ...(search.trim() ? { search: search.trim() } : {}),
    invitationStatus: invitationFilter,
    membershipStatus: membershipFilter,
    page,
    pageSize: 20,
  });
  const orgsQuery = useOrganizations({ page: 1, pageSize: 100 });
  const selectedOrgDetailQuery = useOrganizationDetail(selectedTenantId);
  const { inviteMutation, resendMutation, revokeMutation, toggleStatusMutation } =
    useClientAdminMutations();

  const companies = selectedOrgDetailQuery.data?.companies ?? [];
  const effectiveCompanyId = companies.some((c) => c.companyId === companyId)
    ? companyId
    : (companies[0]?.companyId ?? "");

  async function submitInvite() {
    setDrawerErr(null);
    try {
      await inviteMutation.mutateAsync({
        tenantId: selectedTenantId,
        companyId: effectiveCompanyId,
        fullName,
        email,
        employeeCode,
        role,
      });
      setInviteOpen(false);
      setNotice(`Invitation queued for ${email}.`);
    } catch (err) {
      setDrawerErr(reauth.handleMutationError(err, () => void submitInvite()));
    }
  }

  const columns = React.useMemo<ColumnDef<ClientAdministratorItem>[]>(
    () => [
      {
        accessorKey: "displayName",
        header: "Administrator",
        cell: ({ row }) => (
          <div>
            <p className="font-medium text-[var(--plantivo-text-primary)]">
              {row.original.displayName}
            </p>
            <p className="text-xs text-[var(--plantivo-text-secondary)]">
              {row.original.normalizedEmail}
            </p>
          </div>
        ),
      },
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
      { accessorKey: "membershipType", header: "Role" },
      {
        accessorKey: "membershipStatus",
        header: "Membership",
        cell: ({ row }) => <StatusBadge status={row.original.membershipStatus} />,
      },
      {
        accessorKey: "invitationStatus",
        header: "Invitation",
        cell: ({ row }) => (
          <div className="space-y-0.5">
            <StatusBadge status={row.original.invitationStatus} />
            {row.original.invitationExpiresAt ? (
              <p className="text-[11px] text-[var(--plantivo-text-secondary)]">
                Exp {formatDisplayDate(row.original.invitationExpiresAt)}
              </p>
            ) : null}
          </div>
        ),
      },
      {
        accessorKey: "mfaEnabled",
        header: "MFA",
        cell: ({ row }) => (
          <StatusBadge
            status={row.original.mfaEnabled ? "VERIFIED" : "PENDING"}
            label={row.original.mfaEnabled ? "Enrolled" : "Pending"}
          />
        ),
      },
      {
        id: "actions",
        header: "Actions",
        cell: ({ row }) => {
          const item = row.original;
          return (
            <div className="flex flex-wrap gap-1.5">
              {canResend && item.latestInvitationId && item.invitationStatus === "pending" ? (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={async () => {
                    try {
                      await resendMutation.mutateAsync(item.latestInvitationId!);
                      setNotice(`Resent invitation to ${item.normalizedEmail}.`);
                    } catch (err) {
                      setNotice(reauth.handleMutationError(err));
                    }
                  }}
                >
                  Resend
                </Button>
              ) : null}
              {canRevoke && item.latestInvitationId && item.invitationStatus === "pending" ? (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={async () => {
                    try {
                      await revokeMutation.mutateAsync({ invitationId: item.latestInvitationId! });
                      setNotice(`Revoked pending invitation for ${item.normalizedEmail}.`);
                    } catch (err) {
                      setNotice(reauth.handleMutationError(err));
                    }
                  }}
                >
                  Revoke
                </Button>
              ) : null}
              {canInvite &&
              (item.membershipStatus === "active" || item.membershipStatus === "suspended") ? (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={async () => {
                    const nextStatus = item.membershipStatus === "active" ? "suspended" : "active";
                    try {
                      await toggleStatusMutation.mutateAsync({
                        tenantId: item.tenantId,
                        membershipId: item.tenantMembershipId,
                        status: nextStatus,
                        reason: `Client admin status set to ${nextStatus}`,
                      });
                      setNotice(
                        `Administrator ${item.normalizedEmail} membership set to ${nextStatus}.`,
                      );
                    } catch (err) {
                      setNotice(reauth.handleMutationError(err));
                    }
                  }}
                >
                  {item.membershipStatus === "active" ? "Suspend" : "Reactivate"}
                </Button>
              ) : null}
            </div>
          );
        },
      },
    ],
    [canInvite, canResend, canRevoke, reauth, resendMutation, revokeMutation, toggleStatusMutation],
  );

  return (
    <PermissionGuard permission="platform.tenant_admins.read">
      <div className="space-y-5">
        <PageHeader
          eyebrow="Customer Management · Directory"
          title="Client Administrators"
          description="Cross-organization directory of client owners and tenant administrators. No client passwords or ERP business documents are exposed."
          testId="client-admins-heading"
          actions={
            canInvite ? (
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  const firstOrg = orgsQuery.data?.items[0]?.tenantId ?? "";
                  setSelectedTenantId(tenantFilter || firstOrg);
                  setDrawerErr(null);
                  setInviteOpen(true);
                }}
                data-testid="invite-client-admin-btn"
              >
                <UserPlus className="size-3.5" />
                Invite Client Administrator
              </Button>
            ) : null
          }
        />

        {notice ? <Alert variant="info">{notice}</Alert> : null}

        <FilterBar
          hasActiveFilters={Boolean(
            search || tenantFilter || invitationFilter !== "all" || membershipFilter !== "all",
          )}
          onReset={() => {
            setSearch("");
            setTenantFilter("");
            setInvitationFilter("all");
            setMembershipFilter("all");
            setPage(1);
          }}
          onRefresh={() => void adminsQuery.refetch()}
          isRefreshing={adminsQuery.isFetching}
        >
          <SearchInput
            value={search}
            onChange={(v) => {
              setSearch(v);
              setPage(1);
            }}
            placeholder="Search admin name, email, or organization..."
            className="w-full sm:w-64"
          />
          <select
            aria-label="Filter by organization"
            value={tenantFilter}
            onChange={(e) => {
              setTenantFilter(e.target.value);
              setPage(1);
            }}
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
            aria-label="Filter by invitation status"
            value={invitationFilter}
            onChange={(e) => {
              setInvitationFilter(e.target.value);
              setPage(1);
            }}
            className="h-9 rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] px-2.5 text-xs"
          >
            <option value="all">All Invitations</option>
            <option value="pending">Pending</option>
            <option value="accepted">Accepted</option>
            <option value="revoked">Revoked</option>
            <option value="expired">Expired</option>
          </select>
          <select
            aria-label="Filter by membership status"
            value={membershipFilter}
            onChange={(e) => {
              setMembershipFilter(e.target.value);
              setPage(1);
            }}
            className="h-9 rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] px-2.5 text-xs"
          >
            <option value="all">All Membership States</option>
            <option value="active">Active</option>
            <option value="invited">Invited</option>
            <option value="suspended">Suspended</option>
          </select>
        </FilterBar>

        {adminsQuery.error ? (
          <ErrorState
            title="Unable to Load Client Administrators"
            message={formatApiErrorMessage(adminsQuery.error, "Directory query failed.")}
          />
        ) : adminsQuery.isLoading ? (
          <LoadingSkeleton rows={6} />
        ) : (
          <Card>
            <CardContent className="p-0">
              <DataTable
                data={adminsQuery.data?.items ?? []}
                columns={columns}
                stickyHeader
                emptyContent={
                  <div className="p-6">
                    <EmptyState
                      title="No administrators matched"
                      description="Clear search or status filters to inspect client administrators."
                    />
                  </div>
                }
              />
            </CardContent>
          </Card>
        )}

        {adminsQuery.data ? (
          <Pagination
            page={adminsQuery.data.page}
            totalPages={adminsQuery.data.totalPages}
            total={adminsQuery.data.total}
            pageSize={adminsQuery.data.pageSize}
            onPageChange={setPage}
          />
        ) : null}

        <FormDrawer
          open={inviteOpen}
          onOpenChange={setInviteOpen}
          title="Invite Client Administrator"
          description="Sends an email activation invitation scoped to the chosen organization and company."
          footer={
            <>
              <Button type="button" variant="secondary" onClick={() => setInviteOpen(false)}>
                Cancel
              </Button>
              <Button
                type="button"
                disabled={
                  inviteMutation.isPending ||
                  !selectedTenantId ||
                  !effectiveCompanyId ||
                  !fullName ||
                  !email
                }
                onClick={() => void submitInvite()}
              >
                {inviteMutation.isPending ? "Sending..." : "Send Invitation"}
              </Button>
            </>
          }
        >
          <div className="space-y-4">
            {drawerErr ? <Alert variant="danger">{drawerErr}</Alert> : null}
            <div className="space-y-1.5">
              <Label htmlFor="ca-org-sel">Organization</Label>
              <select
                id="ca-org-sel"
                value={selectedTenantId}
                onChange={(e) => {
                  setSelectedTenantId(e.target.value);
                  setCompanyId("");
                }}
                className="flex h-9 w-full rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] px-3 text-sm"
              >
                {(orgsQuery.data?.items ?? []).map((o) => (
                  <option key={o.tenantId} value={o.tenantId}>
                    {o.displayName} ({o.tenantCode})
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ca-co-sel">Company</Label>
              <select
                id="ca-co-sel"
                value={effectiveCompanyId}
                onChange={(e) => setCompanyId(e.target.value)}
                className="flex h-9 w-full rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] px-3 text-sm"
              >
                {companies.map((c) => (
                  <option key={c.companyId} value={c.companyId}>
                    {c.displayName} ({c.companyCode})
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ca-name">Full Name</Label>
              <Input id="ca-name" value={fullName} onChange={(e) => setFullName(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ca-email">Official Email</Label>
              <Input
                id="ca-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="ca-emp">Employee Code</Label>
                <Input
                  id="ca-emp"
                  value={employeeCode}
                  onChange={(e) => setEmployeeCode(e.target.value.toUpperCase())}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ca-role">Role</Label>
                <select
                  id="ca-role"
                  value={role}
                  onChange={(e) => setRole(e.target.value as "OWNER" | "ADMIN")}
                  className="flex h-9 w-full rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] px-3 text-sm"
                >
                  <option value="ADMIN">Tenant Administrator</option>
                  <option value="OWNER">Tenant Owner</option>
                </select>
              </div>
            </div>
          </div>
        </FormDrawer>
      </div>
    </PermissionGuard>
  );
}
