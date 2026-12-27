"use client";

import { ApiClientError } from "@plantivo/api-client";
import type { WorkspaceTaskPriority, WorkspaceTaskStatus } from "@plantivo/contracts";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ConfirmDialog,
  DateInput,
  ErrorState,
  FormField,
  FormSection,
  Input,
  LoadingSkeleton,
  PageHeader,
  PriorityBadge,
  SelectField,
  StatusBadge,
  SubmitButton,
  TextareaInput,
  TimeInput,
  Timeline,
  mapSafeAuthErrorMessage,
} from "@plantivo/ui";
import { updateTaskSchema } from "@plantivo/validation";
import { Archive, ArrowLeft, Ban, CheckCircle2, RefreshCw, RotateCcw } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import * as React from "react";

import {
  useTaskMutations,
  useWorkspacePlants,
  useWorkspaceTaskDetail,
  useWorkspaceTaskHistory,
} from "../../hooks/use-workspace";
import { formatWorkspaceDateTime } from "../../lib/workspace-theme";
import { useWorkspaceUi } from "../../providers/workspace-context";

function isoToLocalTimeInput(iso: string | null): string {
  if (!iso) return "";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "";
  const hh = String(dt.getHours()).padStart(2, "0");
  const mm = String(dt.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

function isoToLocalDateInput(iso: string | null): string {
  if (!iso) return "";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "";
  const yyyy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, "0");
  const dd = String(dt.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function combineDateTimeToIso(dateStr: string, timeStr: string): string | null {
  if (!dateStr.trim()) return null;
  const dt = new Date(`${dateStr.trim()}T${timeStr.trim() || "09:00"}:00`);
  if (Number.isNaN(dt.getTime())) return null;
  return dt.toISOString();
}

export function TaskDetailView({ taskId }: { taskId: string }) {
  const router = useRouter();
  const detailQuery = useWorkspaceTaskDetail(taskId);
  const historyQuery = useWorkspaceTaskHistory(taskId);
  const plantsQuery = useWorkspacePlants();
  const { updateTask, completeTask, reopenTask, cancelTask, archiveTask } = useTaskMutations();
  const { timezone, dateFormat, timeFormat, setHasUnsavedChanges } = useWorkspaceUi();

  const task = detailQuery.data;

  const [title, setTitle] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [priority, setPriority] = React.useState<WorkspaceTaskPriority>("MEDIUM");
  const [status, setStatus] = React.useState<WorkspaceTaskStatus>("TODO");
  const [category, setCategory] = React.useState("GENERAL");
  const [plantId, setPlantId] = React.useState("");
  const [startDate, setStartDate] = React.useState("");
  const [dueDate, setDueDate] = React.useState("");
  const [dueTime, setDueTime] = React.useState("");
  const [reminderDate, setReminderDate] = React.useState("");
  const [reminderTime, setReminderTime] = React.useState("");
  const [dirty, setDirty] = React.useState(false);

  const [conflictBanner, setConflictBanner] = React.useState(false);
  const [feedbackError, setFeedbackError] = React.useState<string | null>(null);
  const [feedbackSuccess, setFeedbackSuccess] = React.useState<string | null>(null);
  const [confirmCancelOpen, setConfirmCancelOpen] = React.useState(false);
  const [confirmArchiveOpen, setConfirmArchiveOpen] = React.useState(false);

  const hydrateFromTask = React.useCallback((t: NonNullable<typeof task>) => {
    setTitle(t.title);
    setDescription(t.description ?? "");
    setPriority(t.priority);
    setStatus(t.status);
    setCategory(t.category);
    setPlantId(t.plantId ?? "");
    setStartDate(t.startDate ?? "");
    setDueDate(t.dueDate ?? "");
    setDueTime(isoToLocalTimeInput(t.dueAt));
    setReminderDate(isoToLocalDateInput(t.reminderAt));
    setReminderTime(isoToLocalTimeInput(t.reminderAt));
    setDirty(false);
  }, []);

  const loadedVersionRef = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (!task) return;
    const key = `${task.id}:${task.version}`;
    if (loadedVersionRef.current !== key && !dirty) {
      loadedVersionRef.current = key;
      hydrateFromTask(task);
    }
  }, [dirty, hydrateFromTask, task]);

  React.useEffect(() => {
    setHasUnsavedChanges(dirty);
    return () => setHasUnsavedChanges(false);
  }, [dirty, setHasUnsavedChanges]);

  if (detailQuery.isLoading) {
    return <LoadingSkeleton rows={6} variant="detail" />;
  }

  if (detailQuery.isError || !task) {
    return (
      <div className="space-y-4">
        <Link href="/tasks" prefetch={false}>
          <Button type="button" variant="secondary" size="sm">
            <ArrowLeft className="size-3.5" />
            Back to Tasks
          </Button>
        </Link>
        <ErrorState
          title="Task unavailable"
          message={mapSafeAuthErrorMessage(detailQuery.error)}
          onRetry={() => void detailQuery.refetch()}
        />
      </div>
    );
  }

  const availablePlants = plantsQuery.data?.availablePlants ?? [];
  const consolidatedAllowed = plantsQuery.data?.consolidatedAllowed ?? false;
  const plantOptions = [
    ...(consolidatedAllowed ? [{ value: "", label: "Company-Wide (All Plants)" }] : []),
    ...availablePlants.map((p) => ({
      value: p.plantId,
      label: `${p.name} (${p.plantCode})`,
    })),
  ];

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!task) return;
    setFeedbackError(null);
    setFeedbackSuccess(null);
    setConflictBanner(false);

    const normalizedDueDate = dueDate.trim() || null;
    const normalizedDueAt =
      normalizedDueDate && dueTime.trim() ? combineDateTimeToIso(normalizedDueDate, dueTime) : null;
    const normalizedReminderAt = reminderDate.trim()
      ? combineDateTimeToIso(reminderDate, reminderTime || "09:00")
      : null;

    const payload = {
      title,
      description: description.trim() ? description.trim() : null,
      priority,
      status,
      category: category.trim() || "GENERAL",
      plantId: plantId || null,
      startDate: startDate.trim() || null,
      dueDate: normalizedDueDate,
      dueAt: normalizedDueAt,
      reminderAt: normalizedReminderAt,
      expectedVersion: task.version,
    };

    const parsed = updateTaskSchema.safeParse(payload);
    if (!parsed.success) {
      setFeedbackError(parsed.error.issues[0]?.message ?? "Invalid task field updates.");
      return;
    }

    try {
      const updated = await updateTask.mutateAsync({
        taskId: task.id,
        body: {
          title,
          description: description.trim() ? description.trim() : null,
          priority,
          status,
          category: category.trim() || "GENERAL",
          plantId: plantId || null,
          startDate: startDate.trim() || null,
          dueDate: normalizedDueDate,
          dueAt: normalizedDueAt,
          reminderAt: normalizedReminderAt,
          expectedVersion: task.version,
        },
      });
      hydrateFromTask(updated);
      loadedVersionRef.current = `${updated.id}:${updated.version}`;
      setFeedbackSuccess("Task changes saved.");
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 409) {
        setConflictBanner(true);
      } else {
        setFeedbackError(mapSafeAuthErrorMessage(err));
      }
    }
  }

  async function runQuickTransition(action: "complete" | "reopen" | "cancel" | "archive") {
    if (!task) return;
    setFeedbackError(null);
    setFeedbackSuccess(null);
    setConflictBanner(false);
    try {
      if (action === "complete") {
        const updated = await completeTask.mutateAsync({
          taskId: task.id,
          expectedVersion: task.version,
        });
        hydrateFromTask(updated);
        loadedVersionRef.current = `${updated.id}:${updated.version}`;
        setFeedbackSuccess("Task marked completed.");
      } else if (action === "reopen") {
        const updated = await reopenTask.mutateAsync({
          taskId: task.id,
          expectedVersion: task.version,
        });
        hydrateFromTask(updated);
        loadedVersionRef.current = `${updated.id}:${updated.version}`;
        setFeedbackSuccess("Task reopened.");
      } else if (action === "cancel") {
        const updated = await cancelTask.mutateAsync({
          taskId: task.id,
          expectedVersion: task.version,
        });
        hydrateFromTask(updated);
        loadedVersionRef.current = `${updated.id}:${updated.version}`;
        setConfirmCancelOpen(false);
        setFeedbackSuccess("Task cancelled.");
      } else {
        await archiveTask.mutateAsync({
          taskId: task.id,
          expectedVersion: task.version,
        });
        setConfirmArchiveOpen(false);
        setDirty(false);
        router.push("/tasks");
      }
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 409) {
        setConflictBanner(true);
      } else {
        setFeedbackError(mapSafeAuthErrorMessage(err));
      }
    }
  }

  const timelineItems = (historyQuery.data ?? []).map((item) => ({
    id: item.id,
    title: item.action.replace(/_/g, " "),
    status: item.toStatus ?? undefined,
    subtitle:
      item.fromStatus && item.toStatus && item.fromStatus !== item.toStatus
        ? `Status moved from ${item.fromStatus} to ${item.toStatus}`
        : undefined,
    timestamp: item.createdAt,
    actor: item.actorName,
  }));

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Personal Task Detail"
        title={task.title}
        badge={
          <div className="flex flex-wrap items-center gap-1.5">
            <StatusBadge status={task.status} />
            <PriorityBadge priority={task.priority} />
            {task.isOverdue ? <Badge variant="danger">Overdue</Badge> : null}
            {task.archivedAt ? <Badge variant="neutral">Archived</Badge> : null}
          </div>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link href="/tasks" prefetch={false}>
              <Button type="button" variant="secondary" size="sm">
                <ArrowLeft className="size-3.5" />
                Back to Tasks
              </Button>
            </Link>
            {task.status !== "COMPLETED" && task.status !== "CANCELLED" ? (
              <Button
                type="button"
                size="sm"
                onClick={() => void runQuickTransition("complete")}
                disabled={completeTask.isPending}
                data-testid="detail-complete-task-btn"
              >
                <CheckCircle2 className="size-3.5" />
                Complete
              </Button>
            ) : null}
            {task.status === "COMPLETED" || task.status === "CANCELLED" ? (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => void runQuickTransition("reopen")}
                disabled={reopenTask.isPending}
                data-testid="detail-reopen-task-btn"
              >
                <RotateCcw className="size-3.5" />
                Reopen
              </Button>
            ) : null}
            {task.status !== "CANCELLED" && !task.archivedAt ? (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => setConfirmCancelOpen(true)}
                data-testid="detail-cancel-task-btn"
              >
                <Ban className="size-3.5" />
                Cancel Task
              </Button>
            ) : null}
            {!task.archivedAt ? (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setConfirmArchiveOpen(true)}
                data-testid="detail-archive-task-btn"
              >
                <Archive className="size-3.5" />
                Archive
              </Button>
            ) : null}
          </div>
        }
      />

      {conflictBanner ? (
        <Alert variant="warning" className="flex flex-wrap items-center justify-between gap-2">
          <span>
            This task was updated elsewhere (version conflict). Reload the latest version before
            applying edits.
          </span>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={() => {
              setConflictBanner(false);
              setDirty(false);
              loadedVersionRef.current = null;
              void detailQuery.refetch();
            }}
            data-testid="task-conflict-reload-btn"
          >
            <RefreshCw className="size-3.5" />
            Reload Latest Version
          </Button>
        </Alert>
      ) : null}

      {feedbackError ? <Alert variant="danger">{feedbackError}</Alert> : null}
      {feedbackSuccess ? <Alert variant="success">{feedbackSuccess}</Alert> : null}

      <div className="grid gap-5 lg:grid-cols-12">
        <form onSubmit={(e) => void handleSave(e)} className="space-y-4 lg:col-span-8">
          <FormSection title="Edit Task" description="Update schedule, priority, and notes.">
            <FormField label="Task Title" htmlFor="edit-task-title" required>
              <Input
                id="edit-task-title"
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value);
                  setDirty(true);
                }}
                data-testid="detail-title-input"
              />
            </FormField>

            <FormField label="Description" htmlFor="edit-task-desc">
              <TextareaInput
                id="edit-task-desc"
                rows={4}
                value={description}
                onChange={(e) => {
                  setDescription(e.target.value);
                  setDirty(true);
                }}
              />
            </FormField>

            <div className="grid gap-3 sm:grid-cols-3">
              <FormField label="Priority" htmlFor="edit-task-priority">
                <SelectField
                  id="edit-task-priority"
                  value={priority}
                  onChange={(e) => {
                    setPriority(e.target.value as WorkspaceTaskPriority);
                    setDirty(true);
                  }}
                  options={[
                    { value: "LOW", label: "Low" },
                    { value: "MEDIUM", label: "Medium" },
                    { value: "HIGH", label: "High" },
                    { value: "URGENT", label: "Urgent" },
                  ]}
                />
              </FormField>

              <FormField label="Status" htmlFor="edit-task-status">
                <SelectField
                  id="edit-task-status"
                  value={status}
                  onChange={(e) => {
                    setStatus(e.target.value as WorkspaceTaskStatus);
                    setDirty(true);
                  }}
                  options={[
                    { value: "TODO", label: "To Do" },
                    { value: "IN_PROGRESS", label: "In Progress" },
                    { value: "COMPLETED", label: "Completed" },
                    { value: "CANCELLED", label: "Cancelled" },
                  ]}
                />
              </FormField>

              <FormField label="Category" htmlFor="edit-task-category">
                <Input
                  id="edit-task-category"
                  value={category}
                  onChange={(e) => {
                    setCategory(e.target.value);
                    setDirty(true);
                  }}
                />
              </FormField>
            </div>

            <FormField label="Plant Scope" htmlFor="edit-task-plant">
              <SelectField
                id="edit-task-plant"
                disabled={!consolidatedAllowed && availablePlants.length <= 1}
                value={plantId}
                onChange={(e) => {
                  setPlantId(e.target.value);
                  setDirty(true);
                }}
                options={
                  plantOptions.length > 0
                    ? plantOptions
                    : [{ value: "", label: task.plantName ?? "Company-Wide" }]
                }
              />
            </FormField>

            <div className="grid gap-3 sm:grid-cols-3">
              <FormField label="Start Date" htmlFor="edit-task-start">
                <DateInput
                  id="edit-task-start"
                  value={startDate}
                  onChange={(e) => {
                    setStartDate(e.target.value);
                    setDirty(true);
                  }}
                />
              </FormField>
              <FormField label="Due Date" htmlFor="edit-task-due">
                <DateInput
                  id="edit-task-due"
                  value={dueDate}
                  onChange={(e) => {
                    setDueDate(e.target.value);
                    setDirty(true);
                  }}
                />
              </FormField>
              <FormField label="Due Time" htmlFor="edit-task-due-time">
                <TimeInput
                  id="edit-task-due-time"
                  value={dueTime}
                  onChange={(e) => {
                    setDueTime(e.target.value);
                    setDirty(true);
                  }}
                />
              </FormField>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <FormField label="Reminder Date" htmlFor="edit-task-rem-date">
                <DateInput
                  id="edit-task-rem-date"
                  value={reminderDate}
                  onChange={(e) => {
                    setReminderDate(e.target.value);
                    setDirty(true);
                  }}
                />
              </FormField>
              <FormField label="Reminder Time" htmlFor="edit-task-rem-time">
                <TimeInput
                  id="edit-task-rem-time"
                  value={reminderTime}
                  onChange={(e) => {
                    setReminderTime(e.target.value);
                    setDirty(true);
                  }}
                />
              </FormField>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <SubmitButton
                isPending={updateTask.isPending}
                pendingLabel="Saving..."
                disabled={!dirty}
                data-testid="detail-save-task-btn"
              >
                Save Changes
              </SubmitButton>
            </div>
          </FormSection>
        </form>

        <div className="space-y-4 lg:col-span-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-sm">Metadata</CardTitle>
              <CardDescription>Scope and revision control</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2 text-xs">
              <div className="flex justify-between gap-2">
                <span className="text-[var(--plantivo-text-secondary)]">Version</span>
                <span className="font-mono font-semibold text-[var(--plantivo-text-primary)]">
                  v{task.version}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[var(--plantivo-text-secondary)]">Plant Scope</span>
                <span className="font-medium text-[var(--plantivo-text-primary)]">
                  {task.plantName ?? "Company-Wide"}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[var(--plantivo-text-secondary)]">Created</span>
                <span className="tabular-nums text-[var(--plantivo-text-primary)]">
                  {formatWorkspaceDateTime(task.createdAt, { dateFormat, timeFormat, timezone })}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[var(--plantivo-text-secondary)]">Updated</span>
                <span className="tabular-nums text-[var(--plantivo-text-primary)]">
                  {formatWorkspaceDateTime(task.updatedAt, { dateFormat, timeFormat, timezone })}
                </span>
              </div>
              {task.completedAt ? (
                <div className="flex justify-between gap-2">
                  <span className="text-[var(--plantivo-text-secondary)]">Completed</span>
                  <span className="tabular-nums text-[var(--plantivo-success)]">
                    {formatWorkspaceDateTime(task.completedAt, {
                      dateFormat,
                      timeFormat,
                      timezone,
                    })}
                  </span>
                </div>
              ) : null}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-sm">Task Audit History</CardTitle>
            </CardHeader>
            <CardContent>
              <Timeline items={timelineItems} />
            </CardContent>
          </Card>
        </div>
      </div>

      <ConfirmDialog
        open={confirmCancelOpen}
        onOpenChange={setConfirmCancelOpen}
        title="Cancel Task"
        description="Cancelled tasks remain in audit history and suppress pending reminder notifications. You can reopen it later if needed."
        confirmLabel="Cancel Task"
        confirmVariant="danger"
        isPending={cancelTask.isPending}
        onConfirm={() => void runQuickTransition("cancel")}
      />

      <ConfirmDialog
        open={confirmArchiveOpen}
        onOpenChange={setConfirmArchiveOpen}
        title="Archive Task"
        description="Archive this personal task from active task lists? Archived tasks remain accessible when 'Show Archived' is enabled."
        confirmLabel="Archive Task"
        isPending={archiveTask.isPending}
        onConfirm={() => void runQuickTransition("archive")}
      />
    </div>
  );
}
