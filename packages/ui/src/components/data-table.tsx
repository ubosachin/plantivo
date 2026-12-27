"use client";

import {
  flexRender,
  getCoreRowModel,
  useReactTable,
  type ColumnDef,
  type ColumnOrderState,
  type ColumnPinningState,
  type ColumnSizingState,
  type RowSelectionState,
  type SortingState,
  type VisibilityState,
} from "@tanstack/react-table";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Columns3,
  Download,
  MoveLeft,
  MoveRight,
} from "lucide-react";
import * as React from "react";

import { cn } from "../lib/cn.js";

import { Button } from "./button.js";
import { LoadingSkeleton, SearchInput } from "./console-primitives.js";
import { ErrorState } from "./feedback.js";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "./overlays.js";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./table.js";

export interface DataTableProps<TData> {
  data: TData[];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  columns: ColumnDef<TData, any>[];
  stickyHeader?: boolean | undefined;
  compact?: boolean | undefined;
  isLoading?: boolean | undefined;
  loadingRows?: number | undefined;
  errorMessage?: string | null | undefined;
  onRetry?: (() => void) | undefined;
  getRowId?: ((originalRow: TData, index: number) => string) | undefined;
  onRowClick?: ((row: TData) => void) | undefined;
  rowClassName?: ((row: TData) => string | undefined) | undefined;
  columnVisibility?: VisibilityState | undefined;
  onColumnVisibilityChange?: ((next: VisibilityState) => void) | undefined;
  columnOrder?: ColumnOrderState | undefined;
  onColumnOrderChange?: ((next: ColumnOrderState) => void) | undefined;
  columnPinning?: ColumnPinningState | undefined;
  rowSelection?: RowSelectionState | undefined;
  onRowSelectionChange?: ((next: RowSelectionState) => void) | undefined;
  sorting?: SortingState | undefined;
  onSortingChange?: ((next: SortingState) => void) | undefined;
  enableColumnResizing?: boolean | undefined;
  enableToolbar?: boolean | undefined;
  globalSearchValue?: string | undefined;
  onGlobalSearchChange?: ((value: string) => void) | undefined;
  searchPlaceholder?: string | undefined;
  enableColumnVisibilityToggle?: boolean | undefined;
  enableColumnReordering?: boolean | undefined;
  onExportCsv?: (() => void) | undefined;
  bulkActions?: React.ReactNode | undefined;
  emptyContent?: React.ReactNode | undefined;
  className?: string | undefined;
  testId?: string | undefined;
}

