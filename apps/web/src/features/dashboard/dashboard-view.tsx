"use client";

import type {
  DashboardTemplateCategory,
  DashboardWidgetDefinition,
  DashboardWidgetLayoutItem,
  DashboardWidgetSize,
  WorkspaceDashboardRangePreset,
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
  EmptyState,
  ErrorState,
  FormDrawer,
  PriorityBadge,
  StatCard,
  StatusBadge,
  Timeline,
  mapSafeAuthErrorMessage,
} from "@plantivo/ui";
import {
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Bell,
  Building2,
  Calendar,
  CalendarClock,
  Check,
  CheckCircle2,
  CheckSquare,
  Clock,
  Factory,
  Grid2x2,
  LayoutGrid,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  SlidersHorizontal,
  Star,
} from "lucide-react";
import Link from "next/link";
import * as React from "react";

import { resolveNavIcon } from "../../components/layout/nav-icons";
import { useTenantAuth } from "../../hooks/use-tenant-auth";
import {
  useDashboardLayout,
  useDashboardSummary,
  useResetDashboardLayout,
  useSaveDashboardLayout,
  useTaskAnalytics,
  useTaskMutations,
  useWorkspaceActivity,
  useWorkspaceModules,
  useWorkspaceNavigation,
} from "../../hooks/use-workspace";
import { formatWorkspaceDate, formatWorkspaceDateTime } from "../../lib/workspace-theme";
import { useWorkspaceUi } from "../../providers/workspace-context";

import { TaskAnalyticsCharts } from "./task-analytics-charts";

function resolveGreeting(timezone: string): string {
  try {
    const hourStr = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      hour: "numeric",
      hour12: false,
    }).format(new Date());
    const hour = Number(hourStr);
    if (hour >= 5 && hour < 12) return "Good morning";
    if (hour >= 12 && hour < 17) return "Good afternoon";
    return "Good evening";
  } catch {
    return "Welcome";
  }
}

function getWidgetColSpanClass(size: DashboardWidgetSize): string {
  if (size === "full") return "lg:col-span-12";
  if (size === "wide") return "lg:col-span-8";
  if (size === "standard") return "lg:col-span-6";
  return "lg:col-span-4";
}

