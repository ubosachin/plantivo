"use client";

import type { LoginAttemptHistoryItem } from "@plantivo/contracts";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  ErrorState,
  LoadingIndicator,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  mapSafeAuthErrorMessage,
} from "@plantivo/ui";
import {
  createColumnHelper,
  flexRender,
  getCoreRowModel,
  useReactTable,
} from "@tanstack/react-table";
import { ChevronLeft, ChevronRight } from "lucide-react";
import * as React from "react";

import { useLoginHistory, useTenantAuth } from "../../hooks/use-tenant-auth";

const columnHelper = createColumnHelper<LoginAttemptHistoryItem>();

export function CustomerLoginHistoryView() {
  const { data: me } = useTenantAuth();
  const [page, setPage] = React.useState(1);
  const [outcome, setOutcome] = React.useState<"all" | "success" | "failure" | "restricted">("all");
  const pageSize = 15;

  const historyQuery = useLoginHistory({ page, pageSize, outcome });
  const timezone = me?.tenant.defaultTimezone || "UTC";

  const formatTimestamp = React.useCallback(
    (iso: string) => {
      try {
        return new Intl.DateTimeFormat("en-US", {
          dateStyle: "medium",
          timeStyle: "short",
          timeZone: timezone,
        }).format(new Date(iso));
      } catch {
        return new Date(iso).toLocaleString();
      }
    },
    [timezone],
  );

  const columns = React.useMemo(
    () => [
      columnHelper.accessor("attemptedAt", {
        header: "Date & Time",
        cell: (info) => (
          <span className="whitespace-nowrap font-mono text-[11px]">
            {formatTimestamp(info.getValue())}
          </span>
        ),
      }),
      columnHelper.accessor("applicationLabel", {
        header: "Application",
      }),
      columnHelper.accessor("browserFamily", {
        header: "Browser",
      }),
      columnHelper.accessor("operatingSystem", {
        header: "OS",
      }),
      columnHelper.accessor("deviceLabel", {
        header: "Device",
      }),
      columnHelper.accessor("outcome", {
        header: "Status",
        cell: (info) => {
          const val = info.getValue();
          return (
            <Badge
              variant={val === "success" ? "success" : val === "restricted" ? "warning" : "danger"}
            >
              {val}
            </Badge>
          );
        },
      }),
      columnHelper.accessor("networkReference", {
        header: "Network",
        cell: (info) => <span className="font-mono text-[11px]">{info.getValue()}</span>,
      }),
      columnHelper.accessor("eventType", {
        header: "Event Type",
        cell: (info) => <Badge variant="neutral">{info.getValue()}</Badge>,
      }),
    ],
    [formatTimestamp],
  );

  const items = historyQuery.data?.items ?? [];
  const table = useReactTable({
    data: items,
    columns,
    getCoreRowModel: getCoreRowModel(),
  });

  const totalPages = historyQuery.data?.totalPages ?? 1;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-[var(--plantivo-text-primary)]">
            Login History
          </h1>
          <p className="text-xs text-[var(--plantivo-text-secondary)]">
            Showing sign-in timestamps localized to <strong>{timezone}</strong> (stored in UTC).
          </p>
        </div>

        <div className="flex items-center gap-2">
          <label
            htmlFor="login-outcome-filter"
            className="text-xs font-medium text-[var(--plantivo-text-secondary)]"
          >
            Status
          </label>
          <select
            id="login-outcome-filter"
            value={outcome}
            onChange={(e) => {
              setOutcome(e.target.value as "all" | "success" | "failure" | "restricted");
              setPage(1);
            }}
            className="h-8 rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] px-2.5 text-xs text-[var(--plantivo-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--plantivo-accent)]"
          >
            <option value="all">All attempts</option>
            <option value="success">Successful</option>
            <option value="failure">Failed</option>
            <option value="restricted">Restricted</option>
          </select>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Authentication Attempts</CardTitle>
          <CardDescription>
            Recent authentication attempts for your identity inside this workspace.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {historyQuery.isLoading ? (
            <div className="p-5">
              <LoadingIndicator label="Loading login history..." />
            </div>
          ) : historyQuery.isError ? (
            <div className="p-5">
              <ErrorState
                title="Unable to load login history"
                message={mapSafeAuthErrorMessage(historyQuery.error)}
                onRetry={() => void historyQuery.refetch()}
              />
            </div>
          ) : items.length === 0 ? (
            <div className="p-5">
              <EmptyState
                title="No matching authentication attempts"
                description="Sign-in attempts matching the active filter will appear here."
              />
            </div>
          ) : (
            <>
              <div className="hidden md:block">
                <Table>
                  <TableHeader>
                    {table.getHeaderGroups().map((hg) => (
                      <TableRow key={hg.id}>
                        {hg.headers.map((header) => (
                          <TableHead key={header.id}>
                            {header.isPlaceholder
                              ? null
                              : flexRender(header.column.columnDef.header, header.getContext())}
                          </TableHead>
                        ))}
                      </TableRow>
                    ))}
                  </TableHeader>
                  <TableBody>
                    {table.getRowModel().rows.map((row) => (
                      <TableRow key={row.id}>
                        {row.getVisibleCells().map((cell) => (
                          <TableCell key={cell.id}>
                            {flexRender(cell.column.columnDef.cell, cell.getContext())}
                          </TableCell>
                        ))}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              {/* Mobile card layout */}
              <div className="flex flex-col divide-y divide-[var(--plantivo-border)] md:hidden">
                {items.map((item) => (
                  <div key={item.id} className="flex flex-col gap-1.5 p-4 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] font-medium">
                        {formatTimestamp(item.attemptedAt)}
                      </span>
                      <Badge
                        variant={
                          item.outcome === "success"
                            ? "success"
                            : item.outcome === "restricted"
                              ? "warning"
                              : "danger"
                        }
                      >
                        {item.outcome}
                      </Badge>
                    </div>
                    <p className="font-medium text-[var(--plantivo-text-primary)]">
                      {item.browserFamily} · {item.operatingSystem} · {item.deviceLabel}
                    </p>
                    <p className="text-[11px] text-[var(--plantivo-text-secondary)]">
                      {item.applicationLabel} · {item.eventType} · {item.networkReference}
                    </p>
                  </div>
                ))}
              </div>
            </>
          )}
        </CardContent>

        {totalPages > 1 ? (
          <div className="flex items-center justify-between border-t border-[var(--plantivo-border)] px-5 py-3 text-xs">
            <span className="text-[var(--plantivo-text-secondary)]">
              Page {page} of {totalPages}
            </span>
            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                <ChevronLeft className="size-3.5" />
                Previous
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                Next
                <ChevronRight className="size-3.5" />
              </Button>
            </div>
          </div>
        ) : null}
      </Card>
    </div>
  );
}
