"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import {
  Alert,
  Button,
  DateInput,
  FormField,
  FormSection,
  Input,
  PageHeader,
  SelectField,
  SubmitButton,
  TextareaInput,
  TimeInput,
  mapSafeAuthErrorMessage,
} from "@plantivo/ui";
import { createTaskSchema } from "@plantivo/validation";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import * as React from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { useTenantAuth } from "../../hooks/use-tenant-auth";
import { useTaskMutations, useWorkspacePlants } from "../../hooks/use-workspace";
import { useWorkspaceUi } from "../../providers/workspace-context";

const taskFormUiSchema = z.object({
  title: z.string().trim().min(1, "Task title is required.").max(180),
  description: z.string().max(4000).optional(),
  priority: z.enum(["LOW", "MEDIUM", "HIGH", "URGENT"]),
  status: z.enum(["TODO", "IN_PROGRESS"]),
  category: z.string().trim().min(1).max(48),
  labelsText: z.string().max(300).optional(),
  plantId: z.string().optional(),
  startDate: z.string().optional(),
  dueDate: z.string().optional(),
  dueTime: z.string().optional(),
  reminderDate: z.string().optional(),
  reminderTime: z.string().optional(),
});

type TaskFormValues = z.infer<typeof taskFormUiSchema>;

function combineDateTimeToIso(
  dateStr: string | undefined,
  timeStr: string | undefined,
): string | null {
  if (!dateStr || !dateStr.trim()) return null;
  const normalizedTime = timeStr && timeStr.trim() ? timeStr.trim() : "09:00";
  const localDt = new Date(`${dateStr.trim()}T${normalizedTime}:00`);
  if (Number.isNaN(localDt.getTime())) return null;
  return localDt.toISOString();
}