export function CustomerDashboardView() {
  const { data: me } = useTenantAuth();
  const { timezone, dateFormat, timeFormat, density } = useWorkspaceUi();
  const [range, setRange] = React.useState<{
    preset: WorkspaceDashboardRangePreset;
    from?: string;
    to?: string;
  }>({ preset: "month" });
  const [customizeOpen, setCustomizeOpen] = React.useState(false);
  const [draftWidgets, setDraftWidgets] = React.useState<DashboardWidgetLayoutItem[]>([]);
  const [draftTemplate, setDraftTemplate] = React.useState<DashboardTemplateCategory>("GENERAL");
  const [layoutMsg, setLayoutMsg] = React.useState<string | null>(null);

  const summaryQuery = useDashboardSummary(range);
  const layoutQuery = useDashboardLayout();
  const analyticsQuery = useTaskAnalytics(range);
  const navQuery = useWorkspaceNavigation();
  const modulesQuery = useWorkspaceModules();
  const activityQuery = useWorkspaceActivity({ page: 1, pageSize: 5 });
  const saveLayout = useSaveDashboardLayout();
  const resetLayout = useResetDashboardLayout();
  const { completeTask } = useTaskMutations();

  if (!me) return null;

  const greeting = resolveGreeting(timezone);
  const summary = summaryQuery.data;
  const activeWidgets = (layoutQuery.data?.widgets ?? [])
    .filter((w) => w.visible)
    .sort((a, b) => a.order - b.order);
  const widgetDefs = new Map<string, DashboardWidgetDefinition>(
    (layoutQuery.data?.availableWidgets ?? []).map((w) => [w.widgetId, w]),
  );

  function openCustomizer() {
    if (layoutQuery.data) {
      setDraftWidgets(layoutQuery.data.widgets);
      setDraftTemplate(layoutQuery.data.templateKey);
    }
    setLayoutMsg(null);
    setCustomizeOpen(true);
  }

  function moveDraftWidget(widgetId: string, dir: -1 | 1) {
    setDraftWidgets((prev) => {
      const sorted = [...prev].sort((a, b) => a.order - b.order);
      const idx = sorted.findIndex((w) => w.widgetId === widgetId);
      const target = idx + dir;
      if (idx < 0 || target < 0 || target >= sorted.length) return prev;
      const a = sorted[idx]!;
      const b = sorted[target]!;
      sorted[idx] = { ...b, order: idx };
      sorted[target] = { ...a, order: target };
      return sorted;
    });
  }

  function toggleDraftWidget(widgetId: string) {
    setDraftWidgets((prev) =>
      prev.map((w) => (w.widgetId === widgetId ? { ...w, visible: !w.visible } : w)),
    );
  }

  function resizeDraftWidget(widgetId: string, size: DashboardWidgetSize) {
    setDraftWidgets((prev) => prev.map((w) => (w.widgetId === widgetId ? { ...w, size } : w)));
  }

  async function handleSaveLayout() {
    setLayoutMsg(null);
    try {
      await saveLayout.mutateAsync({
        templateKey: draftTemplate,
        widgets: draftWidgets,
        ...(layoutQuery.data?.version ? { expectedVersion: layoutQuery.data.version } : {}),
      });
      setCustomizeOpen(false);
    } catch (err) {
      setLayoutMsg(mapSafeAuthErrorMessage(err));
    }
  }

  async function handleResetLayout() {
    setLayoutMsg(null);
    try {
      const reset = await resetLayout.mutateAsync();
      setDraftWidgets(reset.widgets);
      setDraftTemplate(reset.templateKey);
      setCustomizeOpen(false);
    } catch (err) {
      setLayoutMsg(mapSafeAuthErrorMessage(err));
    }
  }

  function renderWidget(item: DashboardWidgetLayoutItem, def: DashboardWidgetDefinition) {
    if (item.widgetId === "my-tasks") {
      const tasks = summary?.recentTasks ?? [];
      return (
        <Card className="h-full" data-testid="widget-my-tasks">
          <CardHeader className="flex-row items-center justify-between gap-2 space-y-0">
            <div>
              <CardTitle>{def.displayName}</CardTitle>
              <CardDescription>{def.description}</CardDescription>
            </div>
            <Link
              href="/tasks"
              prefetch={false}
              className="inline-flex items-center gap-1 text-xs font-medium text-[var(--plantivo-accent)] hover:underline"
            >
              View all <ArrowRight className="size-3" />
            </Link>
          </CardHeader>
          <CardContent className="pt-3">
            {tasks.length === 0 ? (
              <EmptyState title={def.emptyStateTitle} description={def.emptyStateDescription} />
            ) : (
              <div className="divide-y divide-[var(--plantivo-border)]">
                {tasks.map((task) => (
                  <div
                    key={task.id}
                    className={`flex items-center justify-between gap-2 ${
                      density === "compact" ? "py-1.5" : "py-2.5"
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <Link
                        href={`/tasks/${task.id}`}
                        prefetch={false}
                        className="block truncate text-xs font-medium text-[var(--plantivo-text-primary)] hover:underline"
                      >
                        {task.title}
                      </Link>
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-[var(--plantivo-text-secondary)]">
                        <span>
                          Due:{" "}
                          {task.dueDate
                            ? formatWorkspaceDate(task.dueDate, { dateFormat, dateOnly: true })
                            : "No deadline"}
                        </span>
                        {task.isOverdue ? (
                          <span className="font-medium text-[var(--plantivo-danger)]">Overdue</span>
                        ) : null}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <PriorityBadge priority={task.priority} />
                      <StatusBadge status={task.status} />
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-7 px-2"
                        aria-label={`Complete ${task.title}`}
                        disabled={completeTask.isPending}
                        onClick={() =>
                          completeTask.mutate({ taskId: task.id, expectedVersion: task.version })
                        }
                      >
                        <Check className="size-3.5 text-[var(--plantivo-success)]" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      );
    }

    if (item.widgetId === "upcoming-schedule") {
      const events = summary?.upcomingEvents ?? [];
      return (
        <Card className="h-full" data-testid="widget-upcoming-schedule">
          <CardHeader className="flex-row items-center justify-between gap-2 space-y-0">
            <div>
              <CardTitle>{def.displayName}</CardTitle>
              <CardDescription>{def.description}</CardDescription>
            </div>
            <Link
              href="/calendar"
              prefetch={false}
              className="inline-flex items-center gap-1 text-xs font-medium text-[var(--plantivo-accent)] hover:underline"
            >
              Calendar <ArrowRight className="size-3" />
            </Link>
          </CardHeader>
          <CardContent className="pt-3">
            {events.length === 0 ? (
              <EmptyState title={def.emptyStateTitle} description={def.emptyStateDescription} />
            ) : (
              <div className="space-y-2.5">
                {events.map((evt) => (
                  <div
                    key={evt.id}
                    className="flex items-start gap-2.5 rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface-elevated)] p-2.5 text-xs"
                  >
                    <span
                      className="mt-1 size-2 shrink-0 rounded-full"
                      style={{ backgroundColor: evt.color || "#14B88A" }}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium text-[var(--plantivo-text-primary)]">
                        {evt.title}
                      </p>
                      <p className="text-[11px] text-[var(--plantivo-text-secondary)]">
                        {evt.allDay
                          ? `${formatWorkspaceDate(evt.startDate, { dateFormat, dateOnly: true })} (All day)`
                          : formatWorkspaceDateTime(evt.startsAt, {
                              dateFormat,
                              timeFormat,
                              timezone,
                            })}
                      </p>
                    </div>
                    <Badge variant="neutral">{evt.eventType}</Badge>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      );
    }

    if (item.widgetId === "quick-actions") {
      const actions = navQuery.data?.quickActions ?? [];
      return (
        <Card className="h-full" data-testid="widget-quick-actions">
          <CardHeader>
            <CardTitle>{def.displayName}</CardTitle>
            <CardDescription>{def.description}</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-2 pt-3 sm:grid-cols-2 lg:grid-cols-1">
            {actions.slice(0, 6).map((qa) => {
              const Icon = resolveNavIcon(qa.iconName);
              return (
                <Link
                  key={qa.key}
                  href={qa.destinationRoute}
                  prefetch={false}
                  className="flex items-center justify-between gap-2 rounded-md border border-[var(--plantivo-border)] px-3 py-2 text-xs font-medium text-[var(--plantivo-text-primary)] transition-colors hover:border-[var(--plantivo-accent)] hover:bg-[var(--plantivo-surface-elevated)]"
                >
                  <span className="flex items-center gap-2">
                    <Icon className="size-3.5 text-[var(--plantivo-accent)]" />
                    {qa.label}
                  </span>
                  <ArrowRight className="size-3 text-[var(--plantivo-text-secondary)]" />
                </Link>
              );
            })}
          </CardContent>
        </Card>
      );
    }

    if (item.widgetId === "task-analytics") {
      const data = analyticsQuery.data;
      return (
        <Card className="h-full" data-testid="widget-task-analytics">
          <CardHeader className="flex-row items-center justify-between gap-2 space-y-0">
            <div>
              <CardTitle>{def.displayName}</CardTitle>
              <CardDescription>{def.description}</CardDescription>
            </div>
            <Badge variant="neutral">{range.preset.toUpperCase()}</Badge>
          </CardHeader>
          <CardContent className="pt-3">
            {!data || !data.hasHistoricalRecords ? (
              <EmptyState title={def.emptyStateTitle} description={def.emptyStateDescription} />
            ) : (
              <TaskAnalyticsCharts data={data} />
            )}
          </CardContent>
        </Card>
      );
    }

    if (item.widgetId === "favorites") {
      const favs = navQuery.data?.favorites ?? [];
      return (
        <Card className="h-full" data-testid="widget-favorites">
          <CardHeader className="flex-row items-center justify-between gap-2 space-y-0">
            <div>
              <CardTitle>{def.displayName}</CardTitle>
              <CardDescription>{def.description}</CardDescription>
            </div>
            <Link
              href="/favorites"
              prefetch={false}
              className="text-xs font-medium text-[var(--plantivo-accent)] hover:underline"
            >
              Manage
            </Link>
          </CardHeader>
          <CardContent className="pt-3">
            {favs.length === 0 ? (
              <EmptyState title={def.emptyStateTitle} description={def.emptyStateDescription} />
            ) : (
              <div className="space-y-1.5">
                {favs.slice(0, 6).map((fav) => {
                  const Icon = resolveNavIcon(fav.iconName);
                  return (
                    <Link
                      key={fav.id}
                      href={fav.route}
                      prefetch={false}
                      className="flex items-center justify-between rounded-md border border-[var(--plantivo-border)] px-3 py-2 text-xs hover:border-[var(--plantivo-accent)]"
                    >
                      <span className="flex items-center gap-2 font-medium text-[var(--plantivo-text-primary)]">
                        <Icon className="size-3.5 text-[var(--plantivo-accent)]" />
                        {fav.label}
                      </span>
                      <Star className="size-3.5 fill-amber-400 text-amber-400" />
                    </Link>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      );
    }

    if (item.widgetId === "available-applications") {
      const mods = (modulesQuery.data?.modules ?? []).filter(
        (m) => m.availabilityStatus === "AVAILABLE_AUTHORIZED",
      );
      return (
        <Card className="h-full" data-testid="widget-available-applications">
          <CardHeader className="flex-row items-center justify-between gap-2 space-y-0">
            <div>
              <CardTitle>{def.displayName}</CardTitle>
              <CardDescription>{def.description}</CardDescription>
            </div>
            <Link
              href="/workspace/modules"
              prefetch={false}
              className="text-xs font-medium text-[var(--plantivo-accent)] hover:underline"
            >
              Launcher
            </Link>
          </CardHeader>
          <CardContent className="pt-3">
            {mods.length === 0 ? (
              <EmptyState title={def.emptyStateTitle} description={def.emptyStateDescription} />
            ) : (
              <div className="grid gap-2 sm:grid-cols-2">
                {mods.map((mod) => (
                  <Link
                    key={mod.moduleCode}
                    href={mod.destinationRoute ?? "/workspace/modules"}
                    prefetch={false}
                    className="flex items-center gap-2.5 rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface-elevated)] p-2.5 text-xs hover:border-[var(--plantivo-accent)]"
                  >
                    <Grid2x2 className="size-4 shrink-0 text-[var(--plantivo-accent)]" />
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-[var(--plantivo-text-primary)]">
                        {mod.name}
                      </p>
                      <p className="truncate text-[10px] text-[var(--plantivo-text-secondary)]">
                        {mod.category}
                      </p>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      );
    }

    if (item.widgetId === "recent-activity") {
      const items = activityQuery.data?.items ?? [];
      return (
        <Card className="h-full" data-testid="widget-recent-activity">
          <CardHeader className="flex-row items-center justify-between gap-2 space-y-0">
            <div>
              <CardTitle>{def.displayName}</CardTitle>
              <CardDescription>{def.description}</CardDescription>
            </div>
            <Link
              href="/activity"
              prefetch={false}
              className="text-xs font-medium text-[var(--plantivo-accent)] hover:underline"
            >
              Timeline
            </Link>
          </CardHeader>
          <CardContent className="pt-3">
            {items.length === 0 ? (
              <EmptyState title={def.emptyStateTitle} description={def.emptyStateDescription} />
            ) : (
              <Timeline
                items={items.map((a) => ({
                  id: a.id,
                  title: a.title,
                  subtitle: a.entityType,
                  timestamp: a.createdAt,
                  status: a.outcome.toUpperCase(),
                }))}
              />
            )}
          </CardContent>
        </Card>
      );
    }

    if (item.widgetId === "security-reminder") {
      const sec = summary?.securityNotice;
      return (
        <Card className="h-full" data-testid="widget-security-reminder">
          <CardHeader>
            <CardTitle>{def.displayName}</CardTitle>
            <CardDescription>{def.description}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 pt-3">
            {sec?.showNotice ? (
              <Alert
                variant={sec.mfaRequiredPending ? "danger" : "warning"}
                title={sec.mfaRequiredPending ? "MFA Enrollment Required" : "Security Notice"}
              >
                <p className="text-xs">{sec.message}</p>
              </Alert>
            ) : (
              <div className="flex items-center gap-2 rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface-elevated)] p-3 text-xs text-[var(--plantivo-success)]">
                <ShieldAlert className="size-4 shrink-0" />
                <span>Multi-factor authentication and session protections are active.</span>
              </div>
            )}
            <Link
              href="/settings/security"
              prefetch={false}
              className="inline-flex items-center gap-1 text-xs font-medium text-[var(--plantivo-accent)] hover:underline"
            >
              Manage Account Security <ArrowRight className="size-3" />
            </Link>
          </CardContent>
        </Card>
      );
    }

    if (item.widgetId === "subscription-notice") {
      const sub = summary?.subscriptionNotice;
      if (!sub?.eligible) return null;
      return (
        <Card className="h-full" data-testid="widget-subscription-notice">
          <CardHeader>
            <CardTitle>{def.displayName}</CardTitle>
            <CardDescription>{def.description}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5 pt-3 text-xs">
            <div className="flex items-center gap-2">
              <StatusBadge status={sub.subscriptionStatus ?? "ACTIVE"} />
              <span className="font-mono text-[11px] text-[var(--plantivo-text-secondary)]">
                {sub.accessMode}
              </span>
            </div>
            <p className="text-[var(--plantivo-text-secondary)]">{sub.message}</p>
          </CardContent>
        </Card>
      );
    }

    return null;
  }

  return (
    <div className="flex flex-col gap-5">
      {/* Header Banner */}
      <div className="flex flex-col justify-between gap-4 border-b border-[var(--plantivo-border)] pb-4 md:flex-row md:items-center">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1
              className="text-2xl font-semibold tracking-tight text-[var(--plantivo-text-primary)]"
              data-testid="dashboard-heading"
            >
              {greeting}, {me.displayName} — {me.tenant.displayName}
            </h1>
            <StatusBadge status={me.tenant.status} />
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--plantivo-text-secondary)]">
            <span className="inline-flex items-center gap-1">
              <Building2 className="size-3.5" />
              <span data-testid="dashboard-company-name">
                {me.activeCompany?.displayName ?? "Organization Scope"}
              </span>{" "}
              (
              <span data-testid="dashboard-company-code">
                {me.activeCompany?.companyCode ?? "—"}
              </span>
              )
            </span>
            {me.activePlant ? (
              <span className="inline-flex items-center gap-1" data-testid="dashboard-plant-badge">
                <Factory className="size-3.5" />
                {me.activePlant.name} ({me.activePlant.plantCode})
              </span>
            ) : null}
            <span className="inline-flex items-center gap-1">
              <CalendarClock className="size-3.5" />
              {formatWorkspaceDate(new Date(), { dateFormat, timezone })}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] p-0.5 text-xs">
            {(["today", "week", "month"] as const).map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setRange({ preset })}
                className={`rounded px-2.5 py-1 font-medium capitalize transition-colors ${
                  range.preset === preset
                    ? "bg-[var(--plantivo-primary)] text-white"
                    : "text-[var(--plantivo-text-secondary)] hover:text-[var(--plantivo-text-primary)]"
                }`}
              >
                {preset === "today" ? "Today" : preset === "week" ? "This Week" : "This Month"}
              </button>
            ))}
          </div>

          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => {
              void summaryQuery.refetch();
              void analyticsQuery.refetch();
            }}
            disabled={summaryQuery.isFetching}
          >
            <RefreshCw className={`size-3.5 ${summaryQuery.isFetching ? "animate-spin" : ""}`} />
            Refresh
          </Button>

          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={openCustomizer}
            data-testid="customize-dashboard-btn"
          >
            <SlidersHorizontal className="size-3.5" />
            Customize Dashboard
          </Button>

          <Link
            href="/tasks/new"
            prefetch={false}
            className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[var(--plantivo-primary)] px-3 text-xs font-medium text-white hover:bg-[var(--plantivo-primary-hover)]"
          >
            <Plus className="size-3.5" />
            New Task
          </Link>
        </div>
      </div>

      {summaryQuery.isError ? (
        <ErrorState
          title="Unable to load dashboard workspace"
          message={mapSafeAuthErrorMessage(summaryQuery.error)}
          onRetry={() => void summaryQuery.refetch()}
        />
      ) : null}

      {/* 6 Real Operational KPI Cards */}
      <section className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <StatCard
          label="My Open Tasks"
          value={summary?.kpis.openTasks ?? 0}
          description="To Do & In Progress"
          icon={<CheckSquare className="size-4" />}
          href="/tasks?status=OPEN"
          loading={summaryQuery.isLoading}
          tone="accent"
          testId="kpi-open-tasks"
        />
        <StatCard
          label="Due Today"
          value={summary?.kpis.tasksDueToday ?? 0}
          description="Scheduled for today"
          icon={<Clock className="size-4" />}
          href="/tasks?viewFilter=today"
          loading={summaryQuery.isLoading}
          tone={summary && summary.kpis.tasksDueToday > 0 ? "warning" : "neutral"}
          testId="kpi-due-today"
        />
        <StatCard
          label="Overdue Tasks"
          value={summary?.kpis.overdueTasks ?? 0}
          description="Requires immediate action"
          icon={<AlertTriangle className="size-4" />}
          href="/tasks?viewFilter=overdue"
          loading={summaryQuery.isLoading}
          tone={summary && summary.kpis.overdueTasks > 0 ? "danger" : "neutral"}
          testId="kpi-overdue-tasks"
        />
        <StatCard
          label="Completed Tasks"
          value={summary?.kpis.completedTasks ?? 0}
          description={`Within ${range.preset} window`}
          icon={<CheckCircle2 className="size-4" />}
          href="/tasks?viewFilter=completed"
          loading={summaryQuery.isLoading}
          tone="success"
          testId="kpi-completed-tasks"
        />
        <StatCard
          label="Upcoming Events"
          value={summary?.kpis.upcomingEvents ?? 0}
          description="Next 14 days"
          icon={<Calendar className="size-4" />}
          href="/calendar"
          loading={summaryQuery.isLoading}
          testId="kpi-upcoming-events"
        />
        <StatCard
          label="Unread Alerts"
          value={summary?.kpis.unreadNotifications ?? 0}
          description="Notification inbox"
          icon={<Bell className="size-4" />}
          href="/notifications?readStatus=unread"
          loading={summaryQuery.isLoading}
          tone={summary && summary.kpis.unreadNotifications > 0 ? "warning" : "neutral"}
          testId="kpi-unread-notifications"
        />
      </section>

      {/* Capability-Based Customizable Widget Grid */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {activeWidgets.map((item) => {
          const def = widgetDefs.get(item.widgetId);
          if (!def) return null;
          const node = renderWidget(item, def);
          if (!node) return null;
          return (
            <div key={item.widgetId} className={getWidgetColSpanClass(item.size)}>
              {node}
            </div>
          );
        })}
      </section>

      {/* Customize Dashboard Drawer */}
      <FormDrawer
        open={customizeOpen}
        onOpenChange={setCustomizeOpen}
        title="Customize Workspace Dashboard"
        description="Reorder authorized widgets with keyboard controls, adjust card spans, or reset to template defaults."
        size="lg"
        footer={
          <>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => void handleResetLayout()}
              disabled={resetLayout.isPending}
              data-testid="reset-dashboard-layout-btn"
            >
              <RotateCcw className="size-3.5" />
              Reset Default
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setCustomizeOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={() => void handleSaveLayout()}
              disabled={saveLayout.isPending}
              data-testid="save-dashboard-layout-btn"
            >
              <LayoutGrid className="size-3.5" />
              {saveLayout.isPending ? "Saving..." : "Save Layout"}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {layoutMsg ? <Alert variant="danger">{layoutMsg}</Alert> : null}

          <div className="rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface-elevated)] p-3 text-xs">
            <p className="font-medium text-[var(--plantivo-text-primary)]">
              Capability Template: {draftTemplate}
            </p>
            <p className="text-[var(--plantivo-text-secondary)]">
              Only widgets authorized by your organization subscription and role permissions can be
              enabled here.
            </p>
          </div>

          <div className="space-y-2">
            {[...draftWidgets]
              .sort((a, b) => a.order - b.order)
              .map((widget, idx, arr) => {
                const def = widgetDefs.get(widget.widgetId);
                if (!def) return null;
                return (
                  <div
                    key={widget.widgetId}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] p-3"
                  >
                    <label className="flex cursor-pointer items-center gap-2.5 text-xs">
                      <input
                        type="checkbox"
                        checked={widget.visible}
                        onChange={() => toggleDraftWidget(widget.widgetId)}
                        data-testid={`widget-toggle-${widget.widgetId}`}
                        className="size-4 accent-[var(--plantivo-primary)]"
                      />
                      <div>
                        <p className="font-semibold text-[var(--plantivo-text-primary)]">
                          {def.displayName}
                        </p>
                        <p className="text-[11px] text-[var(--plantivo-text-secondary)]">
                          {def.category}
                        </p>
                      </div>
                    </label>

                    <div className="flex items-center gap-1.5">
                      <select
                        aria-label={`Size for ${def.displayName}`}
                        value={widget.size}
                        onChange={(e) =>
                          resizeDraftWidget(widget.widgetId, e.target.value as DashboardWidgetSize)
                        }
                        className="h-7.5 rounded border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] px-2 text-xs text-[var(--plantivo-text-primary)]"
                      >
                        {def.allowedSizes.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>

                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        className="h-7.5 px-2"
                        aria-label={`Move ${def.displayName} up`}
                        disabled={idx === 0}
                        onClick={() => moveDraftWidget(widget.widgetId, -1)}
                        data-testid={`widget-move-up-${widget.widgetId}`}
                      >
                        <ArrowUp className="size-3.5" />
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        className="h-7.5 px-2"
                        aria-label={`Move ${def.displayName} down`}
                        disabled={idx === arr.length - 1}
                        onClick={() => moveDraftWidget(widget.widgetId, 1)}
                        data-testid={`widget-move-down-${widget.widgetId}`}
                      >
                        <ArrowDown className="size-3.5" />
                      </Button>
                    </div>
                  </div>
                );
              })}
          </div>
        </div>
      </FormDrawer>
    </div>
  );
}
