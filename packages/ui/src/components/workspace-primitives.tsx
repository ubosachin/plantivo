"use client";

import type { ModuleCode, SubscriptionAccessMode } from "@plantivo/contracts";
import { Bell, Lock, Search } from "lucide-react";
import * as React from "react";

import { cn } from "../lib/cn.js";

import { Alert } from "./alert.js";
import { Badge } from "./badge.js";
import {
  ChartCard,
  ConfirmDialog,
  DateRangePicker,
  FormDrawer,
  ProgressBar,
  StatCard,
} from "./console-primitives.js";
import { Input } from "./input.js";

export const MetricCard = StatCard;
export const ChartContainer = ChartCard;
export const ProgressIndicator = ProgressBar;
export const DateRangeFilter = DateRangePicker;
export const DetailDrawer = FormDrawer;
export const ConfirmationDialog = ConfirmDialog;

export function SectionHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string | undefined;
  actions?: React.ReactNode | undefined;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div>
        <h2 className="text-base font-semibold tracking-tight text-[var(--plantivo-text-primary)]">
          {title}
        </h2>
        {description ? (
          <p className="text-xs text-[var(--plantivo-text-secondary)]">{description}</p>
        ) : null}
      </div>
      {actions ? <div className="flex items-center gap-2">{actions}</div> : null}
    </div>
  );
}

const PRIORITY_VARIANTS: Record<string, "neutral" | "accent" | "warning" | "danger"> = {
  LOW: "neutral",
  MEDIUM: "accent",
  HIGH: "warning",
  URGENT: "danger",
};

export function PriorityBadge({ priority }: { priority: string }) {
  const norm = priority.trim().toUpperCase();
  return <Badge variant={PRIORITY_VARIANTS[norm] ?? "neutral"}>{norm}</Badge>;
}

export function NotificationBell({
  unreadCount,
  onClick,
  testId,
}: {
  unreadCount: number;
  onClick?: (() => void) | undefined;
  testId?: string | undefined;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`Notifications (${unreadCount} unread)`}
      data-testid={testId}
      className="relative inline-flex size-8 items-center justify-center rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] text-[var(--plantivo-text-secondary)] hover:text-[var(--plantivo-text-primary)]"
    >
      <Bell className="size-4" />
      {unreadCount > 0 ? (
        <span className="absolute -right-1 -top-1 inline-flex min-w-4 items-center justify-center rounded-full bg-[var(--plantivo-danger)] px-1 text-[10px] font-semibold text-white tabular-nums">
          {unreadCount > 99 ? "99+" : unreadCount}
        </span>
      ) : null}
    </button>
  );
}

export function SearchBar({
  value,
  onChange,
  placeholder = "Search workspace...",
  className,
}: {
  value: string;
  onChange: (next: string) => void;
  placeholder?: string | undefined;
  className?: string | undefined;
}) {
  return (
    <div className={cn("relative", className)}>
      <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-[var(--plantivo-text-secondary)]" />
      <Input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="pl-8"
      />
    </div>
  );
}

export function PermissionGuard({
  allowed,
  fallback,
  children,
}: {
  allowed: boolean;
  fallback?: React.ReactNode | undefined;
  children: React.ReactNode;
}) {
  if (!allowed) {
    return (
      fallback ?? (
        <Alert variant="warning" title="Restricted Action">
          Your current account role does not grant permission to view this capability.
        </Alert>
      )
    );
  }
  return <>{children}</>;
}

export function ModuleGuard({
  moduleCode,
  enabledModules,
  fallback,
  children,
}: {
  moduleCode: ModuleCode;
  enabledModules: readonly ModuleCode[];
  fallback?: React.ReactNode | undefined;
  children: React.ReactNode;
}) {
  if (!enabledModules.includes(moduleCode)) {
    return (
      fallback ?? (
        <div className="flex items-center gap-2.5 rounded-lg border border-dashed border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] p-4 text-xs text-[var(--plantivo-text-secondary)]">
          <Lock className="size-4 shrink-0" />
          <span>Module {moduleCode} is not active in your current organization subscription.</span>
        </div>
      )
    );
  }
  return <>{children}</>;
}

export function SubscriptionGuard({
  accessMode,
  requireWritable = false,
  fallback,
  children,
}: {
  accessMode: SubscriptionAccessMode;
  requireWritable?: boolean | undefined;
  fallback?: React.ReactNode | undefined;
  children: React.ReactNode;
}) {
  const blocked =
    accessMode === "BLOCKED" ||
    accessMode === "EXPIRED_RESTRICTED" ||
    (requireWritable && accessMode === "GRACE_READ_ONLY");
  if (blocked) {
    return (
      fallback ?? (
        <Alert variant="warning" title="Subscription Access Restriction">
          This workspace action is unavailable under your organization&apos;s current{" "}
          {accessMode.toLowerCase().replace(/_/g, " ")} status.
        </Alert>
      )
    );
  }
  return <>{children}</>;
}

export function AppShell({
  sidebar,
  header,
  children,
}: {
  sidebar: React.ReactNode;
  header: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-screen w-full overflow-x-hidden bg-[var(--plantivo-background)] text-[var(--plantivo-text-primary)]">
      {sidebar}
      <div className="flex min-w-0 flex-1 flex-col">
        {header}
        <main className="mx-auto flex w-full max-w-[1480px] flex-1 flex-col gap-5 p-[var(--plantivo-space-page,1.25rem)]">
          {children}
        </main>
      </div>
    </div>
  );
}