export function TaskFormView() {
  const router = useRouter();
  const { data: me } = useTenantAuth();
  const plantsQuery = useWorkspacePlants();
  const { createTask } = useTaskMutations();
  const { setHasUnsavedChanges } = useWorkspaceUi();
  const [submitError, setSubmitError] = React.useState<string | null>(null);

  const defaultPlantId = me?.activePlant?.plantId ?? "";

  const form = useForm<TaskFormValues>({
    resolver: zodResolver(taskFormUiSchema),
    defaultValues: {
      title: "",
      description: "",
      priority: "MEDIUM",
      status: "TODO",
      category: "GENERAL",
      labelsText: "",
      plantId: defaultPlantId,
      startDate: "",
      dueDate: "",
      dueTime: "",
      reminderDate: "",
      reminderTime: "",
    },
  });

  const isDirty = form.formState.isDirty;
  React.useEffect(() => {
    setHasUnsavedChanges(isDirty);
    return () => setHasUnsavedChanges(false);
  }, [isDirty, setHasUnsavedChanges]);

  const availablePlants = React.useMemo(
    () => plantsQuery.data?.availablePlants ?? [],
    [plantsQuery.data?.availablePlants],
  );
  const consolidatedAllowed = plantsQuery.data?.consolidatedAllowed ?? false;

  const plantOptions = React.useMemo(() => {
    const items = availablePlants.map((p) => ({
      value: p.plantId,
      label: `${p.name} (${p.plantCode})`,
    }));
    if (consolidatedAllowed) {
      return [{ value: "", label: "Company-Wide (All Plants)" }, ...items];
    }
    return items.length > 0 ? items : [{ value: "", label: "Active Workspace Scope" }];
  }, [availablePlants, consolidatedAllowed]);

  const onSubmit = form.handleSubmit(async (values) => {
    setSubmitError(null);
    const labels = (values.labelsText ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    const dueDate = values.dueDate?.trim() || null;
    const dueAt =
      dueDate && values.dueTime?.trim() ? combineDateTimeToIso(dueDate, values.dueTime) : null;
    const reminderAt = values.reminderDate?.trim()
      ? combineDateTimeToIso(values.reminderDate, values.reminderTime || "09:00")
      : null;

    const candidate = {
      title: values.title,
      description: values.description?.trim() ? values.description.trim() : null,
      priority: values.priority,
      status: values.status,
      category: values.category || "GENERAL",
      labels,
      plantId: values.plantId ? values.plantId : null,
      startDate: values.startDate?.trim() ? values.startDate.trim() : null,
      dueDate,
      dueAt,
      reminderAt,
      ...(me?.activeCompany?.companyId ? { expectedCompanyId: me.activeCompany.companyId } : {}),
    };

    const parsed = createTaskSchema.safeParse(candidate);
    if (!parsed.success) {
      setSubmitError(parsed.error.issues[0]?.message ?? "Invalid task configuration.");
      return;
    }

    try {
      const created = await createTask.mutateAsync({
        title: parsed.data.title,
        priority: parsed.data.priority,
        status: parsed.data.status,
        category: parsed.data.category,
        labels: parsed.data.labels,
        description: parsed.data.description ?? null,
        plantId: parsed.data.plantId ?? null,
        startDate: parsed.data.startDate ?? null,
        dueDate: parsed.data.dueDate ?? null,
        dueAt: parsed.data.dueAt ?? null,
        reminderAt: parsed.data.reminderAt ?? null,
        ...(parsed.data.expectedCompanyId
          ? { expectedCompanyId: parsed.data.expectedCompanyId }
          : {}),
      });
      setHasUnsavedChanges(false);
      router.push(`/tasks/${created.id}`);
    } catch (err) {
      setSubmitError(mapSafeAuthErrorMessage(err));
    }
  });

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Personal Productivity"
        title="Create Personal Task"
        description="Add a personal action item scoped to your active legal company and optional plant context."
        actions={
          <Link href="/tasks" prefetch={false}>
            <Button type="button" variant="secondary" size="sm">
              <ArrowLeft className="size-3.5" />
              Back to Tasks
            </Button>
          </Link>
        }
      />

      {submitError ? <Alert variant="danger">{submitError}</Alert> : null}

      <form onSubmit={(e) => void onSubmit(e)} className="max-w-3xl space-y-4" noValidate>
        <FormSection
          title="Task Details"
          description="Plain text task title, priority, classification, and scope."
        >
          <FormField
            label="Task Title"
            htmlFor="task-title"
            required
            error={form.formState.errors.title?.message}
          >
            <Input
              id="task-title"
              placeholder="e.g. Review monthly raw material dispatch schedule"
              data-testid="task-title-input"
              {...form.register("title")}
            />
          </FormField>

          <FormField
            label="Description"
            htmlFor="task-description"
            hint="Plain text only. Executable HTML tags are rejected."
            error={form.formState.errors.description?.message}
          >
            <TextareaInput
              id="task-description"
              rows={4}
              placeholder="Optional checklist context or action notes..."
              data-testid="task-description-input"
              {...form.register("description")}
            />
          </FormField>

          <div className="grid gap-3 sm:grid-cols-3">
            <FormField label="Priority" htmlFor="task-priority" required>
              <SelectField
                id="task-priority"
                data-testid="task-priority-select"
                options={[
                  { value: "LOW", label: "Low" },
                  { value: "MEDIUM", label: "Medium" },
                  { value: "HIGH", label: "High" },
                  { value: "URGENT", label: "Urgent" },
                ]}
                {...form.register("priority")}
              />
            </FormField>

            <FormField label="Initial Status" htmlFor="task-status" required>
              <SelectField
                id="task-status"
                options={[
                  { value: "TODO", label: "To Do" },
                  { value: "IN_PROGRESS", label: "In Progress" },
                ]}
                {...form.register("status")}
              />
            </FormField>

            <FormField
              label="Category"
              htmlFor="task-category"
              error={form.formState.errors.category?.message}
            >
              <Input id="task-category" placeholder="GENERAL" {...form.register("category")} />
            </FormField>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <FormField
              label="Labels"
              htmlFor="task-labels"
              hint="Optional comma-separated tags (e.g. dispatch, inspection)"
            >
              <Input
                id="task-labels"
                placeholder="operations, review"
                {...form.register("labelsText")}
              />
            </FormField>

            <FormField
              label="Authorized Plant Scope"
              htmlFor="task-plant"
              hint={
                consolidatedAllowed
                  ? "Optional plant assignment within the active company."
                  : "Restricted to your assigned plant authorization."
              }
            >
              <SelectField
                id="task-plant"
                disabled={!consolidatedAllowed && availablePlants.length <= 1}
                options={plantOptions}
                {...form.register("plantId")}
              />
            </FormField>
          </div>
        </FormSection>

        <FormSection
          title="Schedule & Reminder"
          description="Set optional start date, due date/time, and automated reminder delivery."
        >
          <div className="grid gap-3 sm:grid-cols-3">
            <FormField label="Start Date" htmlFor="task-start-date">
              <DateInput id="task-start-date" {...form.register("startDate")} />
            </FormField>
            <FormField label="Due Date" htmlFor="task-due-date">
              <DateInput
                id="task-due-date"
                data-testid="task-due-date-input"
                {...form.register("dueDate")}
              />
            </FormField>
            <FormField
              label="Due Time (optional)"
              htmlFor="task-due-time"
              hint="Requires a due date"
            >
              <TimeInput id="task-due-time" {...form.register("dueTime")} />
            </FormField>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <FormField label="Reminder Date" htmlFor="task-reminder-date">
              <DateInput id="task-reminder-date" {...form.register("reminderDate")} />
            </FormField>
            <FormField label="Reminder Time" htmlFor="task-reminder-time">
              <TimeInput id="task-reminder-time" {...form.register("reminderTime")} />
            </FormField>
          </div>
        </FormSection>

        <div className="flex items-center justify-end gap-2">
          <Link href="/tasks" prefetch={false}>
            <Button type="button" variant="secondary">
              Cancel
            </Button>
          </Link>
          <SubmitButton
            isPending={createTask.isPending}
            pendingLabel="Creating Task..."
            data-testid="task-submit-btn"
          >
            Create Task
          </SubmitButton>
        </div>
      </form>
    </div>
  );
}
