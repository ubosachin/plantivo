"use client";

import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
  StatusBadge,
  formatDisplayDateTime,
} from "@plantivo/ui";
import { Bell, CheckCheck } from "lucide-react";
import Link from "next/link";
import * as React from "react";

import { usePlatformAuth } from "../../hooks/use-platform-auth";
import {
  hasPermission,
  useNotificationMutations,
  useNotifications,
  useUnreadNotificationCount,
} from "../../hooks/use-platform-console";

export function NotificationDropdown() {
  const { data: me } = usePlatformAuth();
  const canRead = hasPermission(me, "platform.notifications.read");
  const canManage = hasPermission(me, "platform.notifications.manage");
  const [open, setOpen] = React.useState(false);

  const unreadQuery = useUnreadNotificationCount();
  const listQuery = useNotifications({ page: 1, pageSize: 6 });
  const { markReadMutation, markAllReadMutation } = useNotificationMutations();

  if (!canRead) return null;
  const unreadCount = unreadQuery.data?.unreadCount ?? 0;
  const items = listQuery.data?.items ?? [];

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="relative px-2"
          aria-label="Platform notifications"
          data-testid="console-notifications-trigger"
        >
          <Bell className="size-4" />
          {unreadCount > 0 ? (
            <span
              className="absolute -right-0.5 -top-0.5 flex size-4 items-center justify-center rounded-full bg-[var(--plantivo-accent)] text-[10px] font-bold text-[#08221B]"
              data-testid="console-unread-badge"
            >
              {unreadCount > 9 ? "9+" : unreadCount}
            </span>
          ) : null}
        </Button>
      </DropdownMenuTrigger>

      <DropdownMenuContent align="end" className="w-80 p-0">
        <div className="flex items-center justify-between border-b border-[var(--plantivo-border)] px-3 py-2.5">
          <span className="text-xs font-semibold text-[var(--plantivo-text-primary)]">
            Platform Alerts ({unreadCount} unread)
          </span>
          {canManage && unreadCount > 0 ? (
            <button
              type="button"
              onClick={() => markAllReadMutation.mutate()}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--plantivo-accent)] hover:underline"
            >
              <CheckCheck className="size-3" />
              Mark all read
            </button>
          ) : null}
        </div>

        <div className="max-h-72 divide-y divide-[var(--plantivo-border)] overflow-y-auto">
          {items.length === 0 ? (
            <p className="px-3 py-6 text-center text-xs text-[var(--plantivo-text-secondary)]">
              No active notifications for your role.
            </p>
          ) : (
            items.map((item) => (
              <div
                key={item.notificationId}
                className={`space-y-1 px-3 py-2.5 text-xs ${item.isRead ? "opacity-75" : "bg-[var(--plantivo-surface-elevated)]"}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <StatusBadge status={item.severity} />
                  <span className="text-[10px] text-[var(--plantivo-text-secondary)]">
                    {formatDisplayDateTime(item.createdAt)}
                  </span>
                </div>
                <p className="font-medium text-[var(--plantivo-text-primary)]">{item.title}</p>
                <p className="line-clamp-2 text-[11px] text-[var(--plantivo-text-secondary)]">
                  {item.message}
                </p>
                <div className="flex items-center justify-between pt-1">
                  {item.relatedResource ? (
                    <Link
                      href={item.relatedResource}
                      onClick={() => setOpen(false)}
                      className="text-[11px] font-medium text-[var(--plantivo-accent)] hover:underline"
                    >
                      Inspect
                    </Link>
                  ) : (
                    <span />
                  )}
                  {canManage && !item.isRead ? (
                    <button
                      type="button"
                      onClick={() => markReadMutation.mutate(item.notificationId)}
                      className="text-[11px] text-[var(--plantivo-text-secondary)] hover:text-[var(--plantivo-text-primary)]"
                    >
                      Mark read
                    </button>
                  ) : null}
                </div>
              </div>
            ))
          )}
        </div>

        <div className="border-t border-[var(--plantivo-border)] px-3 py-2 text-center">
          <Link
            href="/notifications"
            onClick={() => setOpen(false)}
            className="text-xs font-medium text-[var(--plantivo-accent)] hover:underline"
          >
            View All Notifications
          </Link>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
