"use client";

import type {
  ClientAdministratorItem,
  DomainRegistryItem,
  TenantCompanyMetadataItem,
  TenantEffectiveModuleItem,
  UsageOverviewItem,
} from "@plantivo/contracts";
import {
  ActivityFeed,
  Alert,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ConfirmDialog,
  DataTable,
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  OrganizationLogo,
  PageHeader,
  ProgressBar,
  StatCard,
  StatusBadge,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Timeline,
  formatBytes,
  formatDisplayDate,
  formatDisplayDateTime,
} from "@plantivo/ui";
import type { ColumnDef } from "@tanstack/react-table";
import {
  Archive,
  Building2,
  CreditCard,
  Edit3,
  Globe,
  PauseCircle,
  PlayCircle,
  Plus,
  RefreshCw,
  ShieldCheck,
  UserPlus,
  Users,
} from "lucide-react";
import { useRouter } from "next/navigation";
import * as React from "react";

import { usePlatformAuth } from "../../hooks/use-platform-auth";
import {
  formatApiErrorMessage,
  hasPermission,
  useClientAdminMutations,
  useDomainMutations,
  useEntitlementMutations,
  useOrganizationDetail,
  useTenantLifecycleActions,
} from "../../hooks/use-platform-console";
import { useReauthDialog } from "../layout/reauth-context";

import {
  AssignSubscriptionDrawer,
  EditUsageLimitDrawer,
  InviteAdminDrawer,
  ModuleOverrideDrawer,
  RegisterDomainDrawer,
} from "./organization-detail-drawers";

