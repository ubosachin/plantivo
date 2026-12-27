"use client";

import { ApiClientError } from "@plantivo/api-client";
import type {
  CalendarViewMode,
  WorkspaceCalendarEventItem,
  WorkspaceCalendarEventType,
  WorkspaceTaskItem,
} from "@plantivo/contracts";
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
  EmptyState,
  ErrorState,
  FormDrawer,
  FormField,
  Input,
  PageHeader,
  SelectField,
  StatusBadge,
  SubmitButton,
  SwitchField,
  TextareaInput,
  TimeInput,
  mapSafeAuthErrorMessage,
} from "@plantivo/ui";
import { createCalendarEventSchema, updateCalendarEventSchema } from "@plantivo/validation";
import {
  Ban,
  Calendar as CalendarIcon,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Clock,
  MapPin,
  Plus,
} from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import * as React from "react";

import { useTenantAuth } from "../../hooks/use-tenant-auth";
import {
  useCalendarEvents,
  useCalendarMutations,
  useWorkspacePlants,
  useWorkspacePreferences,
  useWorkspaceTasks,
} from "../../hooks/use-workspace";
import { formatWorkspaceDate, formatWorkspaceDateTime } from "../../lib/workspace-theme";
import { useWorkspaceUi } from "../../providers/workspace-context";

const EVENT_COLORS = [
  { hex: "#14B88A", label: "Plantivo Emerald" },
  { hex: "#123B36", label: "Forest" },
  { hex: "#2563EB", label: "Cobalt" },
  { hex: "#B45309", label: "Amber" },
  { hex: "#B91C1C", label: "Crimson" },
] as const;

function toTzYmd(dt: Date, timezone: string): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone || "UTC",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(dt);
  } catch {
    return dt.toISOString().slice(0, 10);
  }
}

function addDaysYmd(ymd: string, delta: number): string {
  const dt = new Date(`${ymd}T00:00:00.000Z`);
  return new Date(dt.getTime() + delta * 86_400_000).toISOString().slice(0, 10);
}

function eventCoversDate(ev: WorkspaceCalendarEventItem, ymd: string, timezone: string): boolean {
  if (ev.allDay && ev.startDate && ev.endDate) {
    return ymd >= ev.startDate && ymd <= ev.endDate;
  }
  if (ev.startsAt) {
    const startYmd = toTzYmd(new Date(ev.startsAt), timezone);
    const endYmd = ev.endsAt ? toTzYmd(new Date(ev.endsAt), timezone) : startYmd;
    return ymd >= startYmd && ymd <= endYmd;
  }
  return false;
}

function combineDateTimeToIso(dateStr: string, timeStr: string): string | null {
  if (!dateStr.trim()) return null;
  const dt = new Date(`${dateStr.trim()}T${timeStr.trim() || "09:00"}:00`);
  if (Number.isNaN(dt.getTime())) return null;
  return dt.toISOString();
}

function isoToLocalDate(iso: string | null): string {
  if (!iso) return "";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "";
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
}

function isoToLocalTime(iso: string | null): string {
  if (!iso) return "";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "";
  return `${String(dt.getHours()).padStart(2, "0")}:${String(dt.getMinutes()).padStart(2, "0")}`;
}

