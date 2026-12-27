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

import { useLoginHistory } from "../../hooks/use-platform-auth";

const columnHelper = createColumnHelper<LoginAttemptHistoryItem>();

export function ConsoleLoginHistoryView() {
  const [page, setPage] = React.useState(1);
  const [outcome, setOutcome] = React.useState<"all" | "success" | "failure" | "restricted">("all");
  const pageSize = 15;

  const historyQuery = useLoginHistory({ page, pageSize, outcome });

  const formatTimestamp = React.useCallback((iso: string) => {
    return new Intl.DateTimeFormat("en-US", {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(iso));
  }, []);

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
      columnHelper.accessor("applicationLabel", { header: "Application" }),
      columnHelper.accessor("browserFamily", { header: "Browser" }),
      columnHelper.accessor("operatingSystem", { header: "OS" }),
      columnHelper.accessor("deviceLabel", { header: "Device" }),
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
          <h1 className="text-lg font-semibold tracking-tight text-slate-900">
            Control Plane Login History
          </h1>
          <p className="text-xs text-slate-600">
            Platform operator authentication attempts (stored in UTC).
          </p>
        </div>

        <div className="flex items-center gap-2">
          <label htmlFor="console-outcome-filter" className="text-xs font-medium text-slate-600">
            Status
          </label>
          <select
            id="console-outcome-filter"
            value={outcome}
            onChange={(e) => {
              setOutcome(e.target.value as "all" | "success" | "failure" | "restricted");
              setPage(1);
            }}
            className="h-8 rounded-md border border-slate-300 bg-white px-2.5 text-xs text-slate-900"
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
          <CardTitle>Operator Sign-In Attempts</CardTitle>
          <CardDescription>Audited platform realm login attempts</CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {historyQuery.isLoading ? (
            <div className="p-5">
              <LoadingIndicator label="Loading operator login history..." />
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
                title="No matching attempts"
                description="Platform sign-in attempts matching the active filter appear here."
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

              <div className="flex flex-col divide-y divide-slate-200 md:hidden">
                {items.map((item) => (
                  <div key={item.id} className="flex flex-col gap-1.5 p-4 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] font-medium">
                        {formatTimestamp(item.attemptedAt)}
                      </span>
                      <Badge variant={item.outcome === "success" ? "success" : "danger"}>
                        {item.outcome}
                      </Badge>
                    </div>
                    <p className="font-medium text-slate-900">
                      {item.browserFamily} · {item.operatingSystem}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {item.eventType} · {item.networkReference}
                    </p>
                  </div>
                ))}
              </div>
            </>
          )}
        </CardContent>

        {totalPages > 1 ? (
          <div className="flex items-center justify-between border-t border-slate-200 px-5 py-3 text-xs">
            <span className="text-slate-500">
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