export function DataTable<TData>({
  data,
  columns,
  stickyHeader = false,
  compact = false,
  isLoading = false,
  loadingRows = 5,
  errorMessage = null,
  onRetry,
  getRowId,
  onRowClick,
  rowClassName,
  columnVisibility,
  onColumnVisibilityChange,
  columnOrder,
  onColumnOrderChange,
  columnPinning,
  rowSelection,
  onRowSelectionChange,
  sorting,
  onSortingChange,
  enableColumnResizing = false,
  enableToolbar = false,
  globalSearchValue,
  onGlobalSearchChange,
  searchPlaceholder = "Filter rows...",
  enableColumnVisibilityToggle = false,
  enableColumnReordering = false,
  onExportCsv,
  bulkActions,
  emptyContent,
  className,
  testId,
}: DataTableProps<TData>) {
  "use no memo";

  const [internalVisibility, setInternalVisibility] = React.useState<VisibilityState>({});
  const [internalOrder, setInternalOrder] = React.useState<ColumnOrderState>([]);
  const [internalSizing, setInternalSizing] = React.useState<ColumnSizingState>({});

  const effectiveVisibility = columnVisibility ?? internalVisibility;
  const effectiveOrder = columnOrder ?? internalOrder;

  const table = useReactTable({
    data,
    columns,
    ...(getRowId ? { getRowId } : {}),
    getCoreRowModel: getCoreRowModel(),
    enableRowSelection: Boolean(onRowSelectionChange || rowSelection),
    enableColumnResizing,
    columnResizeMode: "onChange",
    manualSorting: Boolean(onSortingChange),
    state: {
      columnVisibility: effectiveVisibility,
      ...(effectiveOrder.length > 0 ? { columnOrder: effectiveOrder } : {}),
      ...(columnPinning ? { columnPinning } : {}),
      ...(rowSelection ? { rowSelection } : {}),
      ...(sorting ? { sorting } : {}),
      ...(enableColumnResizing ? { columnSizing: internalSizing } : {}),
    },
    onColumnVisibilityChange: (updater) => {
      const next = typeof updater === "function" ? updater(effectiveVisibility) : updater;
      if (onColumnVisibilityChange) {
        onColumnVisibilityChange(next);
      } else {
        setInternalVisibility(next);
      }
    },
    onColumnOrderChange: (updater) => {
      const next = typeof updater === "function" ? updater(effectiveOrder) : updater;
      if (onColumnOrderChange) {
        onColumnOrderChange(next);
      } else {
        setInternalOrder(next);
      }
    },
    onColumnSizingChange: setInternalSizing,
    ...(onRowSelectionChange
      ? {
          onRowSelectionChange: (updater) => {
            const next = typeof updater === "function" ? updater(rowSelection ?? {}) : updater;
            onRowSelectionChange(next);
          },
        }
      : {}),
    ...(onSortingChange
      ? {
          onSortingChange: (updater) => {
            const next = typeof updater === "function" ? updater(sorting ?? []) : updater;
            onSortingChange(next);
          },
        }
      : {}),
  });

  if (errorMessage) {
    return (
      <ErrorState title="Unable to load table records" message={errorMessage} onRetry={onRetry} />
    );
  }

  if (isLoading) {
    return <LoadingSkeleton rows={loadingRows} variant="table" />;
  }

  const showToolbar =
    enableToolbar ||
    Boolean(onGlobalSearchChange) ||
    enableColumnVisibilityToggle ||
    Boolean(onExportCsv) ||
    Boolean(bulkActions);

  const selectedCount = Object.values(rowSelection ?? {}).filter(Boolean).length;
  const allCols = table.getAllLeafColumns();

  function moveColumn(colId: string, dir: -1 | 1) {
    const base = effectiveOrder.length > 0 ? [...effectiveOrder] : allCols.map((c) => c.id);
    const idx = base.indexOf(colId);
    const nextIdx = idx + dir;
    if (idx < 0 || nextIdx < 0 || nextIdx >= base.length) return;
    const swapped = [...base];
    const tmp = swapped[idx]!;
    swapped[idx] = swapped[nextIdx]!;
    swapped[nextIdx] = tmp;
    if (onColumnOrderChange) {
      onColumnOrderChange(swapped);
    } else {
      setInternalOrder(swapped);
    }
  }

  return (
    <div className="space-y-2.5" data-density={compact ? "compact" : undefined}>
      {showToolbar ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] px-3 py-2">
          <div className="flex flex-wrap items-center gap-2">
            {onGlobalSearchChange ? (
              <SearchInput
                value={globalSearchValue ?? ""}
                onChange={onGlobalSearchChange}
                placeholder={searchPlaceholder}
                className="w-56"
              />
            ) : null}
            {selectedCount > 0 && bulkActions ? (
              <div className="flex items-center gap-2 border-l border-[var(--plantivo-border)] pl-2 text-xs">
                <span className="font-medium text-[var(--plantivo-text-primary)] tabular-nums">
                  {selectedCount} selected
                </span>
                {bulkActions}
              </div>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {enableColumnVisibilityToggle ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button type="button" variant="secondary" size="sm">
                    <Columns3 className="size-3.5" />
                    Columns
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-60 p-1.5">
                  {allCols
                    .filter((c) => c.getCanHide())
                    .map((column) => {
                      const label =
                        typeof column.columnDef.header === "string"
                          ? column.columnDef.header
                          : column.id;
                      return (
                        <div
                          key={column.id}
                          className="flex items-center justify-between gap-1 rounded px-2 py-1 text-xs hover:bg-[var(--plantivo-surface-elevated)]"
                        >
                          <label className="flex flex-1 cursor-pointer items-center gap-2">
                            <input
                              type="checkbox"
                              checked={column.getIsVisible()}
                              onChange={column.getToggleVisibilityHandler()}
                              className="size-3.5 rounded border-[var(--plantivo-border)]"
                            />
                            <span className="truncate text-[var(--plantivo-text-primary)]">
                              {label}
                            </span>
                          </label>
                          {enableColumnReordering ? (
                            <div className="flex items-center gap-0.5">
                              <button
                                type="button"
                                aria-label={`Move ${label} left`}
                                onClick={() => moveColumn(column.id, -1)}
                                className="rounded p-0.5 text-[var(--plantivo-text-secondary)] hover:text-[var(--plantivo-text-primary)]"
                              >
                                <MoveLeft className="size-3" />
                              </button>
                              <button
                                type="button"
                                aria-label={`Move ${label} right`}
                                onClick={() => moveColumn(column.id, 1)}
                                className="rounded p-0.5 text-[var(--plantivo-text-secondary)] hover:text-[var(--plantivo-text-primary)]"
                              >
                                <MoveRight className="size-3" />
                              </button>
                            </div>
                          ) : null}
                        </div>
                      );
                    })}
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}

            {onExportCsv ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button type="button" variant="secondary" size="sm">
                    <Download className="size-3.5" />
                    Export
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onSelect={onExportCsv}>Export Visible CSV</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
          </div>
        </div>
      ) : null}

      {data.length === 0 && emptyContent ? (
        <>{emptyContent}</>
      ) : (
        <Table className={className} data-testid={testId}>
          <TableHeader
            className={
              stickyHeader
                ? "sticky top-0 z-10 bg-[var(--plantivo-surface-elevated)]/95 backdrop-blur-xs"
                : undefined
            }
          >
            {table.getHeaderGroups().map((headerGroup) => (
              <TableRow key={headerGroup.id}>
                {headerGroup.headers.map((header) => {
                  const canSort = Boolean(onSortingChange) && header.column.getCanSort();
                  const sorted = header.column.getIsSorted();
                  const isPinned = header.column.getIsPinned();
                  return (
                    <TableHead
                      key={header.id}
                      style={{
                        ...(enableColumnResizing ? { width: header.getSize() } : {}),
                        ...(isPinned === "left"
                          ? {
                              position: "sticky",
                              left: 0,
                              zIndex: 2,
                              background: "var(--plantivo-surface-elevated)",
                            }
                          : isPinned === "right"
                            ? {
                                position: "sticky",
                                right: 0,
                                zIndex: 2,
                                background: "var(--plantivo-surface-elevated)",
                              }
                            : {}),
                      }}
                      className={cn("relative select-none", compact ? "h-7 px-2" : "")}
                    >
                      {header.isPlaceholder ? null : canSort ? (
                        <button
                          type="button"
                          onClick={header.column.getToggleSortingHandler()}
                          className="inline-flex items-center gap-1 hover:text-[var(--plantivo-text-primary)]"
                        >
                          <span>
                            {flexRender(header.column.columnDef.header, header.getContext())}
                          </span>
                          {sorted === "asc" ? (
                            <ArrowUp className="size-3 text-[var(--plantivo-accent)]" />
                          ) : sorted === "desc" ? (
                            <ArrowDown className="size-3 text-[var(--plantivo-accent)]" />
                          ) : (
                            <ArrowUpDown className="size-3 opacity-50" />
                          )}
                        </button>
                      ) : (
                        flexRender(header.column.columnDef.header, header.getContext())
                      )}
                      {enableColumnResizing && header.column.getCanResize() ? (
                        <div
                          onMouseDown={header.getResizeHandler()}
                          onTouchStart={header.getResizeHandler()}
                          className="absolute right-0 top-0 h-full w-1 cursor-col-resize touch-none hover:bg-[var(--plantivo-accent)]"
                        />
                      ) : null}
                    </TableHead>
                  );
                })}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {table.getRowModel().rows.map((row) => (
              <TableRow
                key={row.id}
                data-state={row.getIsSelected() ? "selected" : undefined}
                className={cn(
                  onRowClick ? "cursor-pointer" : undefined,
                  rowClassName ? rowClassName(row.original) : undefined,
                )}
                onClick={onRowClick ? () => onRowClick(row.original) : undefined}
              >
                {row.getVisibleCells().map((cell) => {
                  const isPinned = cell.column.getIsPinned();
                  return (
                    <TableCell
                      key={cell.id}
                      style={
                        isPinned === "left"
                          ? {
                              position: "sticky",
                              left: 0,
                              zIndex: 1,
                              background: "var(--plantivo-surface)",
                            }
                          : isPinned === "right"
                            ? {
                                position: "sticky",
                                right: 0,
                                zIndex: 1,
                                background: "var(--plantivo-surface)",
                              }
                            : undefined
                      }
                      className={compact ? "px-2 py-1.5" : undefined}
                    >
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </TableCell>
                  );
                })}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  );
}
