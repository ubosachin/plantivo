"use client";

import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  EmptyState,
  PageHeader,
  PriorityBadge,
  StatusBadge,
} from "@plantivo/ui";
import { useQueryClient } from "@tanstack/react-query";
import {
  ArrowDown,
  ArrowUp,
  Bell,
  Calendar,
  CheckSquare,
  Clock,
  Grid2x2,
  Plus,
  Star,
  StickyNote,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import * as React from "react";

import { getTenantApiClient } from "../../hooks/use-tenant-auth";
import {
  usePreferencesMutations,
  useRecentPages,
  useWorkspaceModules,
  useWorkspaceNavigation,
  useWorkspaceOverview,
} from "../../hooks/use-workspace";
import { formatWorkspaceDate, formatWorkspaceDateTime } from "../../lib/workspace-theme";
import { useWorkspaceUi } from "../../providers/workspace-context";

const SECTION_LABELS: Record<string, string> = {
  tasks: "My Tasks & Overdue Deadlines",
  schedule: "Upcoming Schedule",
  favorites: "Pinned Favorites",
  recent: "Recently Visited Pages",
  notes: "Personal Notes",
  notifications: "Recent Notifications",
  modules: "Available Applications",
};

export function MyWorkspaceView() {
  const queryClient = useQueryClient();
  const { dateFormat, timeFormat, timezone } = useWorkspaceUi();
  const overviewQuery = useWorkspaceOverview();
  const navQuery = useWorkspaceNavigation();
  const recentQuery = useRecentPages();
  const modulesQuery = useWorkspaceModules();
  const { updatePreferences } = usePreferencesMutations();

  const [sectionOrderOverride, setSectionOrderOverride] = React.useState<string[] | null>(null);
  const sectionOrder =
    sectionOrderOverride ?? overviewQuery.data?.sectionOrder ?? Object.keys(SECTION_LABELS);

  function moveSection(key: string, dir: -1 | 1) {
    const idx = sectionOrder.indexOf(key);
    const nextIdx = idx + dir;
    if (idx < 0 || nextIdx < 0 || nextIdx >= sectionOrder.length) return;
    const copy = [...sectionOrder];
    const tmp = copy[idx]!;
    copy[idx] = copy[nextIdx]!;
    copy[nextIdx] = tmp;
    setSectionOrderOverride(copy);
    updatePreferences.mutate({
      workspaceSectionOrder: copy as Array<
        "tasks" | "schedule" | "favorites" | "recent" | "notes" | "notifications" | "modules"
      >,
    });
  }

  async function clearHistory() {
    await getTenantApiClient().workspace.clearRecentPages();
    void queryClient.invalidateQueries({ queryKey: ["workspace", "recent-pages"] });
  }

  const overview = overviewQuery.data;
  const tasks = overview?.dashboard.recentTasks ?? [];
  const events = overview?.dashboard.upcomingEvents ?? [];
  const notes = overview?.recentNotes ?? [];
  const notifications = overview?.notifications ?? [];
  const favorites = navQuery.data?.favorites ?? [];
  const recentPages = recentQuery.data ?? [];
  const modules = (modulesQuery.data?.modules ?? []).filter(
    (m) => m.availabilityStatus === "AVAILABLE_AUTHORIZED",
  );

  function renderSection(key: string) {
    if (key === "tasks") {
      return (
        <Card key={key}>
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <CardTitle className="flex items-center gap-2">
              <CheckSquare className="size-4 text-[var(--plantivo-accent)]" />
              {SECTION_LABELS[key]}
            </CardTitle>
            <div className="flex items-center gap-1">
              <Link
                href="/tasks/new"
                prefetch={false}
                className="mr-2 text-xs text-[var(--plantivo-accent)] hover:underline"
              >
                + Add Task
              </Link>
              <SectionOrderButtons sectionKey={key} order={sectionOrder} onMove={moveSection} />
            </div>
          </CardHeader>
          <CardContent className="pt-3">
            {tasks.length === 0 ? (
              <EmptyState
                title="All clear"
                description="No open personal tasks for this company."
              />
            ) : (
              <div className="divide-y divide-[var(--plantivo-border)]">
                {tasks.map((t) => (
                  <Link
                    key={t.id}
                    href={`/tasks/${t.id}`}
                    prefetch={false}
                    className="flex items-center justify-between gap-2 py-2 text-xs hover:text-[var(--plantivo-accent)]"
                  >
                    <span className="truncate font-medium">{t.title}</span>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <PriorityBadge priority={t.priority} />
                      <StatusBadge status={t.status} />
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      );
    }

    if (key === "schedule") {
      return (
        <Card key={key}>
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <CardTitle className="flex items-center gap-2">
              <Calendar className="size-4 text-[var(--plantivo-accent)]" />
              {SECTION_LABELS[key]}
            </CardTitle>
            <div className="flex items-center gap-1">
              <Link
                href="/calendar"
                prefetch={false}
                className="mr-2 text-xs text-[var(--plantivo-accent)] hover:underline"
              >
                Open Calendar
              </Link>
              <SectionOrderButtons sectionKey={key} order={sectionOrder} onMove={moveSection} />
            </div>
          </CardHeader>
          <CardContent className="pt-3">
            {events.length === 0 ? (
              <EmptyState
                title="No upcoming events"
                description="Your personal calendar is open."
              />
            ) : (
              <div className="space-y-2">
                {events.map((evt) => (
                  <div
                    key={evt.id}
                    className="flex items-center justify-between rounded-md border border-[var(--plantivo-border)] p-2.5 text-xs"
                  >
                    <span className="truncate font-medium">{evt.title}</span>
                    <span className="shrink-0 text-[11px] text-[var(--plantivo-text-secondary)]">
                      {evt.allDay
                        ? formatWorkspaceDate(evt.startDate, { dateFormat, dateOnly: true })
                        : formatWorkspaceDateTime(evt.startsAt, {
                            dateFormat,
                            timeFormat,
                            timezone,
                          })}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      );
    }

    if (key === "favorites") {
      return (
        <Card key={key}>
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <CardTitle className="flex items-center gap-2">
              <Star className="size-4 text-amber-400" />
              {SECTION_LABELS[key]}
            </CardTitle>
            <div className="flex items-center gap-1">
              <Link
                href="/favorites"
                prefetch={false}
                className="mr-2 text-xs text-[var(--plantivo-accent)] hover:underline"
              >
                Manage
              </Link>
              <SectionOrderButtons sectionKey={key} order={sectionOrder} onMove={moveSection} />
            </div>
          </CardHeader>
          <CardContent className="pt-3">
            {favorites.length === 0 ? (
              <EmptyState
                title="No favorites pinned"
                description="Star authorized pages for single-click access."
              />
            ) : (
              <div className="flex flex-wrap gap-2">
                {favorites.map((fav) => (
                  <Link
                    key={fav.id}
                    href={fav.route}
                    prefetch={false}
                    className="inline-flex items-center gap-1.5 rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface-elevated)] px-3 py-1.5 text-xs font-medium hover:border-[var(--plantivo-accent)]"
                  >
                    <Star className="size-3 fill-amber-400 text-amber-400" />
                    {fav.label}
                  </Link>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      );
    }

    if (key === "recent") {
      return (
        <Card key={key}>
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <CardTitle className="flex items-center gap-2">
              <Clock className="size-4 text-[var(--plantivo-accent)]" />
              {SECTION_LABELS[key]}
            </CardTitle>
            <div className="flex items-center gap-1">
              {recentPages.length > 0 ? (
                <Button type="button" variant="ghost" size="sm" onClick={() => void clearHistory()}>
                  <Trash2 className="mr-1 size-3" />
                  Clear
                </Button>
              ) : null}
              <SectionOrderButtons sectionKey={key} order={sectionOrder} onMove={moveSection} />
            </div>
          </CardHeader>
          <CardContent className="pt-3">
            {recentPages.length === 0 ? (
              <EmptyState
                title="No recent history"
                description="Visited workspace pages appear here."
              />
            ) : (
              <div className="space-y-1.5">
                {recentPages.map((rp) => (
                  <Link
                    key={rp.id}
                    href={rp.route}
                    prefetch={false}
                    className="flex items-center justify-between rounded px-2 py-1.5 text-xs hover:bg-[var(--plantivo-surface-elevated)]"
                  >
                    <span className="font-medium">{rp.label}</span>
                    <span className="text-[11px] text-[var(--plantivo-text-secondary)]">
                      {formatWorkspaceDateTime(rp.lastVisitedAt, {
                        dateFormat,
                        timeFormat,
                        timezone,
                      })}
                    </span>
                  </Link>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      );
    }

    if (key === "notes") {
      return (
        <Card key={key}>
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <CardTitle className="flex items-center gap-2">
              <StickyNote className="size-4 text-[var(--plantivo-accent)]" />
              {SECTION_LABELS[key]}
            </CardTitle>
            <div className="flex items-center gap-1">
              <Link
                href="/workspace/notes"
                prefetch={false}
                className="mr-2 text-xs text-[var(--plantivo-accent)] hover:underline"
              >
                Open Notes
              </Link>
              <SectionOrderButtons sectionKey={key} order={sectionOrder} onMove={moveSection} />
            </div>
          </CardHeader>
          <CardContent className="pt-3">
            {notes.length === 0 ? (
              <EmptyState
                title="No personal notes"
                description="Keep private workspace reminders and scratchpads here."
              />
            ) : (
              <div className="grid gap-2 sm:grid-cols-2">
                {notes.map((n) => (
                  <Link
                    key={n.id}
                    href={`/workspace/notes?noteId=${n.id}`}
                    prefetch={false}
                    className="rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface-elevated)] p-2.5 text-xs hover:border-[var(--plantivo-accent)]"
                  >
                    <div className="flex items-center justify-between gap-1">
                      <p className="truncate font-semibold">{n.title}</p>
                      {n.pinned ? <Badge variant="accent">Pinned</Badge> : null}
                    </div>
                    <p className="mt-1 line-clamp-2 text-[11px] text-[var(--plantivo-text-secondary)]">
                      {n.content || "No note content"}
                    </p>
                  </Link>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      );
    }

    if (key === "notifications") {
      return (
        <Card key={key}>
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <CardTitle className="flex items-center gap-2">
              <Bell className="size-4 text-[var(--plantivo-accent)]" />
              {SECTION_LABELS[key]}
            </CardTitle>
            <div className="flex items-center gap-1">
              <Link
                href="/notifications"
                prefetch={false}
                className="mr-2 text-xs text-[var(--plantivo-accent)] hover:underline"
              >
                Inbox
              </Link>
              <SectionOrderButtons sectionKey={key} order={sectionOrder} onMove={moveSection} />
            </div>
          </CardHeader>
          <CardContent className="pt-3">
            {notifications.length === 0 ? (
              <EmptyState
                title="No notifications"
                description="Reminders and system alerts appear here."
              />
            ) : (
              <div className="space-y-1.5">
                {notifications.slice(0, 5).map((n) => (
                  <div
                    key={n.id}
                    className="flex items-center justify-between rounded border border-[var(--plantivo-border)] px-3 py-2 text-xs"
                  >
                    <span className="truncate font-medium">{n.title}</span>
                    <StatusBadge
                      status={n.readAt ? "COMPLETED" : "WARNING"}
                      label={n.readAt ? "Read" : "Unread"}
                    />
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      );
    }

    if (key === "modules") {
      return (
        <Card key={key}>
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <CardTitle className="flex items-center gap-2">
              <Grid2x2 className="size-4 text-[var(--plantivo-accent)]" />
              {SECTION_LABELS[key]}
            </CardTitle>
            <div className="flex items-center gap-1">
              <Link
                href="/workspace/modules"
                prefetch={false}
                className="mr-2 text-xs text-[var(--plantivo-accent)] hover:underline"
              >
                Directory
              </Link>
              <SectionOrderButtons sectionKey={key} order={sectionOrder} onMove={moveSection} />
            </div>
          </CardHeader>
          <CardContent className="pt-3">
            <div className="grid gap-2 sm:grid-cols-2">
              {modules.map((m) => (
                <Link
                  key={m.moduleCode}
                  href={m.destinationRoute ?? "/workspace/modules"}
                  prefetch={false}
                  className="rounded-md border border-[var(--plantivo-border)] p-2.5 text-xs hover:border-[var(--plantivo-accent)]"
                >
                  <p className="font-semibold">{m.name}</p>
                  <p className="text-[11px] text-[var(--plantivo-text-secondary)]">{m.category}</p>
                </Link>
              ))}
            </div>
          </CardContent>
        </Card>
      );
    }

    return null;
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="My Workspace"
        description="Your personalized productivity workspace isolated by organization, company, and account."
        testId="my-workspace-heading"
        actions={
          <div className="flex items-center gap-2">
            <Link
              href="/tasks/new"
              prefetch={false}
              className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[var(--plantivo-primary)] px-3 text-xs font-medium text-white hover:bg-[var(--plantivo-primary-hover)]"
            >
              <Plus className="size-3.5" />
              New Task
            </Link>
          </div>
        }
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {sectionOrder.map((sec) => renderSection(sec))}
      </div>
    </div>
  );
}

function SectionOrderButtons({
  sectionKey,
  order,
  onMove,
}: {
  sectionKey: string;
  order: string[];
  onMove: (key: string, dir: -1 | 1) => void;
}) {
  const idx = order.indexOf(sectionKey);
  return (
    <div className="flex items-center gap-1">
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="h-7 px-1.5"
        aria-label={`Move ${sectionKey} up`}
        disabled={idx <= 0}
        onClick={() => onMove(sectionKey, -1)}
      >
        <ArrowUp className="size-3" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="h-7 px-1.5"
        aria-label={`Move ${sectionKey} down`}
        disabled={idx < 0 || idx >= order.length - 1}
        onClick={() => onMove(sectionKey, 1)}
      >
        <ArrowDown className="size-3" />
      </Button>
    </div>
  );
}
