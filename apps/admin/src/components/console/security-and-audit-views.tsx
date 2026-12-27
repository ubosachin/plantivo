"use client";

import type {
  PlatformAuditLogItem,
  PlatformSecurityEventItem,
  PlatformSessionAdminItem,
} from "@plantivo/contracts";
import {
  Alert,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  DataTable,
  DetailPanel,
  EmptyState,
  ErrorState,
  FilterBar,
  LoadingSkeleton,
  PageHeader,
  Pagination,
  SearchInput,
  StatCard,
  StatusBadge,
  formatDisplayDateTime,
} from "@plantivo/ui";
import type { ColumnDef } from "@tanstack/react-table";
import { Download, KeyRound, Lock, ShieldAlert, ShieldCheck, Users } from "lucide-react";
import * as React from "react";

import { getPlatformApiClient, usePlatformAuth } from "../../hooks/use-platform-auth";
import {
  formatApiErrorMessage,
  hasPermission,
  useAllPlatformSessions,
  useAuditLogs,
  useOrganizations,
  usePlatformSecurityCentreEvents,
  useRevokeAdminSession,
  useSecuritySummary,
} from "../../hooks/use-platform-console";
import { PermissionGuard } from "../layout/permission-guard";
import { useReauthDialog } from "../layout/reauth-context";

export function SecurityCentreView() {
  const reauth = useReauthDialog();
  const { data: me } = usePlatformAuth();
  const canRevoke = hasPermission(me, "platform.sessions.revoke");

  const summaryQuery = useSecuritySummary();
  const sessionsQuery = useAllPlatformSessions();
  const eventsQuery = usePlatformSecurityCentreEvents({ page: 1, pageSize: 20 });
  const revokeMutation = useRevokeAdminSession();

  const [notice, setNotice] = React.useState<string | null>(null);

  const sessionCols = React.useMemo<ColumnDef<PlatformSessionAdminItem>[]>(
    () => [
      {
        accessorKey: "displayName",
        header: "Operator",
        cell: ({ row }) => (
          <div>
            <p className="font-medium">{row.original.displayName}</p>
            <p className="text-xs text-[var(--plantivo-text-secondary)]">
              {row.original.normalizedEmail}
            </p>
          </div>
        ),
      },
      {
        accessorKey: "platformRole",
        header: "Role",
        cell: ({ row }) => <StatusBadge status={row.original.platformRole} />,
      },
      { accessorKey: "deviceLabel", header: "Device" },
      { accessorKey: "networkReference", header: "Network" },
      {
        accessorKey: "status",
        header: "State",
        cell: ({ row }) => (
          <div className="flex items-center gap-1.5">
            <StatusBadge status={row.original.status} />
            {row.original.isCurrent ? <StatusBadge status="ACTIVE" label="Current" /> : null}
          </div>
        ),
      },
      {
        accessorKey: "lastActivityAt",
        header: "Last Activity",
        cell: ({ row }) => formatDisplayDateTime(row.original.lastActivityAt),
      },
      {
        id: "actions",
        header: "Actions",
        cell: ({ row }) =>
          canRevoke && row.original.status === "active" && !row.original.isCurrent ? (
            <Button
              type="button"
              size="sm"
              variant="danger"
              disabled={revokeMutation.isPending}
              onClick={async () => {
                try {
                  await revokeMutation.mutateAsync(row.original.sessionId);
                  setNotice(`Revoked Console session for ${row.original.normalizedEmail}.`);
                } catch (err) {
                  setNotice(reauth.handleMutationError(err));
                }
              }}
            >
              Force Revoke
            </Button>
          ) : (
            "—"
          ),
      },
    ],
    [canRevoke, reauth, revokeMutation],
  );

  const eventCols = React.useMemo<ColumnDef<PlatformSecurityEventItem>[]>(
    () => [
      {
        accessorKey: "createdAt",
        header: "Time",
        cell: ({ row }) => formatDisplayDateTime(row.original.createdAt),
      },
      { accessorKey: "eventType", header: "Event" },
      {
        accessorKey: "severity",
        header: "Severity",
        cell: ({ row }) => <StatusBadge status={row.original.severity} />,
      },
      {
        accessorKey: "actorEmail",
        header: "Actor",
        cell: ({ row }) => row.original.actorEmail ?? "System",
      },
      { accessorKey: "outcome", header: "Outcome" },
      {
        accessorKey: "requestId",
        header: "Request",
        cell: ({ row }) => <span className="font-mono text-xs">{row.original.requestId}</span>,
      },
    ],
    [],
  );

  const s = summaryQuery.data;

  return (
    <PermissionGuard permission="platform.security.read">
      <div className="space-y-6">
        <PageHeader
          eyebrow="Security · Platform Administration Realm"
          title="Security Centre"
          description="Monitor active Plantivo Console sessions, mandatory platform MFA coverage, authentication anomalies, and recovery activity."
          testId="security-centre-heading"
        />

        {notice ? <Alert variant="info">{notice}</Alert> : null}

        <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard
            label="Active Console Sessions"
            value={s?.activePlatformSessions ?? 0}
            icon={<KeyRound className="size-4" />}
          />
          <StatCard
            label="MFA Enrolled Staff"
            value={`${s?.mfaEnrolledStaffCount ?? 0} / ${s?.activeStaffCount ?? 0}`}
            tone="success"
            icon={<ShieldCheck className="size-4" />}
          />
          <StatCard
            label="Failed Logins (24h)"
            value={s?.failedLogins24h ?? 0}
            tone={s && s.failedLogins24h > 0 ? "warning" : "neutral"}
            icon={<ShieldAlert className="size-4" />}
          />
          <StatCard
            label="Privilege Changes (7d)"
            value={s?.recentPrivilegeChangesCount ?? 0}
            icon={<Users className="size-4" />}
          />
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Active Platform Console Sessions</CardTitle>
            <CardDescription>
              Zero tokens or hashes are exposed. Revoking another operator session requires recent
              password reauthentication.
            </CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            <DataTable
              data={sessionsQuery.data ?? []}
              columns={sessionCols}
              stickyHeader
              emptyContent={
                <div className="p-6">
                  <EmptyState
                    title="No active platform sessions"
                    description="No console sessions recorded."
                  />
                </div>
              }
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Platform Realm Security Events</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <DataTable
              data={eventsQuery.data?.items ?? []}
              columns={eventCols}
              stickyHeader
              emptyContent={
                <div className="p-6">
                  <EmptyState
                    title="No security events"
                    description="No recent platform security events logged."
                  />
                </div>
              }
            />
          </CardContent>
        </Card>
      </div>
    </PermissionGuard>
  );
}

