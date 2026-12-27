"use client";

import type { OperationalReportCatalogItem, PlatformNotificationItem } from "@plantivo/contracts";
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
  PageHeader,
  Pagination,
  StatusBadge,
  formatDisplayDateTime,
} from "@plantivo/ui";
import type { ColumnDef } from "@tanstack/react-table";
import { CheckCheck, Download, FileSpreadsheet } from "lucide-react";
import Link from "next/link";
import * as React from "react";

import { getPlatformApiClient, usePlatformAuth } from "../../hooks/use-platform-auth";
import {
  formatApiErrorMessage,
  hasPermission,
  useExportReport,
  useNotificationMutations,
  useNotifications,
  useReportPreview,
  useReportsCatalog,
} from "../../hooks/use-platform-console";
import { PermissionGuard } from "../layout/permission-guard";

export function NotificationsView() {
  const { data: me } = usePlatformAuth();
  const canManage = hasPermission(me, "platform.notifications.manage");
  const [category, setCategory] = React.useState("all");
  const [severity, setSeverity] = React.useState("all");
  const [unreadOnly, setUnreadOnly] = React.useState(false);
  const [page, setPage] = React.useState(1);

  const notifQuery = useNotifications({ category, severity, unreadOnly, page, pageSize: 20 });
  const { markReadMutation, markAllReadMutation } = useNotificationMutations();

  const columns = React.useMemo<ColumnDef<PlatformNotificationItem>[]>(
    () => [
      {
        accessorKey: "severity",
        header: "Severity",
        cell: ({ row }) => <StatusBadge status={row.original.severity} />,
      },
      { accessorKey: "category", header: "Category" },
      {
        accessorKey: "title",
        header: "Alert",
        cell: ({ row }) => (
          <div>
            <p className="font-medium text-[var(--plantivo-text-primary)]">{row.original.title}</p>
            <p className="text-xs text-[var(--plantivo-text-secondary)]">{row.original.message}</p>
          </div>
        ),
      },
      {
        accessorKey: "createdAt",
        header: "Timestamp",
        cell: ({ row }) => formatDisplayDateTime(row.original.createdAt),
      },
      {
        accessorKey: "isRead",
        header: "State",
        cell: ({ row }) => (
          <StatusBadge
            status={row.original.isRead ? "COMPLETED" : "PENDING"}
            label={row.original.isRead ? "Read" : "Unread"}
          />
        ),
      },
      {
        id: "actions",
        header: "Actions",
        cell: ({ row }) => (
          <div className="flex items-center gap-2">
            {row.original.relatedResource ? (
              <Link
                href={row.original.relatedResource}
                className="text-xs font-medium text-[var(--plantivo-accent)] hover:underline"
              >
                Open
              </Link>
            ) : null}
            {canManage && !row.original.isRead ? (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => markReadMutation.mutate(row.original.notificationId)}
              >
                Mark Read
              </Button>
            ) : null}
          </div>
        ),
      },
    ],
    [canManage, markReadMutation],
  );

  return (
    <PermissionGuard permission="platform.notifications.read">
      <div className="space-y-5">
        <PageHeader
          eyebrow="Platform Operations · Alerts"
          title="Notifications Centre"
          description="Deduplicated operational alerts scoped strictly to your authorized platform role."
          testId="notifications-heading"
          actions={
            canManage ? (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={markAllReadMutation.isPending}
                onClick={() => markAllReadMutation.mutate()}
              >
                <CheckCheck className="size-3.5" />
                Mark All Read
              </Button>
            ) : null
          }
        />

        <FilterBar
          hasActiveFilters={Boolean(category !== "all" || severity !== "all" || unreadOnly)}
          onReset={() => {
            setCategory("all");
            setSeverity("all");
            setUnreadOnly(false);
            setPage(1);
          }}
          onRefresh={() => void notifQuery.refetch()}
          isRefreshing={notifQuery.isFetching}
        >
          <select
            aria-label="Filter by alert category"
            value={category}
            onChange={(e) => {
              setCategory(e.target.value);
              setPage(1);
            }}
            className="h-9 rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] px-2.5 text-xs"
          >
            <option value="all">All Categories</option>
            <option value="TRIAL_EXPIRING">Trial Expiring</option>
            <option value="SUBSCRIPTION_EXPIRING">Subscription Expiring</option>
            <option value="SUBSCRIPTION_EXPIRED">Subscription Expired</option>
            <option value="USAGE_THRESHOLD">Usage Threshold</option>
            <option value="JOB_FAILED">Job Failed</option>
            <option value="ORGANIZATION_PROVISIONED">Org Provisioned</option>
            <option value="ORGANIZATION_SUSPENDED">Org Suspended</option>
          </select>
          <select
            aria-label="Filter by severity"
            value={severity}
            onChange={(e) => {
              setSeverity(e.target.value);
              setPage(1);
            }}
            className="h-9 rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] px-2.5 text-xs"
          >
            <option value="all">All Severities</option>
            <option value="info">Info</option>
            <option value="warning">Warning</option>
            <option value="high">High</option>
            <option value="critical">Critical</option>
          </select>
          <label className="flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              checked={unreadOnly}
              onChange={(e) => {
                setUnreadOnly(e.target.checked);
                setPage(1);
              }}
            />
            <span>Unread Only</span>
          </label>
        </FilterBar>

        {notifQuery.error ? (
          <ErrorState
            title="Unable to Load Notifications"
            message={formatApiErrorMessage(notifQuery.error, "Notifications query failed.")}
          />
        ) : notifQuery.isLoading ? (
          <LoadingSkeleton rows={5} />
        ) : (
          <Card>
            <CardContent className="p-0">
              <DataTable
                data={notifQuery.data?.items ?? []}
                columns={columns}
                emptyContent={
                  <div className="p-6">
                    <EmptyState
                      title="No alerts in queue"
                      description="All notifications matching your role filter have been cleared."
                    />
                  </div>
                }
              />
            </CardContent>
          </Card>
        )}

        {notifQuery.data ? (
          <Pagination
            page={notifQuery.data.page}
            totalPages={notifQuery.data.totalPages}
            total={notifQuery.data.total}
            pageSize={notifQuery.data.pageSize}
            onPageChange={setPage}
          />
        ) : null}
      </div>
    </PermissionGuard>
  );
}

