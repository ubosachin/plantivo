"use client";

import type { WorkspaceNotificationCategory } from "@plantivo/contracts";
import {
  Badge,
  Button,
  Card,
  CardContent,
  EmptyState,
  ErrorState,
  FilterBar,
  LoadingSkeleton,
  PageHeader,
  Pagination,
  SelectField,
  mapSafeAuthErrorMessage,
} from "@plantivo/ui";
import { Bell, CheckCheck, CheckCircle2, ExternalLink } from "lucide-react";
import Link from "next/link";
import * as React from "react";

import {
  useNotificationMutations,
  useUnreadNotificationCount,
  useWorkspaceNotifications,
} from "../../hooks/use-workspace";
import { formatWorkspaceDateTime } from "../../lib/workspace-theme";
import { useWorkspaceUi } from "../../providers/workspace-context";

const SEVERITY_VARIANT: Record<string, "neutral" | "accent" | "warning" | "danger"> = {
  info: "accent",
  warning: "warning",
  high: "danger",
  critical: "danger",
};

export function NotificationsView() {
  const { timezone, dateFormat, timeFormat } = useWorkspaceUi();
  const [category, setCategory] = React.useState<"ALL" | WorkspaceNotificationCategory>("ALL");
  const [readStatus, setReadStatus] = React.useState<"all" | "unread" | "read">("all");
  const [page, setPage] = React.useState(1);

  const notificationsQuery = useWorkspaceNotifications({
    category,
    readStatus,
    page,
    pageSize: 20,
  });
  const unreadQuery = useUnreadNotificationCount();
  const { markRead, markAllRead } = useNotificationMutations();

  const items = notificationsQuery.data?.items ?? [];
  const pagedData = notificationsQuery.data;
  const unreadCount = unreadQuery.data?.unreadCount ?? 0;

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Inbox & Reminders"
        title="Notifications"
        description="Automated task reminders, scheduled event alerts, account security notices, and subscription status updates."
        badge={
          unreadCount > 0 ? (
            <Badge variant="danger">{unreadCount} Unread</Badge>
          ) : (
            <Badge variant="neutral">All Caught Up</Badge>
          )
        }
        testId="notifications-page-heading"
        actions={
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={unreadCount === 0 || markAllRead.isPending}
            onClick={() => void markAllRead.mutateAsync()}
            data-testid="notifications-mark-all-read"
          >
            <CheckCheck className="size-3.5" />
            Mark All Read
          </Button>
        }
      />

      <FilterBar
        hasActiveFilters={category !== "ALL" || readStatus !== "all"}
        onReset={() => {
          setCategory("ALL");
          setReadStatus("all");
          setPage(1);
        }}
        onRefresh={() => void notificationsQuery.refetch()}
        isRefreshing={notificationsQuery.isFetching}
      >
        <div className="w-48">
          <SelectField
            aria-label="Filter notification category"
            value={category}
            onChange={(e) => {
              setCategory(e.target.value as "ALL" | WorkspaceNotificationCategory);
              setPage(1);
            }}
            options={[
              { value: "ALL", label: "All Categories" },
              { value: "TASK_DUE", label: "Task Due" },
              { value: "TASK_OVERDUE", label: "Task Overdue" },
              { value: "EVENT_REMINDER", label: "Event Reminders" },
              { value: "ACCOUNT_SECURITY", label: "Account Security" },
              { value: "MEMBERSHIP_UPDATE", label: "Membership Updates" },
              { value: "COMPANY_ACCESS_CHANGE", label: "Company Access" },
              { value: "MODULE_ACCESS_CHANGE", label: "Module Access" },
              { value: "SUBSCRIPTION_NOTICE", label: "Subscription Notices" },
            ]}
          />
        </div>
        <div className="w-36">
          <SelectField
            aria-label="Filter read state"
            value={readStatus}
            onChange={(e) => {
              setReadStatus(e.target.value as "all" | "unread" | "read");
              setPage(1);
            }}
            options={[
              { value: "all", label: "All Alerts" },
              { value: "unread", label: "Unread Only" },
              { value: "read", label: "Read Only" },
            ]}
          />
        </div>
      </FilterBar>

      {notificationsQuery.isLoading ? <LoadingSkeleton rows={5} variant="table" /> : null}

      {notificationsQuery.isError ? (
        <ErrorState
          title="Unable to load notifications"
          message={mapSafeAuthErrorMessage(notificationsQuery.error)}
          onRetry={() => void notificationsQuery.refetch()}
        />
      ) : null}

      {!notificationsQuery.isLoading && !notificationsQuery.isError && items.length === 0 ? (
        <EmptyState
          title="No notifications in this view"
          description="Reminders from tasks, calendar events, and security updates appear here."
        />
      ) : null}

      {items.length > 0 ? (
        <Card>
          <CardContent
            className="divide-y divide-[var(--plantivo-border)] p-0"
            data-testid="notifications-list"
          >
            {items.map((n) => (
              <div
                key={n.id}
                className={`flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between ${
                  !n.readAt ? "bg-[var(--plantivo-accent)]/5" : ""
                }`}
                data-testid={`notification-row-${n.id}`}
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Bell className="size-3.5 shrink-0 text-[var(--plantivo-accent)]" />
                    <span className="text-sm font-medium text-[var(--plantivo-text-primary)]">
                      {n.title}
                    </span>
                    <Badge variant={SEVERITY_VARIANT[n.severity] ?? "neutral"}>
                      {n.category.replace(/_/g, " ")}
                    </Badge>
                    {!n.readAt ? <Badge variant="accent">Unread</Badge> : null}
                  </div>
                  <p className="text-xs text-[var(--plantivo-text-secondary)]">{n.safeMessage}</p>
                  <p className="text-[11px] tabular-nums text-[var(--plantivo-text-secondary)]">
                    {formatWorkspaceDateTime(n.createdAt, { dateFormat, timeFormat, timezone })}
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  {n.destinationRoute ? (
                    <Link href={n.destinationRoute} prefetch={false}>
                      <Button type="button" size="sm" variant="secondary">
                        <ExternalLink className="size-3.5" />
                        Open
                      </Button>
                    </Link>
                  ) : null}
                  {!n.readAt ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={markRead.isPending}
                      onClick={() => void markRead.mutateAsync(n.id)}
                      data-testid={`mark-read-btn-${n.id}`}
                    >
                      <CheckCircle2 className="size-3.5" />
                      Mark Read
                    </Button>
                  ) : null}
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}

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
  );
}