export function AuditLogsView() {
  const { data: me } = usePlatformAuth();
  const canExport = hasPermission(me, "platform.reports.export");

  const [tenantId, setTenantId] = React.useState("");
  const [actionFilter, setActionFilter] = React.useState("");
  const [outcome, setOutcome] = React.useState<"success" | "denied" | "failure" | "">("");
  const [page, setPage] = React.useState(1);
  const [selectedEvent, setSelectedEvent] = React.useState<PlatformAuditLogItem | null>(null);

  const logsQuery = useAuditLogs({
    ...(tenantId ? { tenantId } : {}),
    ...(actionFilter.trim() ? { action: actionFilter.trim() } : {}),
    ...(outcome ? { outcome } : {}),
    page,
    pageSize: 25,
  });
  const orgsQuery = useOrganizations({ page: 1, pageSize: 100 });

  const columns = React.useMemo<ColumnDef<PlatformAuditLogItem>[]>(
    () => [
      {
        accessorKey: "createdAt",
        header: "Timestamp",
        cell: ({ row }) => formatDisplayDateTime(row.original.createdAt),
      },
      {
        accessorKey: "eventType",
        header: "Action",
        cell: ({ row }) => <span className="font-medium">{row.original.eventType}</span>,
      },
      {
        accessorKey: "outcome",
        header: "Outcome",
        cell: ({ row }) => <StatusBadge status={row.original.outcome} />,
      },
      {
        accessorKey: "actorEmail",
        header: "Actor",
        cell: ({ row }) => row.original.actorEmail ?? row.original.actorType,
      },
      {
        accessorKey: "targetTenantName",
        header: "Organization",
        cell: ({ row }) => row.original.targetTenantName ?? "Platform Global",
      },
      { accessorKey: "entityType", header: "Entity" },
      {
        id: "inspect",
        header: "Details",
        cell: ({ row }) => (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => setSelectedEvent(row.original)}
          >
            Inspect
          </Button>
        ),
      },
    ],
    [],
  );

  function triggerCsvExport() {
    const api = getPlatformApiClient();
    const url = api.platformConsole.buildAuditExportUrl({
      ...(tenantId ? { tenantId } : {}),
      ...(actionFilter.trim() ? { action: actionFilter.trim() } : {}),
    });
    window.open(url, "_blank", "noopener,noreferrer");
  }

  return (
    <PermissionGuard permission="platform.audit.read">
      <div className="space-y-5">
        <PageHeader
          eyebrow="Security · Append-Only Governance Ledger"
          title="Platform Audit Logs"
          description="Immutable record of administrative operations, permission denials, and configuration changes with sensitive field redaction."
          testId="audit-logs-heading"
          actions={
            canExport ? (
              <Button type="button" variant="secondary" size="sm" onClick={triggerCsvExport}>
                <Download className="size-3.5" />
                Export CSV
              </Button>
            ) : null
          }
        />

        <FilterBar
          hasActiveFilters={Boolean(tenantId || actionFilter || outcome)}
          onReset={() => {
            setTenantId("");
            setActionFilter("");
            setOutcome("");
            setPage(1);
          }}
          onRefresh={() => void logsQuery.refetch()}
          isRefreshing={logsQuery.isFetching}
        >
          <select
            aria-label="Filter audit logs by organization"
            value={tenantId}
            onChange={(e) => {
              setTenantId(e.target.value);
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
          <SearchInput
            value={actionFilter}
            onChange={(v) => {
              setActionFilter(v);
              setPage(1);
            }}
            placeholder="Exact event type (e.g. TENANT_PROVISIONED)"
            className="w-full sm:w-64"
          />
          <select
            aria-label="Filter by outcome"
            value={outcome}
            onChange={(e) => {
              setOutcome(e.target.value as "success" | "denied" | "failure" | "");
              setPage(1);
            }}
            className="h-9 rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] px-2.5 text-xs"
          >
            <option value="">All Outcomes</option>
            <option value="success">Success</option>
            <option value="denied">Denied</option>
            <option value="failure">Failure</option>
          </select>
        </FilterBar>

        {logsQuery.error ? (
          <ErrorState
            title="Unable to Load Audit Logs"
            message={formatApiErrorMessage(logsQuery.error, "Audit log query failed.")}
          />
        ) : logsQuery.isLoading ? (
          <LoadingSkeleton rows={6} />
        ) : (
          <Card>
            <CardContent className="p-0">
              <DataTable
                data={logsQuery.data?.items ?? []}
                columns={columns}
                stickyHeader
                emptyContent={
                  <div className="p-6">
                    <EmptyState
                      title="No audit events matched"
                      description="Clear action or outcome filters to inspect audit history."
                    />
                  </div>
                }
              />
            </CardContent>
          </Card>
        )}

        {logsQuery.data ? (
          <Pagination
            page={logsQuery.data.page}
            totalPages={logsQuery.data.totalPages}
            total={logsQuery.data.total}
            pageSize={logsQuery.data.pageSize}
            onPageChange={setPage}
          />
        ) : null}

        <DetailPanel
          open={selectedEvent !== null}
          onOpenChange={(o) => !o && setSelectedEvent(null)}
          title={selectedEvent ? selectedEvent.eventType : "Audit Event Detail"}
          description={selectedEvent ? `Request ID: ${selectedEvent.requestId}` : undefined}
        >
          {selectedEvent ? (
            <div className="space-y-3 text-xs">
              <div className="flex items-center gap-2">
                <Lock className="size-3.5 text-[var(--plantivo-accent)]" />
                <span>Append-only audit record (sanitized metadata)</span>
              </div>
              <p>
                <strong>Timestamp:</strong> {formatDisplayDateTime(selectedEvent.createdAt)}
              </p>
              <p>
                <strong>Actor:</strong> {selectedEvent.actorEmail ?? selectedEvent.actorType}
              </p>
              <p>
                <strong>Outcome:</strong> <StatusBadge status={selectedEvent.outcome} />
              </p>
              <p>
                <strong>Entity:</strong> {selectedEvent.entityType} ({selectedEvent.entityId})
              </p>
              {selectedEvent.reason ? (
                <p>
                  <strong>Reason:</strong> {selectedEvent.reason}
                </p>
              ) : null}
              <div className="space-y-1">
                <p className="font-semibold">Recorded Safe Metadata</p>
                <pre className="max-h-80 overflow-auto rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface-elevated)] p-3 font-mono text-[11px]">
                  {JSON.stringify(selectedEvent.safeMetadata, null, 2)}
                </pre>
              </div>
            </div>
          ) : null}
        </DetailPanel>
      </div>
    </PermissionGuard>
  );
}
