"use client";

import {
  flexRender,
  getCoreRowModel,
  useReactTable,
  type ColumnDef,
  type RowSelectionState,
  type VisibilityState,
} from "@tanstack/react-table";
import * as React from "react";

import { cn } from "../lib/cn.js";

import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./table.js";

export interface DataTableProps<TData> {
  data: TData[];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  columns: ColumnDef<TData, any>[];
  stickyHeader?: boolean | undefined;
  getRowId?: ((originalRow: TData, index: number) => string) | undefined;
  onRowClick?: ((row: TData) => void) | undefined;
  rowClassName?: ((row: TData) => string | undefined) | undefined;
  columnVisibility?: VisibilityState | undefined;
  onColumnVisibilityChange?: ((next: VisibilityState) => void) | undefined;
  rowSelection?: RowSelectionState | undefined;
  onRowSelectionChange?: ((next: RowSelectionState) => void) | undefined;
  emptyContent?: React.ReactNode | undefined;
  className?: string | undefined;
  testId?: string | undefined;
}

export function DataTable<TData>({
  data,
  columns,
  stickyHeader = false,
  getRowId,
  onRowClick,
  rowClassName,
  columnVisibility,
  onColumnVisibilityChange,
  rowSelection,
  onRowSelectionChange,
  emptyContent,
  className,
  testId,
}: DataTableProps<TData>) {
  "use no memo";

  const table = useReactTable({
    data,
    columns,
    ...(getRowId ? { getRowId } : {}),
    getCoreRowModel: getCoreRowModel(),
    enableRowSelection: Boolean(onRowSelectionChange || rowSelection),
    state: {
      ...(columnVisibility ? { columnVisibility } : {}),
      ...(rowSelection ? { rowSelection } : {}),
    },
    ...(onColumnVisibilityChange
      ? {
          onColumnVisibilityChange: (updater) => {
            const next = typeof updater === "function" ? updater(columnVisibility ?? {}) : updater;
            onColumnVisibilityChange(next);
          },
        }
      : {}),
    ...(onRowSelectionChange
      ? {
          onRowSelectionChange: (updater) => {
            const next = typeof updater === "function" ? updater(rowSelection ?? {}) : updater;
            onRowSelectionChange(next);
          },
        }
      : {}),
  });

  if (data.length === 0 && emptyContent) {
    return <>{emptyContent}</>;
  }

  return (
    <Table className={className} data-testid={testId}>
      <TableHeader
        className={
          stickyHeader
            ? "sticky top-0 z-10 bg-[var(--plantivo-surface-elevated,theme(colors.slate.50))]/95 backdrop-blur-xs"
            : undefined
        }
      >
        {table.getHeaderGroups().map((headerGroup) => (
          <TableRow key={headerGroup.id}>
            {headerGroup.headers.map((header) => (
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
          <TableRow
            key={row.id}
            data-state={row.getIsSelected() ? "selected" : undefined}
            className={cn(
              onRowClick ? "cursor-pointer" : undefined,
              rowClassName ? rowClassName(row.original) : undefined,
            )}
            onClick={onRowClick ? () => onRowClick(row.original) : undefined}
          >
            {row.getVisibleCells().map((cell) => (
              <TableCell key={cell.id}>
                {flexRender(cell.column.columnDef.cell, cell.getContext())}
              </TableCell>
            ))}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
