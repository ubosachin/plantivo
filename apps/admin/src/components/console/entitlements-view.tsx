"use client";

import type { EntitlementOverviewItem } from "@plantivo/contracts";
import {
  Alert,
  Button,
  Card,
  CardContent,
  DataTable,
  EmptyState,
  ErrorState,
  FormDrawer,
  Input,
  Label,
  LoadingSkeleton,
  PageHeader,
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
  useEntitlementMutations,
  useEntitlementsList,
  useModulesCatalog,
  useOrganizations,
} from "../../hooks/use-platform-console";
import { PermissionGuard } from "../layout/permission-guard";
import { useReauthDialog } from "../layout/reauth-context";

export function EntitlementsView() {
  const reauth = useReauthDialog();
  const { data: me } = usePlatformAuth();
  const canManage = hasPermission(me, "platform.entitlements.manage");

  const entQuery = useEntitlementsList();
  const orgsQuery = useOrganizations({ page: 1, pageSize: 100 });
  const modsQuery = useModulesCatalog();
  const { upsertMutation, revokeMutation } = useEntitlementMutations();

  const [drawerOpen, setDrawerOpen] = React.useState(false);
  const [tenantId, setTenantId] = React.useState("");
  const [moduleId, setModuleId] = React.useState("");
  const [entitlementType, setEntitlementType] = React.useState<"ENABLE" | "DISABLE">("ENABLE");
  const [enableDeps, setEnableDeps] = React.useState(true);
  const [reason, setReason] = React.useState("");
  const [drawerErr, setDrawerErr] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  async function submitOverride() {
    setDrawerErr(null);
    try {
      await upsertMutation.mutateAsync({
        tenantId,
        body: {
          moduleId,
          entitlementType,
          reason,
          enableMissingDependencies: enableDeps,
        },
      });
      setDrawerOpen(false);
      setNotice("Module entitlement override applied and audited.");
    } catch (err) {
      setDrawerErr(reauth.handleMutationError(err, () => void submitOverride()));
    }
  }

  const columns = React.useMemo<ColumnDef<EntitlementOverviewItem>[]>(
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
      {
        accessorKey: "moduleName",
        header: "Module",
        cell: ({ row }) => (
          <span>
            {row.original.moduleName}{" "}
            <span className="font-mono text-xs text-[var(--plantivo-text-secondary)]">
              ({row.original.moduleCode})
            </span>
          </span>
        ),
      },
      {
        accessorKey: "entitlementType",
        header: "Override",
        cell: ({ row }) => <StatusBadge status={row.original.entitlementType} />,
      },
      {
        accessorKey: "effectiveUntil",
        header: "Expires",
        cell: ({ row }) => formatDisplayDate(row.original.effectiveUntil),
      },
      { accessorKey: "reason", header: "Audit Reason" },
      {
        id: "actions",
        header: "Actions",
        cell: ({ row }) =>
          canManage ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={async () => {
                try {
                  await revokeMutation.mutateAsync({
                    tenantId: row.original.tenantId,
                    entitlementId: row.original.entitlementId,
                    reason: "Restored default plan licensing",
                  });
                  setNotice(`Restored plan default for ${row.original.moduleCode}.`);
                } catch (err) {
                  setNotice(reauth.handleMutationError(err));
                }
              }}
            >
              Restore Default
            </Button>
          ) : null,
      },
    ],
    [canManage, reauth, revokeMutation],
  );

  return (
    <PermissionGuard permission="platform.modules.read">
      <div className="space-y-5">
        <PageHeader
          eyebrow="Commercial · Add-on & Restrictions"
          title="Tenant Module Entitlements"
          description="Deterministic tenant-level ENABLE / DISABLE overrides layered on top of contractual subscription plans."
          testId="entitlements-heading"
          actions={
            canManage ? (
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  setTenantId(orgsQuery.data?.items[0]?.tenantId ?? "");
                  const nonCore = (modsQuery.data ?? []).find((m) => !m.isCore);
                  setModuleId(nonCore?.moduleId ?? "");
                  setReason("");
                  setDrawerErr(null);
                  setDrawerOpen(true);
                }}
              >
                <Plus className="size-3.5" />
                Add Entitlement Override
              </Button>
            ) : null
          }
        />

        {notice ? <Alert variant="info">{notice}</Alert> : null}

        {entQuery.error ? (
          <ErrorState
            title="Unable to Load Entitlements"
            message={formatApiErrorMessage(entQuery.error, "Entitlements query failed.")}
          />
        ) : entQuery.isLoading ? (
          <LoadingSkeleton rows={6} />
        ) : (
          <Card>
            <CardContent className="p-0">
              <DataTable
                data={entQuery.data ?? []}
                columns={columns}
                stickyHeader
                emptyContent={
                  <div className="p-6">
                    <EmptyState
                      title="No entitlement overrides"
                      description="All tenants are using baseline plan module entitlements."
                    />
                  </div>
                }
              />
            </CardContent>
          </Card>
        )}

        <FormDrawer
          open={drawerOpen}
          onOpenChange={setDrawerOpen}
          title="Create Tenant Module Override"
          description="Enforces CORE protection and module dependency validation."
          footer={
            <>
              <Button type="button" variant="secondary" onClick={() => setDrawerOpen(false)}>
                Cancel
              </Button>
              <Button
                type="button"
                disabled={
                  upsertMutation.isPending || !tenantId || !moduleId || reason.trim().length < 5
                }
                onClick={() => void submitOverride()}
              >
                {upsertMutation.isPending ? "Saving..." : "Apply Override"}
              </Button>
            </>
          }
        >
          <div className="space-y-4">
            {drawerErr ? <Alert variant="danger">{drawerErr}</Alert> : null}
            <div className="space-y-1.5">
              <Label htmlFor="ent-org-sel">Organization</Label>
              <select
                id="ent-org-sel"
                value={tenantId}
                onChange={(e) => setTenantId(e.target.value)}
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
              <Label htmlFor="ent-mod-sel">Module</Label>
              <select
                id="ent-mod-sel"
                value={moduleId}
                onChange={(e) => setModuleId(e.target.value)}
                className="flex h-9 w-full rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] px-3 text-sm"
              >
                {(modsQuery.data ?? [])
                  .filter((m) => !m.isCore)
                  .map((m) => (
                    <option key={m.moduleId} value={m.moduleId}>
                      {m.name} ({m.moduleCode})
                    </option>
                  ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ent-action-sel">Override Action</Label>
              <select
                id="ent-action-sel"
                value={entitlementType}
                onChange={(e) => setEntitlementType(e.target.value as "ENABLE" | "DISABLE")}
                className="flex h-9 w-full rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] px-3 text-sm"
              >
                <option value="ENABLE">ENABLE Add-on</option>
                <option value="DISABLE">DISABLE Module</option>
              </select>
            </div>
            <label className="flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={enableDeps}
                onChange={(e) => setEnableDeps(e.target.checked)}
              />
              <span>Auto-enable missing dependency modules when granting override</span>
            </label>
            <div className="space-y-1.5">
              <Label htmlFor="ent-reason-input">Audit Reason</Label>
              <Input
                id="ent-reason-input"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Commercial add-on or temporary scope restriction"
              />
            </div>
          </div>
        </FormDrawer>
      </div>
    </PermissionGuard>
  );
}