export function ReportsView() {
  const catalogQuery = useReportsCatalog();
  const exportMutation = useExportReport();

  const [selectedCode, setSelectedCode] = React.useState<
    OperationalReportCatalogItem["reportCode"] | null
  >(null);
  const [exportNotice, setExportNotice] = React.useState<{
    downloadUrl: string;
    fileLabel: string;
  } | null>(null);

  const activeReportCode = selectedCode ?? (catalogQuery.data?.[0]?.reportCode ?? null);
  const previewQuery = useReportPreview(activeReportCode);

  const previewCols = React.useMemo<
    ColumnDef<Record<string, string | number | boolean | null>>[]
  >(() => {
    const cols = previewQuery.data?.columns ?? [];
    return cols.map((col) => ({
      accessorKey: col.key,
      header: col.label,
      cell: ({ row }) => {
        const val = row.original[col.key];
        if (val === null || val === undefined || val === "") return "—";
        if (typeof val === "boolean") return val ? "Yes" : "No";
        return String(val);
      },
    }));
  }, [previewQuery.data]);

  const selectedCatalogItem = (catalogQuery.data ?? []).find(
    (c) => c.reportCode === activeReportCode,
  );

  async function runExport(format: "csv" | "xlsx") {
    if (!activeReportCode) return;
    setExportNotice(null);
    const record = await exportMutation.mutateAsync({ reportCode: activeReportCode, format });
    const api = getPlatformApiClient();
    const downloadUrl = api.platformConsole.buildExportDownloadUrl(record.exportId);
    setExportNotice({
      downloadUrl,
      fileLabel: `${record.reportCode.toLowerCase()}.${format} (${record.rowCount} rows)`,
    });
  }

  return (
    <PermissionGuard permission="platform.reports.read">
      <div className="space-y-6">
        <PageHeader
          eyebrow="Platform Operations · Exports"
          title="Operational Reports"
          description="Permission-scoped operational previews with CSV and XLSX formula-injection protection."
          testId="reports-heading"
          actions={
            selectedCatalogItem?.canExport ? (
              <>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={exportMutation.isPending}
                  onClick={() => void runExport("csv")}
                  data-testid="export-csv-btn"
                >
                  <Download className="size-3.5" />
                  Generate CSV
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={exportMutation.isPending}
                  onClick={() => void runExport("xlsx")}
                  data-testid="export-xlsx-btn"
                >
                  <FileSpreadsheet className="size-3.5" />
                  Generate XLSX
                </Button>
              </>
            ) : null
          }
        />

        {exportNotice ? (
          <Alert variant="success">
            Export generated: <strong>{exportNotice.fileLabel}</strong> ·{" "}
            <a
              href={exportNotice.downloadUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold underline"
              data-testid="report-download-link"
            >
              Download Artifact
            </a>
          </Alert>
        ) : null}

        {catalogQuery.error ? (
          <ErrorState
            title="Unable to Load Reports Catalog"
            message={formatApiErrorMessage(catalogQuery.error, "Reports catalog failed.")}
          />
        ) : (
          <div className="grid gap-4 lg:grid-cols-12">
            <Card className="lg:col-span-4">
              <CardHeader>
                <CardTitle>Authorized Reports ({(catalogQuery.data ?? []).length})</CardTitle>
                <CardDescription>Filtered strictly by your role permissions.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                {(catalogQuery.data ?? []).map((item) => (
                  <button
                    key={item.reportCode}
                    type="button"
                    onClick={() => {
                      setSelectedCode(item.reportCode);
                      setExportNotice(null);
                    }}
                    data-testid={`report-item-${item.reportCode}`}
                    className={`w-full rounded-md border p-3 text-left text-xs transition-colors ${
                      activeReportCode === item.reportCode
                        ? "border-[var(--plantivo-accent)] bg-[var(--plantivo-accent)]/10"
                        : "border-[var(--plantivo-border)] hover:bg-[var(--plantivo-surface-elevated)]"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[var(--plantivo-text-primary)]">
                        {item.title}
                      </span>
                      <StatusBadge
                        status={item.canExport ? "AVAILABLE" : "REGISTERED"}
                        label={item.canExport ? "Exportable" : "Read-Only"}
                      />
                    </div>
                    <p className="mt-1 text-[11px] text-[var(--plantivo-text-secondary)]">
                      {item.description}
                    </p>
                  </button>
                ))}
              </CardContent>
            </Card>

            <Card className="lg:col-span-8">
              <CardHeader>
                <CardTitle>{previewQuery.data?.title ?? "Select an operational report"}</CardTitle>
                <CardDescription>
                  {previewQuery.data
                    ? `${previewQuery.data.totalRows} rows prepared · ${formatDisplayDateTime(previewQuery.data.generatedAt)}`
                    : "Choose a report from the left catalog to preview dataset columns."}
                </CardDescription>
              </CardHeader>
              <CardContent className="p-0">
                {previewQuery.isLoading ? (
                  <div className="p-4">
                    <LoadingSkeleton rows={5} />
                  </div>
                ) : previewQuery.error ? (
                  <div className="p-4">
                    <ErrorState
                      title="Report Preview Restricted or Unavailable"
                      message={formatApiErrorMessage(previewQuery.error, "Preview failed.")}
                    />
                  </div>
                ) : (
                  <DataTable
                    data={previewQuery.data?.rows ?? []}
                    columns={previewCols}
                    stickyHeader
                    emptyContent={
                      <div className="p-6">
                        <EmptyState
                          title="Empty report result"
                          description="No rows match this report dataset right now."
                        />
                      </div>
                    }
                  />
                )}
              </CardContent>
            </Card>
          </div>
        )}
      </div>
    </PermissionGuard>
  );
}