export function OrganizationDetailView({ tenantId }: { tenantId: string }) {
  const router = useRouter();
  const reauth = useReauthDialog();
  const { data: me } = usePlatformAuth();

  const detailQuery = useOrganizationDetail(tenantId);
  const { suspendMutation, reactivateMutation, archiveMutation } =
    useTenantLifecycleActions(tenantId);
  const { resendMutation, revokeMutation, toggleStatusMutation } = useClientAdminMutations();
  const { revokeMutation: revokeEntitlementMutation } = useEntitlementMutations();
  const { setPrimaryMutation, removeMutation } = useDomainMutations();

  const [lifecycleModal, setLifecycleModal] = React.useState<
    "suspend" | "reactivate" | "archive" | null
  >(null);
  const [lifecycleError, setLifecycleError] = React.useState<string | null>(null);
  const [inviteOpen, setInviteOpen] = React.useState(false);
  const [assignSubOpen, setAssignSubOpen] = React.useState(false);
  const [overrideTarget, setOverrideTarget] = React.useState<TenantEffectiveModuleItem | null>(
    null,
  );
  const [limitTarget, setLimitTarget] = React.useState<UsageOverviewItem | null>(null);
  const [domainOpen, setDomainOpen] = React.useState(false);
  const [actionNotice, setActionNotice] = React.useState<string | null>(null);

  const canUpdate = hasPermission(me, "platform.tenants.update");
  const canSuspend = hasPermission(me, "platform.tenants.suspend");
  const canReactivate = hasPermission(me, "platform.tenants.reactivate");
  const canArchive = hasPermission(me, "platform.tenants.archive");
  const canInviteAdmin = hasPermission(me, "platform.tenant_admins.invite");
  const canResendAdmin = hasPermission(me, "platform.tenant_admins.resend");
  const canRevokeAdmin = hasPermission(me, "platform.tenant_admins.revoke");
  const canAssignSub = hasPermission(me, "platform.subscriptions.assign");
  const canManageEnt = hasPermission(me, "platform.entitlements.manage");
  const canManageUsage = hasPermission(me, "platform.usage.manage");
  const canManageDomains = hasPermission(me, "platform.domains.manage");

  const companyCols = React.useMemo<ColumnDef<TenantCompanyMetadataItem>[]>(
    () => [
      { accessorKey: "displayName", header: "Company Name" },
      { accessorKey: "companyCode", header: "Code" },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => <StatusBadge status={row.original.status} />,
      },
      { accessorKey: "branchCount", header: "Branches" },
      { accessorKey: "plantCount", header: "Plants" },
      { accessorKey: "warehouseCount", header: "Warehouses" },
      { accessorKey: "activeMembershipCount", header: "Active Memberships" },
    ],
    [],
  );

  const adminCols = React.useMemo<ColumnDef<ClientAdministratorItem>[]>(
    () => [
      { accessorKey: "displayName", header: "Name" },
      { accessorKey: "normalizedEmail", header: "Email" },
      { accessorKey: "membershipType", header: "Role" },
      {
        accessorKey: "membershipStatus",
        header: "Membership",
        cell: ({ row }) => <StatusBadge status={row.original.membershipStatus} />,
      },
      {
        accessorKey: "invitationStatus",
        header: "Invitation",
        cell: ({ row }) => <StatusBadge status={row.original.invitationStatus} />,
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
              {canResendAdmin && item.latestInvitationId && item.invitationStatus === "pending" ? (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={async () => {
                    try {
                      await resendMutation.mutateAsync(item.latestInvitationId!);
                      setActionNotice(`Resent invitation to ${item.normalizedEmail}.`);
                    } catch (err) {
                      setActionNotice(reauth.handleMutationError(err));
                    }
                  }}
                >
                  Resend
                </Button>
              ) : null}
              {canRevokeAdmin && item.latestInvitationId && item.invitationStatus === "pending" ? (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={async () => {
                    try {
                      await revokeMutation.mutateAsync({ invitationId: item.latestInvitationId! });
                      setActionNotice(`Revoked pending invitation for ${item.normalizedEmail}.`);
                    } catch (err) {
                      setActionNotice(reauth.handleMutationError(err));
                    }
                  }}
                >
                  Revoke
                </Button>
              ) : null}
              {canInviteAdmin &&
              (item.membershipStatus === "active" || item.membershipStatus === "suspended") ? (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={async () => {
                    const nextStatus = item.membershipStatus === "active" ? "suspended" : "active";
                    try {
                      await toggleStatusMutation.mutateAsync({
                        tenantId,
                        membershipId: item.tenantMembershipId,
                        status: nextStatus,
                        reason: `Console admin status update (${nextStatus})`,
                      });
                      setActionNotice(
                        `Administrator ${item.normalizedEmail} membership is now ${nextStatus}.`,
                      );
                    } catch (err) {
                      setActionNotice(reauth.handleMutationError(err));
                    }
                  }}
                >
                  {item.membershipStatus === "active" ? "Suspend" : "Activate"}
                </Button>
              ) : null}
            </div>
          );
        },
      },
    ],
    [
      canInviteAdmin,
      canResendAdmin,
      canRevokeAdmin,
      reauth,
      resendMutation,
      revokeMutation,
      tenantId,
      toggleStatusMutation,
    ],
  );

  const moduleCols = React.useMemo<ColumnDef<TenantEffectiveModuleItem>[]>(
    () => [
      { accessorKey: "moduleCode", header: "Code" },
      { accessorKey: "moduleName", header: "Module" },
      {
        accessorKey: "implementationState",
        header: "Implementation",
        cell: ({ row }) => <StatusBadge status={row.original.implementationState} />,
      },
      {
        accessorKey: "includedInPlan",
        header: "Plan Default",
        cell: ({ row }) => (row.original.includedInPlan ? "Included" : "Add-on Only"),
      },
      {
        accessorKey: "overrideType",
        header: "Override",
        cell: ({ row }) =>
          row.original.overrideType ? <StatusBadge status={row.original.overrideType} /> : "None",
      },
      {
        accessorKey: "effectiveAllowed",
        header: "Effective Access",
        cell: ({ row }) => (
          <StatusBadge
            status={row.original.effectiveAllowed ? "ENABLED" : "DISABLED"}
            label={row.original.effectiveAllowed ? "Allowed" : "Restricted"}
          />
        ),
      },
      {
        id: "actions",
        header: "Actions",
        cell: ({ row }) => (
          <div className="flex gap-1.5">
            {canManageEnt && !row.original.isCore ? (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => setOverrideTarget(row.original)}
              >
                Override
              </Button>
            ) : null}
            {canManageEnt && row.original.overrideId ? (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={async () => {
                  try {
                    await revokeEntitlementMutation.mutateAsync({
                      tenantId,
                      entitlementId: row.original.overrideId!,
                      reason: "Restored contractual plan default via Console",
                    });
                    setActionNotice(`Restored plan default for ${row.original.moduleCode}.`);
                  } catch (err) {
                    setActionNotice(reauth.handleMutationError(err));
                  }
                }}
              >
                Clear
              </Button>
            ) : null}
          </div>
        ),
      },
    ],
    [canManageEnt, reauth, revokeEntitlementMutation, tenantId],
  );

  const usageCols = React.useMemo<ColumnDef<UsageOverviewItem>[]>(
    () => [
      { accessorKey: "resourceType", header: "Resource" },
      {
        accessorKey: "currentUsage",
        header: "Current Usage",
        cell: ({ row }) =>
          row.original.resourceType === "STORAGE_BYTES"
            ? formatBytes(row.original.currentUsage)
            : (row.original.currentUsage ?? "Unavailable"),
      },
      {
        accessorKey: "limitValue",
        header: "Effective Limit",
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
          canManageUsage ? (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => setLimitTarget(row.original)}
            >
              Adjust Limit
            </Button>
          ) : null,
      },
    ],
    [canManageUsage],
  );

  const domainCols = React.useMemo<ColumnDef<DomainRegistryItem>[]>(
    () => [
      {
        accessorKey: "hostname",
        header: "Hostname",
        cell: ({ row }) => <span className="font-mono text-xs">{row.original.hostname}</span>,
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
        id: "actions",
        header: "Actions",
        cell: ({ row }) => (
          <div className="flex gap-1.5">
            {canManageDomains &&
            row.original.verificationStatus === "VERIFIED" &&
            !row.original.isPrimary ? (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={async () => {
                  try {
                    await setPrimaryMutation.mutateAsync({
                      tenantId,
                      domainId: row.original.domainId,
                    });
                    setActionNotice(`Set ${row.original.hostname} as primary domain.`);
                  } catch (err) {
                    setActionNotice(reauth.handleMutationError(err));
                  }
                }}
              >
                Set Primary
              </Button>
            ) : null}
            {canManageDomains &&
            !row.original.isPrimary &&
            row.original.verificationStatus !== "VERIFIED" ? (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={async () => {
                  try {
                    await removeMutation.mutateAsync({
                      tenantId,
                      domainId: row.original.domainId,
                    });
                    setActionNotice(`Removed unverified domain ${row.original.hostname}.`);
                  } catch (err) {
                    setActionNotice(reauth.handleMutationError(err));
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
    [canManageDomains, reauth, removeMutation, setPrimaryMutation, tenantId],
  );

  if (detailQuery.isLoading) {
    return <LoadingSkeleton rows={6} variant="cards" />;
  }

  if (detailQuery.error || !detailQuery.data) {
    return (
      <ErrorState
        title="Unable to Load Organization Detail"
        message={formatApiErrorMessage(
          detailQuery.error,
          "Organization record could not be loaded.",
        )}
        onRetry={() => void detailQuery.refetch()}
      />
    );
  }

  const detail = detailQuery.data;
  const org = detail.organization;

  async function handleLifecycleConfirm(payload: {
    reason: string;
    referenceCode?: string | undefined;
    confirmedText?: string | undefined;
  }) {
    setLifecycleError(null);
    try {
      if (lifecycleModal === "suspend") {
        await suspendMutation.mutateAsync({
          confirmOrganizationName: payload.confirmedText ?? "",
          reason: payload.reason,
          ...(payload.referenceCode ? { referenceCode: payload.referenceCode } : {}),
          expectedVersion: org.version,
        });
      } else if (lifecycleModal === "reactivate") {
        await reactivateMutation.mutateAsync({
          reason: payload.reason,
          targetStatus: "ACTIVE",
          expectedVersion: org.version,
        });
      } else if (lifecycleModal === "archive") {
        await archiveMutation.mutateAsync({
          confirmOrganizationName: payload.confirmedText ?? "",
          reason: payload.reason,
          expectedVersion: org.version,
        });
      }
      setLifecycleModal(null);
      setActionNotice(`Organization lifecycle transitioned successfully.`);
    } catch (err) {
      setLifecycleError(
        reauth.handleMutationError(err, () => void handleLifecycleConfirm(payload)),
      );
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={`Tenant Workspace · ${org.tenantCode}`}
        title={org.displayName}
        description={`${org.industry} · Created ${formatDisplayDate(org.createdAt)} · Version v${org.version}`}
        testId="org-detail-heading"
        badge={
          <div className="flex flex-wrap items-center gap-2">
            <OrganizationLogo
              name={org.displayName}
              primaryColor={detail.branding.primaryColor}
              accentColor={detail.branding.accentColor}
              size="sm"
            />
            <StatusBadge status={org.status} />
            {org.subscriptionStatus ? <StatusBadge status={org.subscriptionStatus} /> : null}
          </div>
        }
        actions={
          <>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => void detailQuery.refetch()}
            >
              <RefreshCw className="size-3.5" />
              Refresh
            </Button>
            {canUpdate ? (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => router.push(`/organizations/${tenantId}/edit`)}
                data-testid="org-detail-edit-btn"
              >
                <Edit3 className="size-3.5" />
                Edit Metadata
              </Button>
            ) : null}
            {canSuspend && (org.status === "ACTIVE" || org.status === "TRIAL") ? (
              <Button
                type="button"
                variant="danger"
                size="sm"
                onClick={() => {
                  setLifecycleError(null);
                  setLifecycleModal("suspend");
                }}
                data-testid="org-suspend-btn"
              >
                <PauseCircle className="size-3.5" />
                Suspend
              </Button>
            ) : null}
            {canReactivate && org.status === "SUSPENDED" ? (
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  setLifecycleError(null);
                  setLifecycleModal("reactivate");
                }}
                data-testid="org-reactivate-btn"
              >
                <PlayCircle className="size-3.5" />
                Reactivate
              </Button>
            ) : null}
            {canArchive && org.status !== "ARCHIVED" ? (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => {
                  setLifecycleError(null);
                  setLifecycleModal("archive");
                }}
                data-testid="org-archive-btn"
              >
                <Archive className="size-3.5" />
                Archive
              </Button>
            ) : null}
          </>
        }
      />

      {actionNotice ? <Alert variant="info">{actionNotice}</Alert> : null}

      {org.status === "SUSPENDED" ? (
        <Alert variant="danger">
          Workspace is currently SUSPENDED ({org.suspensionReason ?? "No reason recorded"}). All
          tenant business logins are blocked while customer records remain safely preserved.
        </Alert>
      ) : null}

      <Tabs defaultValue="overview" className="w-full">
        <TabsList className="flex h-auto flex-wrap justify-start">
          <TabsTrigger value="overview">1. Overview</TabsTrigger>
          <TabsTrigger value="companies">2. Companies ({detail.companies.length})</TabsTrigger>
          <TabsTrigger value="administrators">3. Administrators</TabsTrigger>
          <TabsTrigger value="subscription">4. Subscription</TabsTrigger>
          <TabsTrigger value="modules">5. Modules</TabsTrigger>
          <TabsTrigger value="usage">6. Usage & Limits</TabsTrigger>
          <TabsTrigger value="domains">7. Domains</TabsTrigger>
          <TabsTrigger value="branding">8. Branding</TabsTrigger>
          <TabsTrigger value="security">9. Security Summary</TabsTrigger>
          <TabsTrigger value="activity">10. Activity History</TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="space-y-4">
          <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard
              label="Legal Companies"
              value={org.companyCount}
              icon={<Building2 className="size-4" />}
            />
            <StatCard
              label="Manufacturing Plants"
              value={org.plantCount}
              icon={<Building2 className="size-4" />}
            />
            <StatCard
              label="Active Memberships"
              value={org.activeMemberships}
              icon={<Users className="size-4" />}
            />
            <StatCard
              label="Storage Consumed"
              value={formatBytes(org.storageUsedBytes)}
              description={
                org.storageLimitBytes ? `of ${formatBytes(org.storageLimitBytes)}` : "Unlimited"
              }
              icon={<CreditCard className="size-4" />}
            />
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Organization Profile & Contacts</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-xs">
                <p>
                  <span className="text-[var(--plantivo-text-secondary)]">Legal Name:</span>{" "}
                  {org.legalName ?? "Not specified"}
                </p>
                <p>
                  <span className="text-[var(--plantivo-text-secondary)]">Primary Domain:</span>{" "}
                  <span className="font-mono">{org.primaryDomain ?? "None"}</span>
                </p>
                <p>
                  <span className="text-[var(--plantivo-text-secondary)]">
                    Timezone / Currency / Locale:
                  </span>{" "}
                  {org.defaultTimezone} · {org.defaultCurrency} · {org.defaultLanguage}
                </p>
                <p>
                  <span className="text-[var(--plantivo-text-secondary)]">Contact Email:</span>{" "}
                  {org.primaryContactEmail ?? "—"}
                </p>
                <p>
                  <span className="text-[var(--plantivo-text-secondary)]">Contact Phone:</span>{" "}
                  {org.primaryContactPhone ?? "—"}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>Lifecycle Status History</CardTitle>
              </CardHeader>
              <CardContent>
                <Timeline
                  items={detail.statusHistory.map((h) => ({
                    id: h.id,
                    title: `${h.previousStatus} → ${h.newStatus}`,
                    status: h.newStatus,
                    actor: h.actorEmail ?? h.actorName,
                    reason: h.reason,
                    timestamp: h.createdAt,
                  }))}
                />
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="companies">
          <Card>
            <CardHeader>
              <CardTitle>Company Structural Metadata</CardTitle>
              <CardDescription>
                Read-only structural summary via restricted database metadata procedure. Operational
                ERP business documents remain isolated.
              </CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              <DataTable
                data={detail.companies}
                columns={companyCols}
                emptyContent={
                  <div className="p-6">
                    <EmptyState
                      title="No companies"
                      description="No companies recorded under this tenant."
                    />
                  </div>
                }
              />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="administrators">
          <Card>
            <CardHeader className="flex-row items-center justify-between space-y-0">
              <div>
                <CardTitle>Tenant Administrators</CardTitle>
                <CardDescription>
                  Manage client owner/admin onboarding invitations and membership lifecycle.
                </CardDescription>
              </div>
              {canInviteAdmin ? (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => setInviteOpen(true)}
                  data-testid="org-invite-admin-btn"
                >
                  <UserPlus className="size-3.5" />
                  Invite Administrator
                </Button>
              ) : null}
            </CardHeader>
            <CardContent className="p-0">
              <DataTable
                data={detail.administrators}
                columns={adminCols}
                emptyContent={
                  <div className="p-6">
                    <EmptyState
                      title="Restricted or empty"
                      description="No client administrator accounts visible for your role."
                    />
                  </div>
                }
              />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="subscription">
          <Card>
            <CardHeader className="flex-row items-center justify-between space-y-0">
              <div>
                <CardTitle>Subscription Assignment</CardTitle>
                <CardDescription>
                  Versioned subscription status and entitlement period dates.
                </CardDescription>
              </div>
              {canAssignSub ? (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => setAssignSubOpen(true)}
                  data-testid="org-assign-plan-btn"
                >
                  Change Plan Version
                </Button>
              ) : null}
            </CardHeader>
            <CardContent className="space-y-2 text-xs">
              {detail.subscription ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  <p>
                    Plan: <strong>{detail.subscription.planName}</strong> (v
                    {detail.subscription.planVersion})
                  </p>
                  <p>
                    Status: <StatusBadge status={detail.subscription.subscriptionStatus} />
                  </p>
                  <p>Billing Cycle: {detail.subscription.billingCycle}</p>
                  <p>
                    Current Period End: {formatDisplayDate(detail.subscription.currentPeriodEnd)}
                  </p>
                  <p>Trial Ends: {formatDisplayDate(detail.subscription.trialEndsAt)}</p>
                  <p>
                    Grace Period Ends: {formatDisplayDate(detail.subscription.gracePeriodEndsAt)}
                  </p>
                </div>
              ) : (
                <EmptyState
                  title="No subscription assigned"
                  description="Assign an active plan version to enable customer modules."
                />
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="modules">
          <Card>
            <CardHeader>
              <CardTitle>Effective Module Licensing</CardTitle>
              <CardDescription>
                CORE cannot be disabled; add-on overrides enforce dependency checks before
                activation.
              </CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              <DataTable data={detail.modules} columns={moduleCols} stickyHeader />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="usage">
          <Card>
            <CardHeader>
              <CardTitle>Usage & Resource Quotas</CardTitle>
              <CardDescription>
                Custom tenant overrides or plan defaults; modifying limits preserves existing tenant
                records.
              </CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              <DataTable data={detail.usage} columns={usageCols} />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="domains">
          <Card>
            <CardHeader className="flex-row items-center justify-between space-y-0">
              <div>
                <CardTitle>Workspace Domains</CardTitle>
                <CardDescription>
                  Verified subdomains and pending custom hostname registrations.
                </CardDescription>
              </div>
              {canManageDomains ? (
                <Button type="button" size="sm" onClick={() => setDomainOpen(true)}>
                  <Globe className="size-3.5" />
                  <Plus className="size-3.5" />
                  Register Domain
                </Button>
              ) : null}
            </CardHeader>
            <CardContent className="p-0">
              <DataTable data={detail.domains} columns={domainCols} />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="branding">
          <Card>
            <CardHeader>
              <CardTitle>White-Label Branding Preview (Read-Only)</CardTitle>
              <CardDescription>
                Sanitized tenant visual identity configuration fallback-protected against arbitrary
                scripts.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4 sm:flex-row sm:items-center">
              <OrganizationLogo
                name={detail.branding.displayName}
                primaryColor={detail.branding.primaryColor}
                accentColor={detail.branding.accentColor}
                size="lg"
              />
              <div className="space-y-1.5 text-xs">
                <p className="text-sm font-semibold">{detail.branding.displayName}</p>
                <p>{detail.branding.tagline}</p>
                <div className="flex flex-wrap gap-3 pt-1">
                  <span>
                    Primary: <code>{detail.branding.primaryColor}</code>
                  </span>
                  <span>
                    Secondary: <code>{detail.branding.secondaryColor}</code>
                  </span>
                  <span>
                    Accent: <code>{detail.branding.accentColor}</code>
                  </span>
                </div>
                <p className="text-[var(--plantivo-text-secondary)]">
                  Support Email: {detail.branding.supportEmail ?? "Platform fallback"}
                </p>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="security" className="space-y-4">
          <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard
              label="Active ERP Sessions"
              value={detail.securitySummary.activeSessionsCount}
              icon={<ShieldCheck className="size-4" />}
            />
            <StatCard
              label="Admin MFA Enrolled"
              value={`${detail.securitySummary.mfaEnabledAdminsCount} / ${detail.securitySummary.totalAdminsCount}`}
              icon={<ShieldCheck className="size-4" />}
            />
            <StatCard
              label="Failed Logins (24h)"
              value={detail.securitySummary.failedLoginsLast24h}
              icon={<ShieldCheck className="size-4" />}
            />
            <StatCard
              label="Pending Invites"
              value={detail.securitySummary.pendingInvitationsCount}
              icon={<Users className="size-4" />}
            />
          </div>
          <Card>
            <CardHeader>
              <CardTitle>Sanitized Tenant Security Events</CardTitle>
            </CardHeader>
            <CardContent>
              <Timeline
                items={detail.securitySummary.recentEvents.map((e) => ({
                  id: e.id,
                  title: e.eventType.replace(/_/g, " "),
                  status: e.severity,
                  subtitle: `Request ${e.requestId}`,
                  timestamp: e.createdAt,
                }))}
              />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="activity">
          <ActivityFeed
            title="Platform Administrative Activity for Organization"
            items={detail.recentActivity.map((a) => ({
              id: a.id,
              title: a.eventType.replace(/_/g, " "),
              subtitle: `${a.entityType} (${formatDisplayDateTime(a.createdAt)})`,
              status: a.outcome,
              actor: a.actorEmail ?? a.actorType,
              reason: a.reason,
              timestamp: a.createdAt,
            }))}
          />
        </TabsContent>
      </Tabs>

      {/* Lifecycle Confirmation Dialog */}
      <ConfirmDialog
        open={lifecycleModal !== null}
        onOpenChange={(o) => !o && setLifecycleModal(null)}
        title={
          lifecycleModal === "suspend"
            ? `Suspend ${org.displayName}?`
            : lifecycleModal === "archive"
              ? `Archive ${org.displayName}?`
              : `Reactivate ${org.displayName}?`
        }
        description={
          lifecycleModal === "suspend"
            ? "Suspending restricts tenant ERP logins and revokes active tenant sessions while preserving all business records and unrelated tenant memberships."
            : lifecycleModal === "archive"
              ? "Archiving transitions the organization permanently out of normal access while preserving historical audit records."
              : "Restores workspace eligibility while continuing to enforce contractual subscription status."
        }
        confirmLabel={
          lifecycleModal === "suspend"
            ? "Confirm Suspension"
            : lifecycleModal === "archive"
              ? "Confirm Archival"
              : "Confirm Reactivation"
        }
        confirmVariant={
          lifecycleModal === "suspend" || lifecycleModal === "archive" ? "danger" : "primary"
        }
        expectedText={
          lifecycleModal === "suspend" || lifecycleModal === "archive" ? org.displayName : undefined
        }
        expectedTextLabel={`Type exact organization name "${org.displayName}"`}
        requireReason
        reasonMinLength={lifecycleModal === "reactivate" ? 5 : 8}
        referenceLabel={lifecycleModal === "suspend" ? "Incident / Ticket Reference" : undefined}
        isPending={
          suspendMutation.isPending || reactivateMutation.isPending || archiveMutation.isPending
        }
        errorMessage={lifecycleError}
        onConfirm={(p) => void handleLifecycleConfirm(p)}
      />

      <InviteAdminDrawer open={inviteOpen} onOpenChange={setInviteOpen} detail={detail} />
      <AssignSubscriptionDrawer
        open={assignSubOpen}
        onOpenChange={setAssignSubOpen}
        tenantId={tenantId}
        currentPlanVersionId={detail.subscription?.planVersionId}
      />
      <ModuleOverrideDrawer
        open={overrideTarget !== null}
        onOpenChange={(o) => !o && setOverrideTarget(null)}
        tenantId={tenantId}
        moduleItem={overrideTarget}
      />
      <EditUsageLimitDrawer
        open={limitTarget !== null}
        onOpenChange={(o) => !o && setLimitTarget(null)}
        usageItem={limitTarget}
      />
      <RegisterDomainDrawer open={domainOpen} onOpenChange={setDomainOpen} tenantId={tenantId} />
    </div>
  );
}
