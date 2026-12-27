"use client";

import { ApiClientError } from "@plantivo/api-client";
import type {
  TaskViewMode,
  WorkspaceTaskItem,
  WorkspaceTaskPriority,
  WorkspaceTaskStatus,
} from "@plantivo/contracts";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  DataTable,
  EmptyState,
  ErrorState,
  FilterBar,
  PageHeader,
  Pagination,
  PriorityBadge,
  SearchInput,
  SelectField,
  StatusBadge,
  mapSafeAuthErrorMessage,
} from "@plantivo/ui";
import { type ColumnDef, type SortingState } from "@tanstack/react-table";
import {
  AlertTriangle,
  Calendar as CalendarIcon,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Columns3,
  ListChecks,
  Plus,
  RotateCcw,
} from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import * as React from "react";

import {
  useTaskMutations,
  useWorkspacePreferences,
  useWorkspaceTasks,
} from "../../hooks/use-workspace";
import { formatWorkspaceDate, formatWorkspaceDateTime } from "../../lib/workspace-theme";
import { useWorkspaceUi } from "../../providers/workspace-context";

type ViewFilterTab = "all" | "today" | "upcoming" | "overdue" | "completed";

function csvCell(val: string | null | undefined): string {
  const s = (val ?? "").replace(/"/g, '""');
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return `"${safe}"`;
}

function getMonthGridDays(
  year: number,
  monthIndex: number,
): Array<{ dateStr: string; inMonth: boolean; dayNum: number }> {
  const firstDay = new Date(Date.UTC(year, monthIndex, 1));
  const startDow = firstDay.getUTCDay();
  const gridStart = new Date(Date.UTC(year, monthIndex, 1 - startDow));
  const cells: Array<{ dateStr: string; inMonth: boolean; dayNum: number }> = [];
  for (let i = 0; i < 42; i += 1) {
    const cur = new Date(gridStart.getTime() + i * 86_400_000);
    cells.push({
      dateStr: cur.toISOString().slice(0, 10),
      inMonth: cur.getUTCMonth() === monthIndex,
      dayNum: cur.getUTCDate(),
    });
  }
  return cells;
}

export function TasksListView() {
  const searchParams = useSearchParams();
  const initialFilter = (searchParams.get("filter") as ViewFilterTab | null) ?? "all";
  const prefsQuery = useWorkspacePreferences();
  const { density, timezone, dateFormat, timeFormat } = useWorkspaceUi();

  const [viewModeOverride, setViewModeOverride] = React.useState<TaskViewMode | null>(null);
  const [viewFilter, setViewFilter] = React.useState<ViewFilterTab>(
    ["all", "today", "upcoming", "overdue", "completed"].includes(initialFilter)
      ? initialFilter
      : "all",
  );
  const [statusFilter, setStatusFilter] = React.useState<"ALL" | "OPEN" | WorkspaceTaskStatus>(
    "ALL",
  );
  const [priorityFilter, setPriorityFilter] = React.useState<"ALL" | WorkspaceTaskPriority>("ALL");
  const [includeArchived, setIncludeArchived] = React.useState(false);
  const [search, setSearch] = React.useState("");
  const [sorting, setSorting] = React.useState<SortingState>([{ id: "dueDate", desc: false }]);
  const [page, setPage] = React.useState(1);
  const [actionError, setActionError] = React.useState<string | null>(null);
  const [monthCursor, setMonthCursor] = React.useState(() => {
    const now = new Date();
    return { year: now.getUTCFullYear(), monthIndex: now.getUTCMonth() };
  });

  const viewMode: TaskViewMode = viewModeOverride ?? prefsQuery.data?.defaultTaskView ?? "list";

  const activeSort = sorting[0];
  const sortBy = (
    activeSort?.id &&
    ["dueDate", "priority", "updatedAt", "createdAt", "title"].includes(activeSort.id)
      ? activeSort.id
      : "dueDate"
  ) as "dueDate" | "priority" | "updatedAt" | "createdAt" | "title";
  const sortOrder = activeSort?.desc ? "desc" : "asc";

  const effectivePageSize = viewMode === "list" ? (prefsQuery.data?.tablePageSize ?? 25) : 100;

  const tasksQuery = useWorkspaceTasks({
    status: statusFilter,
    priority: priorityFilter,
    viewFilter,
    includeArchived,
    ...(search.trim() ? { search: search.trim() } : {}),
    sortBy,
    sortOrder,
    page: viewMode === "list" ? page : 1,
    pageSize: effectivePageSize,
  });

  const { completeTask, reopenTask, updateTask } = useTaskMutations();

  const tasks = React.useMemo(() => tasksQuery.data?.items ?? [], [tasksQuery.data?.items]);
  const pagedData = tasksQuery.data;

  const handleComplete = React.useCallback(
    async (task: WorkspaceTaskItem) => {
      setActionError(null);
      try {
        await completeTask.mutateAsync({ taskId: task.id, expectedVersion: task.version });
      } catch (err) {
        setActionError(
          err instanceof ApiClientError && err.status === 409
            ? "Task was modified elsewhere. Refreshed list — please retry."
            : mapSafeAuthErrorMessage(err),
        );
        void tasksQuery.refetch();
      }
    },
    [completeTask, tasksQuery],
  );

  const handleReopen = React.useCallback(
    async (task: WorkspaceTaskItem) => {
      setActionError(null);
      try {
        await reopenTask.mutateAsync({ taskId: task.id, expectedVersion: task.version });
      } catch (err) {
        setActionError(
          err instanceof ApiClientError && err.status === 409
            ? "Task was modified elsewhere. Refreshed list — please retry."
            : mapSafeAuthErrorMessage(err),
        );
        void tasksQuery.refetch();
      }
    },
    [reopenTask, tasksQuery],
  );

  const handleKanbanTransition = React.useCallback(
    async (task: WorkspaceTaskItem, nextStatus: WorkspaceTaskStatus) => {
      if (nextStatus === task.status) return;
      setActionError(null);
      try {
        if (nextStatus === "COMPLETED") {
          await completeTask.mutateAsync({ taskId: task.id, expectedVersion: task.version });
        } else if (task.status === "COMPLETED" || task.status === "CANCELLED") {
          await reopenTask.mutateAsync({ taskId: task.id, expectedVersion: task.version });
          if (nextStatus === "IN_PROGRESS") {
            await updateTask.mutateAsync({
              taskId: task.id,
              body: { status: "IN_PROGRESS", expectedVersion: task.version + 1 },
            });
          }
        } else {
          await updateTask.mutateAsync({
            taskId: task.id,
            body: { status: nextStatus, expectedVersion: task.version },
          });
        }
      } catch (err) {
        setActionError(
          err instanceof ApiClientError && err.status === 409
            ? "Task version conflict detected. Reloaded latest task state."
            : mapSafeAuthErrorMessage(err),
        );
        void tasksQuery.refetch();
      }
    },
    [completeTask, reopenTask, tasksQuery, updateTask],
  );

  const handleExportCsv = React.useCallback(() => {
    const header = ["Title", "Status", "Priority", "Category", "Due Date", "Plant", "Overdue"];
    const lines = tasks.map((t) =>
      [
        csvCell(t.title),
        csvCell(t.status),
        csvCell(t.priority),
        csvCell(t.category),
        csvCell(t.dueDate),
        csvCell(t.plantName ?? "Company-Wide"),
        csvCell(t.isOverdue ? "YES" : "NO"),
      ].join(","),
    );
    const csv = [header.join(","), ...lines].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "plantivo-my-tasks.csv";
    a.click();
    URL.revokeObjectURL(url);
  }, [tasks]);

  const columns = React.useMemo<ColumnDef<WorkspaceTaskItem>[]>(
    () => [
      {
        id: "title",
        accessorKey: "title",
        header: "Task",
        enableSorting: true,
        cell: ({ row }) => {
          const t = row.original;
          return (
            <div className="min-w-[200px] space-y-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <Link
                  href={`/tasks/${t.id}`}
                  prefetch={false}
                  className="font-medium text-[var(--plantivo-text-primary)] hover:text-[var(--plantivo-accent)] hover:underline"
                  data-testid={`task-row-link-${t.id}`}
                >
                  {t.title}
                </Link>
                {t.isOverdue ? (
                  <Badge variant="danger" className="text-[10px]">
                    Overdue
                  </Badge>
                ) : null}
                {t.archivedAt ? <Badge variant="neutral">Archived</Badge> : null}
              </div>
              <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--plantivo-text-secondary)]">
                <span>{t.category}</span>
                {t.plantName ? <span>• {t.plantName}</span> : null}
              </div>
            </div>
          );
        },
      },
      {
        id: "priority",
        accessorKey: "priority",
        header: "Priority",
        enableSorting: true,
        cell: ({ row }) => <PriorityBadge priority={row.original.priority} />,
      },
      {
        id: "status",
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => <StatusBadge status={row.original.status} />,
      },
      {
        id: "dueDate",
        accessorKey: "dueDate",
        header: "Due",
        enableSorting: true,
        cell: ({ row }) => {
          const t = row.original;
          if (!t.dueDate && !t.dueAt) {
            return (
              <span className="text-xs text-[var(--plantivo-text-secondary)]">No due date</span>
            );
          }
          return (
            <span className="text-xs tabular-nums text-[var(--plantivo-text-primary)]">
              {t.dueAt
                ? formatWorkspaceDateTime(t.dueAt, { dateFormat, timeFormat, timezone })
                : formatWorkspaceDate(t.dueDate, { dateFormat, timezone, dateOnly: true })}
            </span>
          );
        },
      },
      {
        id: "updatedAt",
        accessorKey: "updatedAt",
        header: "Updated",
        enableSorting: true,
        cell: ({ row }) => (
          <span className="text-xs tabular-nums text-[var(--plantivo-text-secondary)]">
            {formatWorkspaceDateTime(row.original.updatedAt, {
              dateFormat,
              timeFormat,
              timezone,
            })}
          </span>
        ),
      },
      {
        id: "actions",
        header: "Actions",
        enableSorting: false,
        cell: ({ row }) => {
          const t = row.original;
          return (
            <div className="flex items-center gap-1.5">
              {t.status !== "COMPLETED" && t.status !== "CANCELLED" ? (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={completeTask.isPending}
                  onClick={() => void handleComplete(t)}
                  data-testid={`task-complete-btn-${t.id}`}
                >
                  <CheckCircle2 className="size-3.5" />
                  Complete
                </Button>
              ) : null}
              {t.status === "COMPLETED" || t.status === "CANCELLED" ? (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={reopenTask.isPending}
                  onClick={() => void handleReopen(t)}
                  data-testid={`task-reopen-btn-${t.id}`}
                >
                  <RotateCcw className="size-3.5" />
                  Reopen
                </Button>
              ) : null}
              <Link href={`/tasks/${t.id}`} prefetch={false}>
                <Button type="button" size="sm" variant="ghost">
                  Open
                </Button>
              </Link>
            </div>
          );
        },
      },
    ],
    [
      completeTask.isPending,
      dateFormat,
      handleComplete,
      handleReopen,
      reopenTask.isPending,
      timeFormat,
      timezone,
    ],
  );

  const monthCells = React.useMemo(
    () => getMonthGridDays(monthCursor.year, monthCursor.monthIndex),
    [monthCursor.monthIndex, monthCursor.year],
  );

  const tasksByDate = React.useMemo(() => {
    const map = new Map<string, WorkspaceTaskItem[]>();
    for (const t of tasks) {
      const key = t.dueDate;
      if (!key) continue;
      const list = map.get(key) ?? [];
      list.push(t);
      map.set(key, list);
    }
    return map;
  }, [tasks]);

  const monthLabel = React.useMemo(() => {
    return new Intl.DateTimeFormat("en-US", {
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    }).format(new Date(Date.UTC(monthCursor.year, monthCursor.monthIndex, 1)));
  }, [monthCursor.monthIndex, monthCursor.year]);

  const hasFilters =
    viewFilter !== "all" ||
    statusFilter !== "ALL" ||
    priorityFilter !== "ALL" ||
    includeArchived ||
    search.trim().length > 0;

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Personal Productivity"
        title="My Tasks"
        description="Track personal action items, deadlines, and plant-scoped operational follow-ups for the active company."
        testId="tasks-page-heading"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] p-0.5">
              <button
                type="button"
                onClick={() => setViewModeOverride("list")}
                data-testid="task-view-list"
                className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-xs font-medium ${
                  viewMode === "list"
                    ? "bg-[var(--plantivo-primary)] text-white"
                    : "text-[var(--plantivo-text-secondary)] hover:text-[var(--plantivo-text-primary)]"
                }`}
              >
                <ListChecks className="size-3.5" />
                List
              </button>
              <button
                type="button"
                onClick={() => setViewModeOverride("kanban")}
                data-testid="task-view-kanban"
                className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-xs font-medium ${
                  viewMode === "kanban"
                    ? "bg-[var(--plantivo-primary)] text-white"
                    : "text-[var(--plantivo-text-secondary)] hover:text-[var(--plantivo-text-primary)]"
                }`}
              >
                <Columns3 className="size-3.5" />
                Kanban
              </button>
              <button
                type="button"
                onClick={() => setViewModeOverride("calendar")}
                data-testid="task-view-calendar"
                className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-xs font-medium ${
                  viewMode === "calendar"
                    ? "bg-[var(--plantivo-primary)] text-white"
                    : "text-[var(--plantivo-text-secondary)] hover:text-[var(--plantivo-text-primary)]"
                }`}
              >
                <CalendarIcon className="size-3.5" />
                Calendar
              </button>
            </div>
            <Link href="/tasks/new" prefetch={false} data-testid="new-task-link">
              <Button type="button" size="sm">
                <Plus className="size-3.5" />
                New Task
              </Button>
            </Link>
          </div>
        }
      />

      {actionError ? <Alert variant="danger">{actionError}</Alert> : null}

      {/* Focus Tabs */}
      <div
        className="flex flex-wrap items-center gap-1.5"
        role="tablist"
        aria-label="Task focus filters"
      >
        {(
          [
            { id: "all", label: "All Tasks" },
            { id: "today", label: "Due Today" },
            { id: "upcoming", label: "Upcoming (7d)" },
            { id: "overdue", label: "Overdue" },
            { id: "completed", label: "Completed" },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={viewFilter === tab.id}
            onClick={() => {
              setViewFilter(tab.id);
              setPage(1);
            }}
            data-testid={`task-filter-${tab.id}`}
            className={`rounded-md border px-3 py-1.5 text-xs font-medium transition-colors ${
              viewFilter === tab.id
                ? "border-[var(--plantivo-accent)] bg-[var(--plantivo-accent)]/12 text-[var(--plantivo-text-primary)]"
                : "border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] text-[var(--plantivo-text-secondary)] hover:text-[var(--plantivo-text-primary)]"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <FilterBar
        hasActiveFilters={hasFilters}
        onReset={() => {
          setViewFilter("all");
          setStatusFilter("ALL");
          setPriorityFilter("ALL");
          setIncludeArchived(false);
          setSearch("");
          setPage(1);
        }}
        onRefresh={() => void tasksQuery.refetch()}
        isRefreshing={tasksQuery.isFetching}
      >
        <SearchInput
          value={search}
          onChange={(val) => {
            setSearch(val);
            setPage(1);
          }}
          placeholder="Search task title, description, or category..."
          className="w-full sm:w-64"
          testId="tasks-search-input"
        />
        <div className="w-36">
          <SelectField
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as "ALL" | "OPEN" | WorkspaceTaskStatus);
              setPage(1);
            }}
            options={[
              { value: "ALL", label: "All Statuses" },
              { value: "OPEN", label: "Open Only" },
              { value: "TODO", label: "To Do" },
              { value: "IN_PROGRESS", label: "In Progress" },
              { value: "COMPLETED", label: "Completed" },
              { value: "CANCELLED", label: "Cancelled" },
            ]}
          />
        </div>
        <div className="w-36">
          <SelectField
            aria-label="Filter by priority"
            value={priorityFilter}
            onChange={(e) => {
              setPriorityFilter(e.target.value as "ALL" | WorkspaceTaskPriority);
              setPage(1);
            }}
            options={[
              { value: "ALL", label: "All Priorities" },
              { value: "URGENT", label: "Urgent" },
              { value: "HIGH", label: "High" },
              { value: "MEDIUM", label: "Medium" },
              { value: "LOW", label: "Low" },
            ]}
          />
        </div>
        <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-[var(--plantivo-text-secondary)]">
          <input
            type="checkbox"
            checked={includeArchived}
            onChange={(e) => {
              setIncludeArchived(e.target.checked);
              setPage(1);
            }}
            className="rounded border-[var(--plantivo-border)] accent-[var(--plantivo-primary)]"
          />
          Show Archived
        </label>
      </FilterBar>

      {tasksQuery.isError ? (
        <ErrorState
          title="Unable to load personal tasks"
          message={mapSafeAuthErrorMessage(tasksQuery.error)}
          onRetry={() => void tasksQuery.refetch()}
        />
      ) : null}

      {viewMode === "list" ? (
        <div className="space-y-3" data-testid="tasks-list-panel">
          <DataTable
            data={tasks}
            columns={columns}
            compact={density === "compact"}
            stickyHeader
            enableToolbar
            enableColumnVisibilityToggle
            enableColumnReordering
            sorting={sorting}
            onSortingChange={setSorting}
            onExportCsv={tasks.length > 0 ? handleExportCsv : undefined}
            isLoading={tasksQuery.isLoading}
            emptyContent={
              <EmptyState
                title="No tasks found"
                description="Create a personal task to track action items and reminders in your active company."
              />
            }
            testId="tasks-data-table"
          />
          {pagedData && pagedData.total > 0 ? (
            <Pagination
              page={pagedData.page}
              totalPages={pagedData.totalPages}
              total={pagedData.total}
              pageSize={pagedData.pageSize}
              onPageChange={setPage}
            />
          ) : null}
        </div>
      ) : null}

      {viewMode === "kanban" ? (
        <div
          className="grid gap-4 lg:grid-cols-3"
          data-testid="tasks-kanban-board"
          aria-label="Task Kanban board"
        >
          {(
            [
              { status: "TODO", label: "To Do" },
              { status: "IN_PROGRESS", label: "In Progress" },
              { status: "COMPLETED", label: "Completed" },
            ] as const
          ).map((col) => {
            const colTasks = tasks.filter((t) => t.status === col.status);
            return (
              <Card key={col.status} className="flex flex-col">
                <CardHeader className="flex-row items-center justify-between space-y-0 pb-2">
                  <CardTitle className="text-sm">{col.label}</CardTitle>
                  <Badge variant="neutral">{colTasks.length}</Badge>
                </CardHeader>
                <CardContent className="space-y-2.5">
                  {colTasks.length === 0 ? (
                    <p className="rounded-md border border-dashed border-[var(--plantivo-border)] px-3 py-5 text-center text-xs text-[var(--plantivo-text-secondary)]">
                      No tasks in {col.label}
                    </p>
                  ) : (
                    colTasks.map((task) => (
                      <div
                        key={task.id}
                        className="space-y-2 rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface-elevated)] p-3"
                        data-testid={`kanban-card-${task.id}`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <Link
                            href={`/tasks/${task.id}`}
                            prefetch={false}
                            className="text-sm font-medium text-[var(--plantivo-text-primary)] hover:text-[var(--plantivo-accent)] hover:underline"
                          >
                            {task.title}
                          </Link>
                          <PriorityBadge priority={task.priority} />
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--plantivo-text-secondary)]">
                          <span>{task.category}</span>
                          {task.dueDate ? (
                            <span className="tabular-nums">
                              Due{" "}
                              {formatWorkspaceDate(task.dueDate, {
                                dateFormat,
                                timezone,
                                dateOnly: true,
                              })}
                            </span>
                          ) : null}
                          {task.isOverdue ? (
                            <span className="inline-flex items-center gap-1 font-semibold text-[var(--plantivo-danger)]">
                              <AlertTriangle className="size-3" />
                              Overdue
                            </span>
                          ) : null}
                        </div>
                        <div className="flex items-center justify-between gap-2 pt-1">
                          <label className="text-[11px] text-[var(--plantivo-text-secondary)]">
                            <span className="sr-only">Move status for {task.title}</span>
                            <select
                              aria-label={`Change status for ${task.title}`}
                              value={task.status}
                              onChange={(e) =>
                                void handleKanbanTransition(
                                  task,
                                  e.target.value as WorkspaceTaskStatus,
                                )
                              }
                              data-testid={`kanban-move-${task.id}`}
                              className="h-7 rounded border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] px-2 text-[11px] text-[var(--plantivo-text-primary)]"
                            >
                              <option value="TODO">To Do</option>
                              <option value="IN_PROGRESS">In Progress</option>
                              <option value="COMPLETED">Completed</option>
                            </select>
                          </label>
                          <Link
                            href={`/tasks/${task.id}`}
                            prefetch={false}
                            className="text-[11px] font-medium text-[var(--plantivo-accent)] hover:underline"
                          >
                            Details
                          </Link>
                        </div>
                      </div>
                    ))
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      ) : null}

      {viewMode === "calendar" ? (
        <Card data-testid="tasks-calendar-panel">
          <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 space-y-0">
            <CardTitle className="text-sm">{monthLabel}</CardTitle>
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() =>
                  setMonthCursor((prev) =>
                    prev.monthIndex === 0
                      ? { year: prev.year - 1, monthIndex: 11 }
                      : { year: prev.year, monthIndex: prev.monthIndex - 1 },
                  )
                }
              >
                <ChevronLeft className="size-3.5" />
                Prev
              </Button>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => {
                  const now = new Date();
                  setMonthCursor({ year: now.getUTCFullYear(), monthIndex: now.getUTCMonth() });
                }}
              >
                Today
              </Button>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() =>
                  setMonthCursor((prev) =>
                    prev.monthIndex === 11
                      ? { year: prev.year + 1, monthIndex: 0 }
                      : { year: prev.year, monthIndex: prev.monthIndex + 1 },
                  )
                }
              >
                Next
                <ChevronRight className="size-3.5" />
              </Button>
            </div>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <div className="min-w-[640px]">
              <div className="grid grid-cols-7 border-b border-[var(--plantivo-border)] pb-1.5 text-center text-[11px] font-semibold text-[var(--plantivo-text-secondary)]">
                {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
                  <div key={d}>{d}</div>
                ))}
              </div>
              <div className="grid grid-cols-7 border-l border-[var(--plantivo-border)]">
                {monthCells.map((cell) => {
                  const cellTasks = tasksByDate.get(cell.dateStr) ?? [];
                  return (
                    <div
                      key={cell.dateStr}
                      className={`min-h-[88px] border-b border-r border-[var(--plantivo-border)] p-1.5 ${
                        cell.inMonth
                          ? "bg-[var(--plantivo-surface)]"
                          : "bg-[var(--plantivo-surface-elevated)]/60 opacity-60"
                      }`}
                    >
                      <div className="mb-1 text-[11px] font-semibold tabular-nums text-[var(--plantivo-text-secondary)]">
                        {cell.dayNum}
                      </div>
                      <div className="space-y-1">
                        {cellTasks.slice(0, 3).map((t) => (
                          <Link
                            key={t.id}
                            href={`/tasks/${t.id}`}
                            prefetch={false}
                            className={`block truncate rounded px-1.5 py-0.5 text-[10px] font-medium ${
                              t.isOverdue
                                ? "bg-rose-500/15 text-[var(--plantivo-danger)]"
                                : t.status === "COMPLETED"
                                  ? "bg-emerald-500/15 text-[var(--plantivo-success)] line-through"
                                  : "bg-[var(--plantivo-accent)]/15 text-[var(--plantivo-text-primary)]"
                            }`}
                          >
                            {t.title}
                          </Link>
                        ))}
                        {cellTasks.length > 3 ? (
                          <span className="block text-[10px] text-[var(--plantivo-text-secondary)]">
                            +{cellTasks.length - 3} more
                          </span>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