export function CalendarView() {
  const searchParams = useSearchParams();
  const autoOpenNew = searchParams.get("new") === "1";

  const { data: me } = useTenantAuth();
  const prefsQuery = useWorkspacePreferences();
  const plantsQuery = useWorkspacePlants();
  const { createEvent, updateEvent, cancelEvent } = useCalendarMutations();
  const { timezone, dateFormat, timeFormat } = useWorkspaceUi();

  const [viewModeOverride, setViewModeOverride] = React.useState<CalendarViewMode | null>(null);
  const viewMode: CalendarViewMode =
    viewModeOverride ?? prefsQuery.data?.defaultCalendarView ?? "month";

  const [anchorYmd, setAnchorYmd] = React.useState<string>(() => toTzYmd(new Date(), "UTC"));
  const [selectedYmd, setSelectedYmd] = React.useState<string>(() => toTzYmd(new Date(), "UTC"));
  const [includeCancelled, setIncludeCancelled] = React.useState(false);

  const [drawerOpen, setDrawerOpen] = React.useState(false);
  const [editingEvent, setEditingEvent] = React.useState<WorkspaceCalendarEventItem | null>(null);
  const [confirmCancelEvent, setConfirmCancelEvent] = React.useState(false);

  // Drawer form state
  const [title, setTitle] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [eventType, setEventType] = React.useState<WorkspaceCalendarEventType>("PERSONAL");
  const [allDay, setAllDay] = React.useState(false);
  const [startDate, setStartDate] = React.useState(() => toTzYmd(new Date(), "UTC"));
  const [endDate, setEndDate] = React.useState(() => toTzYmd(new Date(), "UTC"));
  const [startTime, setStartTime] = React.useState("09:00");
  const [endTime, setEndTime] = React.useState("10:00");
  const [location, setLocation] = React.useState("");
  const [color, setColor] = React.useState("#14B88A");
  const [plantId, setPlantId] = React.useState("");
  const [reminderDate, setReminderDate] = React.useState("");
  const [reminderTime, setReminderTime] = React.useState("");
  const [formError, setFormError] = React.useState<string | null>(null);
  const [pageBanner, setPageBanner] = React.useState<string | null>(null);

  const openCreateDrawer = React.useCallback(
    (prefillYmd?: string) => {
      const targetDay = prefillYmd ?? selectedYmd;
      setEditingEvent(null);
      setTitle("");
      setDescription("");
      setEventType("PERSONAL");
      setAllDay(false);
      setStartDate(targetDay);
      setEndDate(targetDay);
      setStartTime("09:00");
      setEndTime("10:00");
      setLocation("");
      setColor("#14B88A");
      setPlantId(me?.activePlant?.plantId ?? "");
      setReminderDate("");
      setReminderTime("");
      setFormError(null);
      setDrawerOpen(true);
    },
    [me?.activePlant?.plantId, selectedYmd],
  );

  const openedParamRef = React.useRef(false);
  React.useEffect(() => {
    if (autoOpenNew && !openedParamRef.current) {
      openedParamRef.current = true;
      openCreateDrawer();
    }
  }, [autoOpenNew, openCreateDrawer]);

  const openEditDrawer = React.useCallback((ev: WorkspaceCalendarEventItem) => {
    setEditingEvent(ev);
    setTitle(ev.title);
    setDescription(ev.description ?? "");
    setEventType(ev.eventType);
    setAllDay(ev.allDay);
    if (ev.allDay) {
      setStartDate(ev.startDate ?? toTzYmd(new Date(), "UTC"));
      setEndDate(ev.endDate ?? ev.startDate ?? toTzYmd(new Date(), "UTC"));
      setStartTime("09:00");
      setEndTime("17:00");
    } else {
      setStartDate(isoToLocalDate(ev.startsAt) || toTzYmd(new Date(), "UTC"));
      setEndDate(
        isoToLocalDate(ev.endsAt) || isoToLocalDate(ev.startsAt) || toTzYmd(new Date(), "UTC"),
      );
      setStartTime(isoToLocalTime(ev.startsAt) || "09:00");
      setEndTime(isoToLocalTime(ev.endsAt) || "10:00");
    }
    setLocation(ev.location ?? "");
    setColor(ev.color || "#14B88A");
    setPlantId(ev.plantId ?? "");
    setReminderDate(isoToLocalDate(ev.reminderAt));
    setReminderTime(isoToLocalTime(ev.reminderAt));
    setFormError(null);
    setDrawerOpen(true);
  }, []);

  // Compute generous range bounds around anchorYmd
  const rangeBounds = React.useMemo(() => {
    const [yStr, mStr] = anchorYmd.split("-");
    const y = Number(yStr ?? 2026);
    const m = Number(mStr ?? 1) - 1;
    const fromDt = new Date(Date.UTC(y, m, 1 - 14));
    const toDt = new Date(Date.UTC(y, m + 1, 14, 23, 59, 59));
    return {
      year: y,
      monthIndex: m,
      fromIso: fromDt.toISOString(),
      toIso: toDt.toISOString(),
    };
  }, [anchorYmd]);

  const eventsQuery = useCalendarEvents({
    from: rangeBounds.fromIso,
    to: rangeBounds.toIso,
    includeCancelled,
  });

  const tasksQuery = useWorkspaceTasks({
    status: "OPEN",
    includeArchived: false,
    page: 1,
    pageSize: 100,
  });

  const events = React.useMemo(() => eventsQuery.data ?? [], [eventsQuery.data]);
  const openTasks = React.useMemo(() => tasksQuery.data?.items ?? [], [tasksQuery.data?.items]);

  const monthGridDays = React.useMemo(() => {
    const first = new Date(Date.UTC(rangeBounds.year, rangeBounds.monthIndex, 1));
    const startDow = first.getUTCDay();
    const start = new Date(Date.UTC(rangeBounds.year, rangeBounds.monthIndex, 1 - startDow));
    return Array.from({ length: 42 }, (_, idx) => {
      const cur = new Date(start.getTime() + idx * 86_400_000);
      return {
        ymd: cur.toISOString().slice(0, 10),
        dayNum: cur.getUTCDate(),
        inMonth: cur.getUTCMonth() === rangeBounds.monthIndex,
      };
    });
  }, [rangeBounds.monthIndex, rangeBounds.year]);

  const weekDays = React.useMemo(() => {
    const base = new Date(`${anchorYmd}T00:00:00.000Z`);
    const dow = base.getUTCDay();
    const sun = new Date(base.getTime() - dow * 86_400_000);
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(sun.getTime() + i * 86_400_000);
      return d.toISOString().slice(0, 10);
    });
  }, [anchorYmd]);

  const anchorLabel = React.useMemo(() => {
    if (viewMode === "month") {
      return new Intl.DateTimeFormat("en-US", {
        month: "long",
        year: "numeric",
        timeZone: "UTC",
      }).format(new Date(Date.UTC(rangeBounds.year, rangeBounds.monthIndex, 1)));
    }
    if (viewMode === "week") {
      return `${formatWorkspaceDate(weekDays[0]!, { dateFormat, dateOnly: true })} – ${formatWorkspaceDate(weekDays[6]!, { dateFormat, dateOnly: true })}`;
    }
    if (viewMode === "day") {
      return formatWorkspaceDate(anchorYmd, { dateFormat, dateOnly: true });
    }
    return "Upcoming Schedule";
  }, [anchorYmd, dateFormat, rangeBounds.monthIndex, rangeBounds.year, viewMode, weekDays]);

  function stepCursor(dir: -1 | 1) {
    if (viewMode === "month") {
      const next = new Date(Date.UTC(rangeBounds.year, rangeBounds.monthIndex + dir, 1));
      const ymd = next.toISOString().slice(0, 10);
      setAnchorYmd(ymd);
      setSelectedYmd(ymd);
    } else if (viewMode === "week") {
      const ymd = addDaysYmd(anchorYmd, dir * 7);
      setAnchorYmd(ymd);
      setSelectedYmd(ymd);
    } else {
      const ymd = addDaysYmd(anchorYmd, dir);
      setAnchorYmd(ymd);
      setSelectedYmd(ymd);
    }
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

  async function handleSaveEvent(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setPageBanner(null);

    const remAt = reminderDate.trim()
      ? combineDateTimeToIso(reminderDate, reminderTime || "09:00")
      : null;

    const payload = allDay
      ? {
          title,
          description: description.trim() ? description.trim() : null,
          eventType,
          allDay: true,
          startDate,
          endDate: endDate || startDate,
          startsAt: null,
          endsAt: null,
          timezone,
          location: location.trim() ? location.trim() : null,
          color,
          plantId: plantId || null,
          reminderAt: remAt,
        }
      : {
          title,
          description: description.trim() ? description.trim() : null,
          eventType,
          allDay: false,
          startDate: null,
          endDate: null,
          startsAt: combineDateTimeToIso(startDate, startTime),
          endsAt: combineDateTimeToIso(endDate || startDate, endTime),
          timezone,
          location: location.trim() ? location.trim() : null,
          color,
          plantId: plantId || null,
          reminderAt: remAt,
        };

    try {
      if (editingEvent) {
        const parsed = updateCalendarEventSchema.safeParse({
          ...payload,
          expectedVersion: editingEvent.version,
        });
        if (!parsed.success) {
          setFormError(parsed.error.issues[0]?.message ?? "Invalid calendar event update.");
          return;
        }
        await updateEvent.mutateAsync({
          eventId: editingEvent.id,
          body: {
            ...payload,
            expectedVersion: editingEvent.version,
          },
        });
        setPageBanner(`Updated "${title}".`);
      } else {
        const parsed = createCalendarEventSchema.safeParse({
          ...payload,
          ...(me?.activeCompany?.companyId
            ? { expectedCompanyId: me.activeCompany.companyId }
            : {}),
        });
        if (!parsed.success) {
          setFormError(parsed.error.issues[0]?.message ?? "Invalid calendar event configuration.");
          return;
        }
        await createEvent.mutateAsync({
          ...payload,
          ...(me?.activeCompany?.companyId
            ? { expectedCompanyId: me.activeCompany.companyId }
            : {}),
        });
        setPageBanner(`Scheduled "${title}".`);
      }
      setDrawerOpen(false);
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 409) {
        setFormError(
          "This event was updated in another session. Close and reopen it to reload the latest version.",
        );
        void eventsQuery.refetch();
      } else {
        setFormError(mapSafeAuthErrorMessage(err));
      }
    }
  }

  async function handleConfirmCancelEvent() {
    if (!editingEvent) return;
    setFormError(null);
    try {
      await cancelEvent.mutateAsync({
        eventId: editingEvent.id,
        expectedVersion: editingEvent.version,
      });
      setConfirmCancelEvent(false);
      setDrawerOpen(false);
      setPageBanner(`Cancelled "${editingEvent.title}".`);
    } catch (err) {
      setFormError(mapSafeAuthErrorMessage(err));
      setConfirmCancelEvent(false);
    }
  }

  const selectedDayEvents = events.filter((ev) => eventCoversDate(ev, selectedYmd, timezone));
  const selectedDayTasks = openTasks.filter((t) => t.dueDate === selectedYmd);

  const renderEventLabel = (ev: WorkspaceCalendarEventItem) => {
    if (ev.allDay) return "All day";
    if (!ev.startsAt) return "";
    return formatWorkspaceDateTime(ev.startsAt, { dateFormat, timeFormat, timezone });
  };

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Schedule & Reminders"
        title="Personal Calendar"
        description="Manage personal events, plant-scoped deadlines, and automated task due reminders."
        testId="calendar-page-heading"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] p-0.5">
              {(["month", "week", "day", "agenda"] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setViewModeOverride(mode)}
                  data-testid={`calendar-view-${mode}`}
                  className={`rounded px-2.5 py-1 text-xs font-medium capitalize ${
                    viewMode === mode
                      ? "bg-[var(--plantivo-primary)] text-white"
                      : "text-[var(--plantivo-text-secondary)] hover:text-[var(--plantivo-text-primary)]"
                  }`}
                >
                  {mode}
                </button>
              ))}
            </div>
            <Button
              type="button"
              size="sm"
              onClick={() => openCreateDrawer()}
              data-testid="new-event-btn"
            >
              <Plus className="size-3.5" />
              New Event
            </Button>
          </div>
        }
      />

      {pageBanner ? <Alert variant="success">{pageBanner}</Alert> : null}

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] px-3 py-2">
        <div className="flex items-center gap-2">
          <Button type="button" size="sm" variant="secondary" onClick={() => stepCursor(-1)}>
            <ChevronLeft className="size-3.5" />
            Prev
          </Button>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={() => {
              const today = toTzYmd(new Date(), timezone);
              setAnchorYmd(today);
              setSelectedYmd(today);
            }}
          >
            Today
          </Button>
          <Button type="button" size="sm" variant="secondary" onClick={() => stepCursor(1)}>
            Next
            <ChevronRight className="size-3.5" />
          </Button>
          <span className="ml-2 text-sm font-semibold text-[var(--plantivo-text-primary)]">
            {anchorLabel}
          </span>
        </div>
        <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-[var(--plantivo-text-secondary)]">
          <input
            type="checkbox"
            checked={includeCancelled}
            onChange={(e) => setIncludeCancelled(e.target.checked)}
            className="rounded border-[var(--plantivo-border)] accent-[var(--plantivo-primary)]"
          />
          Show Cancelled Events
        </label>
      </div>

      {eventsQuery.isError ? (
        <ErrorState
          title="Unable to load calendar events"
          message={mapSafeAuthErrorMessage(eventsQuery.error)}
          onRetry={() => void eventsQuery.refetch()}
        />
      ) : null}

      <div className="grid gap-4 lg:grid-cols-12">
        <div className="lg:col-span-9">
          {viewMode === "month" ? (
            <Card data-testid="calendar-month-grid">
              <CardContent className="overflow-x-auto p-3">
                <div className="min-w-[640px]">
                  <div className="grid grid-cols-7 border-b border-[var(--plantivo-border)] pb-1.5 text-center text-[11px] font-semibold text-[var(--plantivo-text-secondary)]">
                    {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
                      <div key={d}>{d}</div>
                    ))}
                  </div>
                  <div className="grid grid-cols-7 border-l border-[var(--plantivo-border)]">
                    {monthGridDays.map((cell) => {
                      const cellEvents = events.filter((ev) =>
                        eventCoversDate(ev, cell.ymd, timezone),
                      );
                      const cellTasks = openTasks.filter((t) => t.dueDate === cell.ymd);
                      const isSelected = cell.ymd === selectedYmd;
                      return (
                        <div
                          key={cell.ymd}
                          onClick={() => setSelectedYmd(cell.ymd)}
                          className={`min-h-[92px] cursor-pointer border-b border-r border-[var(--plantivo-border)] p-1.5 transition-colors ${
                            isSelected
                              ? "bg-[var(--plantivo-accent)]/10 ring-1 ring-inset ring-[var(--plantivo-accent)]"
                              : cell.inMonth
                                ? "bg-[var(--plantivo-surface)] hover:bg-[var(--plantivo-surface-elevated)]"
                                : "bg-[var(--plantivo-surface-elevated)]/60 opacity-60"
                          }`}
                        >
                          <div className="mb-1 flex items-center justify-between">
                            <span className="text-[11px] font-semibold tabular-nums text-[var(--plantivo-text-primary)]">
                              {cell.dayNum}
                            </span>
                            <button
                              type="button"
                              aria-label={`Add event on ${cell.ymd}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedYmd(cell.ymd);
                                openCreateDrawer(cell.ymd);
                              }}
                              className="rounded px-1 text-[10px] text-[var(--plantivo-text-secondary)] hover:bg-[var(--plantivo-border)] hover:text-[var(--plantivo-text-primary)]"
                            >
                              +
                            </button>
                          </div>
                          <div className="space-y-1">
                            {cellEvents.slice(0, 2).map((ev) => (
                              <button
                                key={ev.id}
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openEditDrawer(ev);
                                }}
                                className="flex w-full items-center gap-1 truncate rounded px-1.5 py-0.5 text-left text-[10px] font-medium text-[var(--plantivo-text-primary)] bg-[var(--plantivo-surface-elevated)] hover:opacity-90"
                                style={{ borderLeft: `3px solid ${ev.color || "#14B88A"}` }}
                              >
                                <span
                                  className={
                                    ev.status === "CANCELLED" ? "line-through opacity-60" : ""
                                  }
                                >
                                  {ev.title}
                                </span>
                              </button>
                            ))}
                            {cellTasks.slice(0, 2).map((t) => (
                              <Link
                                key={t.id}
                                href={`/tasks/${t.id}`}
                                prefetch={false}
                                onClick={(e) => e.stopPropagation()}
                                className="flex items-center gap-1 truncate rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-[var(--plantivo-warning)]"
                              >
                                <CheckSquare className="size-2.5 shrink-0" />
                                <span className="truncate">{t.title}</span>
                              </Link>
                            ))}
                            {cellEvents.length + cellTasks.length > 4 ? (
                              <span className="block text-[10px] text-[var(--plantivo-text-secondary)]">
                                +{cellEvents.length + cellTasks.length - 4} more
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

          {viewMode === "week" ? (
            <Card data-testid="calendar-week-grid">
              <CardContent className="overflow-x-auto p-3">
                <div className="grid min-w-[640px] grid-cols-7 gap-2">
                  {weekDays.map((ymd) => {
                    const dayEvs = events.filter((ev) => eventCoversDate(ev, ymd, timezone));
                    const dayTasks = openTasks.filter((t) => t.dueDate === ymd);
                    return (
                      <div
                        key={ymd}
                        onClick={() => setSelectedYmd(ymd)}
                        className={`min-h-[260px] cursor-pointer rounded-md border p-2 ${
                          ymd === selectedYmd
                            ? "border-[var(--plantivo-accent)] bg-[var(--plantivo-accent)]/5"
                            : "border-[var(--plantivo-border)] bg-[var(--plantivo-surface)]"
                        }`}
                      >
                        <div className="mb-2 flex items-center justify-between border-b border-[var(--plantivo-border)] pb-1">
                          <span className="text-xs font-semibold tabular-nums text-[var(--plantivo-text-primary)]">
                            {formatWorkspaceDate(ymd, { dateFormat, dateOnly: true })}
                          </span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openCreateDrawer(ymd);
                            }}
                            className="text-xs text-[var(--plantivo-accent)] hover:underline"
                          >
                            +
                          </button>
                        </div>
                        <div className="space-y-1.5">
                          {dayEvs.map((ev) => (
                            <button
                              key={ev.id}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                openEditDrawer(ev);
                              }}
                              className="block w-full rounded border border-[var(--plantivo-border)] bg-[var(--plantivo-surface-elevated)] p-1.5 text-left text-xs"
                              style={{ borderLeft: `3px solid ${ev.color}` }}
                            >
                              <p className="font-medium text-[var(--plantivo-text-primary)]">
                                {ev.title}
                              </p>
                              <p className="text-[10px] text-[var(--plantivo-text-secondary)]">
                                {ev.allDay ? "All Day" : renderEventLabel(ev)}
                              </p>
                            </button>
                          ))}
                          {dayTasks.map((t: WorkspaceTaskItem) => (
                            <Link
                              key={t.id}
                              href={`/tasks/${t.id}`}
                              prefetch={false}
                              className="block rounded border border-amber-500/30 bg-amber-500/10 p-1.5 text-xs text-[var(--plantivo-text-primary)]"
                            >
                              <p className="font-medium">Task: {t.title}</p>
                            </Link>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </CardContent>
            </Card>
          ) : null}

          {viewMode === "day" ? (
            <Card data-testid="calendar-day-view">
              <CardHeader>
                <CardTitle className="text-sm">
                  Day Schedule — {formatWorkspaceDate(anchorYmd, { dateFormat, dateOnly: true })}
                </CardTitle>
                <CardDescription>Events and task deadlines in timezone {timezone}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2.5">
                {events.filter((ev) => eventCoversDate(ev, anchorYmd, timezone)).length === 0 &&
                openTasks.filter((t) => t.dueDate === anchorYmd).length === 0 ? (
                  <EmptyState
                    title="Clear schedule"
                    description="No personal events or task due dates scheduled for this day."
                  />
                ) : (
                  <>
                    {events
                      .filter((ev) => eventCoversDate(ev, anchorYmd, timezone))
                      .map((ev) => (
                        <div
                          key={ev.id}
                          onClick={() => openEditDrawer(ev)}
                          className="cursor-pointer rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface-elevated)] p-3 hover:border-[var(--plantivo-accent)]"
                          style={{ borderLeft: `4px solid ${ev.color}` }}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-sm font-semibold text-[var(--plantivo-text-primary)]">
                              {ev.title}
                            </span>
                            <div className="flex items-center gap-1.5">
                              <Badge variant="neutral">{ev.eventType}</Badge>
                              <StatusBadge status={ev.status} />
                            </div>
                          </div>
                          <p className="mt-1 text-xs text-[var(--plantivo-text-secondary)]">
                            {renderEventLabel(ev)}
                            {ev.location ? ` • ${ev.location}` : ""}
                          </p>
                        </div>
                      ))}
                    {openTasks
                      .filter((t) => t.dueDate === anchorYmd)
                      .map((t) => (
                        <Link
                          key={t.id}
                          href={`/tasks/${t.id}`}
                          prefetch={false}
                          className="block rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] p-3 hover:border-[var(--plantivo-accent)]"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-medium text-[var(--plantivo-text-primary)]">
                              Task Due: {t.title}
                            </span>
                            <StatusBadge status={t.status} />
                          </div>
                        </Link>
                      ))}
                  </>
                )}
              </CardContent>
            </Card>
          ) : null}

          {viewMode === "agenda" ? (
            <Card data-testid="calendar-agenda-view">
              <CardHeader>
                <CardTitle className="text-sm">Chronological Agenda</CardTitle>
                <CardDescription>Upcoming scheduled events and task deadlines</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2.5">
                {events.length === 0 && openTasks.filter((t) => Boolean(t.dueDate)).length === 0 ? (
                  <EmptyState
                    title="No upcoming schedule items"
                    description="Create a calendar event or add a due date to a personal task."
                  />
                ) : (
                  <div className="space-y-2">
                    {events.map((ev) => (
                      <div
                        key={ev.id}
                        onClick={() => openEditDrawer(ev)}
                        className="flex cursor-pointer flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--plantivo-border)] p-3 hover:bg-[var(--plantivo-surface-elevated)]"
                        style={{ borderLeft: `4px solid ${ev.color}` }}
                      >
                        <div className="space-y-0.5">
                          <p className="text-sm font-medium text-[var(--plantivo-text-primary)]">
                            {ev.title}
                          </p>
                          <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--plantivo-text-secondary)]">
                            <span className="inline-flex items-center gap-1 tabular-nums">
                              <Clock className="size-3" />
                              {ev.allDay
                                ? `${formatWorkspaceDate(ev.startDate, { dateFormat, dateOnly: true })} (All day)`
                                : renderEventLabel(ev)}
                            </span>
                            {ev.location ? (
                              <span className="inline-flex items-center gap-1">
                                <MapPin className="size-3" />
                                {ev.location}
                              </span>
                            ) : null}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <Badge variant="neutral">{ev.eventType}</Badge>
                          <StatusBadge status={ev.status} />
                        </div>
                      </div>
                    ))}
                    {openTasks
                      .filter((t) => Boolean(t.dueDate))
                      .map((t) => (
                        <Link
                          key={t.id}
                          href={`/tasks/${t.id}`}
                          prefetch={false}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface-elevated)] p-3 hover:border-[var(--plantivo-accent)]"
                        >
                          <div className="space-y-0.5">
                            <p className="text-sm font-medium text-[var(--plantivo-text-primary)]">
                              Task Deadline: {t.title}
                            </p>
                            <p className="text-xs tabular-nums text-[var(--plantivo-text-secondary)]">
                              Due {formatWorkspaceDate(t.dueDate, { dateFormat, dateOnly: true })}
                            </p>
                          </div>
                          <StatusBadge status={t.status} />
                        </Link>
                      ))}
                  </div>
                )}
              </CardContent>
            </Card>
          ) : null}
        </div>

        {/* Selected Day Details Panel */}
        <div className="space-y-4 lg:col-span-3">
          <Card>
            <CardHeader className="flex-row items-center justify-between space-y-0">
              <div>
                <CardTitle className="text-sm">Selected Day</CardTitle>
                <CardDescription className="tabular-nums">
                  {formatWorkspaceDate(selectedYmd, { dateFormat, dateOnly: true })}
                </CardDescription>
              </div>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => openCreateDrawer(selectedYmd)}
              >
                <Plus className="size-3.5" />
                Add
              </Button>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {selectedDayEvents.length === 0 && selectedDayTasks.length === 0 ? (
                <p className="text-xs text-[var(--plantivo-text-secondary)]">
                  No events or tasks scheduled on this date.
                </p>
              ) : (
                <>
                  {selectedDayEvents.map((ev) => (
                    <button
                      key={ev.id}
                      type="button"
                      onClick={() => openEditDrawer(ev)}
                      data-testid={`calendar-event-item-${ev.id}`}
                      className="block w-full rounded-md border border-[var(--plantivo-border)] p-2.5 text-left hover:bg-[var(--plantivo-surface-elevated)]"
                      style={{ borderLeft: `3px solid ${ev.color}` }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-xs font-semibold text-[var(--plantivo-text-primary)]">
                          {ev.title}
                        </span>
                        <Badge variant="neutral" className="text-[10px]">
                          {ev.eventType}
                        </Badge>
                      </div>
                      <p className="mt-1 text-[11px] text-[var(--plantivo-text-secondary)]">
                        {renderEventLabel(ev)}
                      </p>
                    </button>
                  ))}
                  {selectedDayTasks.map((t) => (
                    <Link
                      key={t.id}
                      href={`/tasks/${t.id}`}
                      prefetch={false}
                      className="block rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface-elevated)] p-2.5 text-xs hover:border-[var(--plantivo-accent)]"
                    >
                      <div className="flex items-center gap-1.5 font-medium text-[var(--plantivo-text-primary)]">
                        <CalendarIcon className="size-3 text-[var(--plantivo-warning)]" />
                        <span className="truncate">{t.title}</span>
                      </div>
                      <p className="mt-1 text-[11px] text-[var(--plantivo-text-secondary)]">
                        Task due ({t.priority})
                      </p>
                    </Link>
                  ))}
                </>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      <FormDrawer
        open={drawerOpen}
        onOpenChange={setDrawerOpen}
        title={editingEvent ? "Edit Calendar Event" : "New Calendar Event"}
        description={`Active workspace timezone: ${timezone}`}
        size="md"
      >
        <form onSubmit={(e) => void handleSaveEvent(e)} className="space-y-4">
          {formError ? <Alert variant="danger">{formError}</Alert> : null}

          <FormField label="Event Title" htmlFor="ev-title" required>
            <Input
              id="ev-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Monthly Dispatch Capacity Review"
              data-testid="calendar-event-title-input"
            />
          </FormField>

          <div className="grid gap-3 sm:grid-cols-2">
            <FormField label="Event Type" htmlFor="ev-type">
              <SelectField
                id="ev-type"
                value={eventType}
                onChange={(e) => setEventType(e.target.value as WorkspaceCalendarEventType)}
                options={[
                  { value: "PERSONAL", label: "Personal" },
                  { value: "MEETING", label: "Meeting" },
                  { value: "REMINDER", label: "Reminder" },
                  { value: "DEADLINE", label: "Deadline" },
                ]}
              />
            </FormField>

            <FormField label="Plant Scope" htmlFor="ev-plant">
              <SelectField
                id="ev-plant"
                disabled={!consolidatedAllowed && availablePlants.length <= 1}
                value={plantId}
                onChange={(e) => setPlantId(e.target.value)}
                options={
                  plantOptions.length > 0
                    ? plantOptions
                    : [{ value: "", label: "Active Workspace Scope" }]
                }
              />
            </FormField>
          </div>

          <SwitchField
            checked={allDay}
            onChange={(next) => setAllDay(next)}
            label="All-Day Event"
            description="Uses calendar date range without timezone time shifts."
            testId="calendar-all-day-switch"
          />

          {allDay ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <FormField label="Start Date" htmlFor="ev-start-date" required>
                <DateInput
                  id="ev-start-date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  data-testid="calendar-start-date-input"
                />
              </FormField>
              <FormField label="End Date" htmlFor="ev-end-date" required>
                <DateInput
                  id="ev-end-date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  data-testid="calendar-end-date-input"
                />
              </FormField>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <FormField label="Start Date" htmlFor="ev-t-start-date" required>
                  <DateInput
                    id="ev-t-start-date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    data-testid="calendar-start-date-input"
                  />
                </FormField>
                <FormField label="Start Time" htmlFor="ev-t-start-time" required>
                  <TimeInput
                    id="ev-t-start-time"
                    value={startTime}
                    onChange={(e) => setStartTime(e.target.value)}
                  />
                </FormField>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <FormField label="End Date" htmlFor="ev-t-end-date" required>
                  <DateInput
                    id="ev-t-end-date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                  />
                </FormField>
                <FormField label="End Time" htmlFor="ev-t-end-time" required>
                  <TimeInput
                    id="ev-t-end-time"
                    value={endTime}
                    onChange={(e) => setEndTime(e.target.value)}
                  />
                </FormField>
              </div>
            </div>
          )}

          <FormField label="Location (optional)" htmlFor="ev-location">
            <Input
              id="ev-location"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="e.g. Conference Room B / Shop Floor Office"
            />
          </FormField>

          <FormField label="Description" htmlFor="ev-desc">
            <TextareaInput
              id="ev-desc"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Agenda notes or preparation links..."
            />
          </FormField>

          <div className="grid gap-3 sm:grid-cols-2">
            <FormField label="Reminder Date (optional)" htmlFor="ev-rem-date">
              <DateInput
                id="ev-rem-date"
                value={reminderDate}
                onChange={(e) => setReminderDate(e.target.value)}
              />
            </FormField>
            <FormField label="Reminder Time" htmlFor="ev-rem-time">
              <TimeInput
                id="ev-rem-time"
                value={reminderTime}
                onChange={(e) => setReminderTime(e.target.value)}
              />
            </FormField>
          </div>

          <FormField label="Color Tag">
            <div className="flex flex-wrap items-center gap-2">
              {EVENT_COLORS.map((c) => (
                <button
                  key={c.hex}
                  type="button"
                  aria-label={c.label}
                  onClick={() => setColor(c.hex)}
                  className={`size-6 rounded-full border-2 ${
                    color === c.hex
                      ? "border-[var(--plantivo-text-primary)] scale-110"
                      : "border-transparent"
                  }`}
                  style={{ backgroundColor: c.hex }}
                />
              ))}
            </div>
          </FormField>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--plantivo-border)] pt-3">
            {editingEvent && editingEvent.status === "SCHEDULED" ? (
              <Button
                type="button"
                variant="danger"
                size="sm"
                onClick={() => setConfirmCancelEvent(true)}
                data-testid="cancel-event-btn"
              >
                <Ban className="size-3.5" />
                Cancel Event
              </Button>
            ) : (
              <span />
            )}
            <div className="flex items-center gap-2">
              <Button type="button" variant="secondary" onClick={() => setDrawerOpen(false)}>
                Close
              </Button>
              <SubmitButton
                isPending={createEvent.isPending || updateEvent.isPending}
                pendingLabel="Saving..."
                data-testid="calendar-save-event-btn"
              >
                {editingEvent ? "Save Changes" : "Save Event"}
              </SubmitButton>
            </div>
          </div>
        </form>
      </FormDrawer>

      <ConfirmDialog
        open={confirmCancelEvent}
        onOpenChange={setConfirmCancelEvent}
        title="Cancel Calendar Event"
        description="Cancel this scheduled event? Pending reminder deliveries for it will be suppressed."
        confirmLabel="Cancel Event"
        confirmVariant="danger"
        isPending={cancelEvent.isPending}
        onConfirm={() => void handleConfirmCancelEvent()}
      />
    </div>
  );
}
