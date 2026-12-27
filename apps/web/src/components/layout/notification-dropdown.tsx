"use client";

import {
  Badge,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
  StatusBadge,
} from "@plantivo/ui";
import { Bell, CheckCheck } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import * as React from "react";

import {
  useNotificationMutations,
  useUnreadNotificationCount,
  useWorkspaceNotifications,
} from "../../hooks/use-workspace";
import { formatWorkspaceDateTime } from "../../lib/workspace-theme";
import { useWorkspaceUi } from "../../providers/workspace-context";

export function WorkspaceNotificationDropdown() {
  const router = useRouter();
  const { timezone, dateFormat, timeFormat } = useWorkspaceUi();
  const [open, setOpen] = React.useState(false);

  const countQuery = useUnreadNotificationCount();
  const listQuery = useWorkspaceNotifications({
    category: "ALL",
    readStatus: "all",
    page: 1,
    pageSize: 6,
  });
  const { markRead, markAllRead } = useNotificationMutations();

  const unreadCount = countQuery.data?.unreadCount ?? 0;
  const items = listQuery.data?.items ?? [];

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={`Notifications (${unreadCount} unread)`}
          data-testid="workspace-notification-bell"
          className="relative inline-flex size-8 items-center justify-center rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] text-[var(--plantivo-text-secondary)] hover:text-[var(--plantivo-text-primary)]"
        >
          <Bell className="size-4" />
          {unreadCount > 0 ? (
            <span
              data-testid="workspace-notification-badge"
              className="absolute -right-1 -top-1 inline-flex min-w-4 items-center justify-center rounded-full bg-[var(--plantivo-danger)] px-1 text-[10px] font-semibold text-white tabular-nums"
            >
              {unreadCount > 99 ? "99+" : unreadCount}
            </span>
          ) : null}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80 p-0 sm:w-96">
        <div className="flex items-center justify-between border-b border-[var(--plantivo-border)] px-3.5 py-2.5">
          <div className="flex items-center gap-2">
            <p className="text-xs font-semibold text-[var(--plantivo-text-primary)]">
              Notifications
            </p>
            {unreadCount > 0 ? (
              <Badge variant="danger">{unreadCount} unread</Badge>
            ) : (
              <Badge variant="neutral">All read</Badge>
            )}
          </div>
          {unreadCount > 0 ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-[11px]"
              disabled={markAllRead.isPending}
              onClick={() => markAllRead.mutate()}
              data-testid="notification-dropdown-mark-all-btn"
            >
              <CheckCheck className="mr-1 size-3" />
              Mark all read
            </Button>
          ) : null}
        </div>

        <div className="max-h-80 divide-y divide-[var(--plantivo-border)] overflow-y-auto">
          {items.length === 0 ? (
            <p className="px-4 py-8 text-center text-xs text-[var(--plantivo-text-secondary)]">
              No notifications yet. Scheduled reminders and account updates appear here.
            </p>
          ) : (
            items.map((item) => (
              <div
                key={item.id}
                className={`flex flex-col gap-1 px-3.5 py-2.5 text-xs ${
                  !item.readAt ? "bg-[var(--plantivo-accent)]/5" : ""
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (!item.readAt) markRead.mutate(item.id);
                      if (item.destinationRoute) {
                        setOpen(false);
                        router.push(item.destinationRoute);
                      }
                    }}
                    className="min-w-0 flex-1 text-left"
                  >
                    <p className="truncate font-semibold text-[var(--plantivo-text-primary)]">
                      {item.title}
                    </p>
                    <p className="line-clamp-2 text-[11px] text-[var(--plantivo-text-secondary)]">
                      {item.safeMessage}
                    </p>
                  </button>
                  <StatusBadge status={item.severity} />
                </div>
                <div className="flex items-center justify-between text-[10px] text-[var(--plantivo-text-secondary)]">
                  <span>
                    {formatWorkspaceDateTime(item.createdAt, {
                      dateFormat,
                      timeFormat,
                      timezone,
                    })}
                  </span>
                  {!item.readAt ? (
                    <button
                      type="button"
                      onClick={() => markRead.mutate(item.id)}
                      className="font-medium text-[var(--plantivo-accent)] hover:underline"
                    >
                      Mark read
                    </button>
                  ) : null}
                </div>
              </div>
            ))
          )}
        </div>

        <div className="border-t border-[var(--plantivo-border)] px-3.5 py-2 text-center">
          <Link
            href="/notifications"
            prefetch={false}
            onClick={() => setOpen(false)}
            className="text-xs font-medium text-[var(--plantivo-accent)] hover:underline"
          >
            View Notification Centre
          </Link>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
