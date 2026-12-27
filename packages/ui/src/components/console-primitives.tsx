"use client";

import {
  ArrowDownRight,
  ArrowUpRight,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Minus,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import { Dialog as DialogPrimitive } from "radix-ui";
import * as React from "react";

import { cn } from "../lib/cn.js";

import { Alert } from "./alert.js";
import { Badge, type BadgeProps } from "./badge.js";
import { Button } from "./button.js";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "./card.js";
import { Input } from "./input.js";
import { Label } from "./label.js";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "./overlays.js";

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes)) return "Unavailable";
  if (bytes === 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let idx = 0;
  let value = bytes;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  return `${value >= 10 || idx === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[idx]}`;
}

export function formatDisplayDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "2-digit",
    timeZone: "UTC",
  });
}

export function formatDisplayDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-US", {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "UTC",
  });
}

export function PageHeader({
  title,
  description,
  eyebrow,
  badge,
  actions,
  testId,
}: {
  title: string;
  description?: string | undefined;
  eyebrow?: string | undefined;
  badge?: React.ReactNode | undefined;
  actions?: React.ReactNode | undefined;
  testId?: string | undefined;
}) {
  return (
    <div className="flex flex-col gap-3 border-b border-[var(--plantivo-border)] pb-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="space-y-1">
        {eyebrow ? (
          <p className="text-[11px] font-semibold tracking-wider text-[var(--plantivo-text-secondary)] uppercase">
            {eyebrow}
          </p>
        ) : null}
        <div className="flex flex-wrap items-center gap-2.5">
          <h1
            data-testid={testId}
            className="text-2xl font-semibold tracking-tight text-[var(--plantivo-text-primary)]"
          >
            {title}
          </h1>
          {badge}
        </div>
        {description ? (
          <p className="max-w-3xl text-sm text-[var(--plantivo-text-secondary)]">{description}</p>
        ) : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function TrendIndicator({
  delta,
  label,
  available = true,
}: {
  delta?: number | null | undefined;
  label?: string | undefined;
  available?: boolean | undefined;
}) {
  if (!available || delta === null || delta === undefined) {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] text-[var(--plantivo-text-secondary)]">
        <Minus className="size-3" />
        {label ?? "Comparison unavailable"}
      </span>
    );
  }
  const positive = delta > 0;
  const zero = delta === 0;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 text-[11px] font-medium",
        zero
          ? "text-[var(--plantivo-text-secondary)]"
          : positive
            ? "text-[var(--plantivo-success)]"
            : "text-[var(--plantivo-warning)]",
      )}
    >
      {zero ? (
        <Minus className="size-3" />
      ) : positive ? (
        <ArrowUpRight className="size-3" />
      ) : (
        <ArrowDownRight className="size-3" />
      )}
      {positive ? `+${delta}` : delta}
      {label ? ` ${label}` : ""}
    </span>
  );
}

export function StatCard({
  label,
  value,
  description,
  icon,
  href,
  trend,
  tone = "neutral",
  loading = false,
  testId,
}: {
  label: string;
  value: string | number;
  description?: string | undefined;
  icon?: React.ReactNode | undefined;
  href?: string | undefined;
  trend?: React.ReactNode | undefined;
  tone?: "neutral" | "success" | "warning" | "danger" | "accent" | undefined;
  loading?: boolean | undefined;
  testId?: string | undefined;
}) {
  const toneBorder =
    tone === "danger"
      ? "border-l-4 border-l-[var(--plantivo-danger)]"
      : tone === "warning"
        ? "border-l-4 border-l-[var(--plantivo-warning)]"
        : tone === "success"
          ? "border-l-4 border-l-[var(--plantivo-success)]"
          : tone === "accent"
            ? "border-l-4 border-l-[var(--plantivo-accent)]"
            : "";

  const content = (
    <Card
      className={cn(
        "transition-colors",
        toneBorder,
        href ? "hover:border-[var(--plantivo-accent)]/60" : "",
      )}
      data-testid={testId}
    >
      <CardContent className="flex flex-col gap-2 py-4">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-[var(--plantivo-text-secondary)]">
            {label}
          </span>
          {icon ? (
            <span className="flex size-7 items-center justify-center rounded-md bg-[var(--plantivo-surface-elevated,theme(colors.slate.100))] text-[var(--plantivo-text-secondary)]">
              {icon}
            </span>
          ) : null}
        </div>
        {loading ? (
          <div className="h-7 w-20 animate-pulse rounded bg-[var(--plantivo-surface-elevated,theme(colors.slate.200))] motion-reduce:animate-none" />
        ) : (
          <div className="text-2xl font-semibold tracking-tight text-[var(--plantivo-text-primary)] tabular-nums">
            {value}
          </div>
        )}
        <div className="flex items-center justify-between gap-2">
          {description ? (
            <span className="truncate text-[11px] text-[var(--plantivo-text-secondary)]">
              {description}
            </span>
          ) : (
            <span />
          )}
          {trend}
        </div>
      </CardContent>
    </Card>
  );

  if (href) {
    return (
      <a href={href} className="block focus:outline-none">
        {content}
      </a>
    );
  }
  return content;
}

const STATUS_VARIANT_MAP: Record<string, BadgeProps["variant"]> = {
  ACTIVE: "success",
  VERIFIED: "success",
  AVAILABLE: "success",
  NORMAL: "success",
  SUCCESS: "success",
  COMPLETED: "success",
  ACCEPTED: "success",
  CONNECTED: "success",
  OPERATIONAL: "success",
  READY: "success",
  CONFIGURED: "success",
  ENABLED: "success",
  ENABLE: "success",
  TRIAL: "accent",
  TRIALING: "accent",
  INFO: "accent",
  REGISTERED: "neutral",
  UNDER_DEVELOPMENT: "neutral",
  PROVISIONING: "neutral",
  UNLIMITED: "accent",
  NONE: "neutral",
  CANCELLED: "neutral",
  INACTIVE: "neutral",
  REVOKED: "neutral",
  PAST_DUE: "warning",
  GRACE_PERIOD: "warning",
  APPROACHING_LIMIT: "warning",
  PENDING: "warning",
  WARNING: "warning",
  INVITED: "warning",
  STALE: "warning",
  RETRY: "warning",
  SUSPENDED: "danger",
  EXPIRED: "danger",
  OVER_LIMIT: "danger",
  LIMIT_REACHED: "danger",
  FAILED: "danger",
  FAILURE: "danger",
  DENIED: "danger",
  HIGH: "danger",
  CRITICAL: "danger",
  DISABLED: "neutral",
  DISABLE: "warning",
  ARCHIVED: "neutral",
  UNAVAILABLE: "neutral",
  PLATFORM_OWNER: "primary",
  PLATFORM_ADMIN: "accent",
  PLATFORM_SUPPORT: "neutral",
  PLATFORM_BILLING: "warning",
  PLATFORM_AUDITOR: "neutral",
};

export function StatusBadge({
  status,
  label,
  className,
}: {
  status: string;
  label?: string | undefined;
  className?: string | undefined;
}) {
  const normalized = status.trim().toUpperCase();
  const variant = STATUS_VARIANT_MAP[normalized] ?? "neutral";
  const displayLabel = label ?? status.replace(/_/g, " ");
  return (
    <Badge variant={variant} className={className}>
      {displayLabel}
    </Badge>
  );
}

export function Avatar({
  name,
  size = "md",
  className,
}: {
  name: string;
  size?: "sm" | "md" | "lg" | undefined;
  className?: string | undefined;
}) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const initials =
    parts.length >= 2
      ? `${parts[0]?.[0] ?? ""}${parts[parts.length - 1]?.[0] ?? ""}`.toUpperCase()
      : (name.trim().slice(0, 2) || "PL").toUpperCase();

  const sizeClass =
    size === "sm" ? "size-7 text-[11px]" : size === "lg" ? "size-11 text-sm" : "size-8 text-xs";

  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full bg-[var(--plantivo-primary)] font-semibold text-white",
        sizeClass,
        className,
      )}
      aria-hidden="true"
    >
      {initials}
    </span>
  );
}

export function OrganizationLogo({
  name,
  primaryColor,
  accentColor,
  size = "md",
  className,
}: {
  name: string;
  primaryColor?: string | null | undefined;
  accentColor?: string | null | undefined;
  size?: "sm" | "md" | "lg" | undefined;
  className?: string | undefined;
}) {
  const safePrimary =
    primaryColor && /^#[0-9A-Fa-f]{6}$/.test(primaryColor) ? primaryColor : "#123B36";
  const safeAccent = accentColor && /^#[0-9A-Fa-f]{6}$/.test(accentColor) ? accentColor : "#14B88A";
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const code =
    parts.length >= 2
      ? `${parts[0]?.[0] ?? ""}${parts[1]?.[0] ?? ""}`.toUpperCase()
      : name.trim().slice(0, 2).toUpperCase();

  const sizeClass =
    size === "sm"
      ? "size-7 rounded text-[11px]"
      : size === "lg"
        ? "size-12 rounded-lg text-base"
        : "size-9 rounded-md text-xs";

  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center justify-center border font-bold text-white shadow-2xs",
        sizeClass,
        className,
      )}
      style={{ backgroundColor: safePrimary, borderColor: safeAccent }}
      aria-hidden="true"
    >
      {code || "OR"}
    </span>
  );
}

export function ProgressBar({
  valuePercent,
  warningThreshold = 80,
  label,
}: {
  valuePercent: number | null;
  warningThreshold?: number | undefined;
  label?: string | undefined;
}) {
  if (valuePercent === null) {
    return (
      <div className="flex items-center gap-2 text-xs text-[var(--plantivo-text-secondary)]">
        <div className="h-2 flex-1 rounded-full bg-[var(--plantivo-surface-elevated,theme(colors.slate.200))]" />
        <span>{label ?? "Unlimited"}</span>
      </div>
    );
  }
  const clamped = Math.max(0, Math.min(100, valuePercent));
  const fillClass =
    valuePercent >= 100
      ? "bg-[var(--plantivo-danger)]"
      : valuePercent >= warningThreshold
        ? "bg-[var(--plantivo-warning)]"
        : "bg-[var(--plantivo-accent)]";

  return (
    <div className="flex items-center gap-2">
      <div className="h-2 flex-1 overflow-hidden rounded-full bg-[var(--plantivo-surface-elevated,theme(colors.slate.200))]">
        <div
          className={cn("h-full rounded-full transition-all", fillClass)}
          style={{ width: `${clamped}%` }}
        />
      </div>
      <span className="w-11 text-right text-xs font-medium text-[var(--plantivo-text-primary)] tabular-nums">
        {label ?? `${valuePercent}%`}
      </span>
    </div>
  );
}

export function SearchInput({
  value,
  onChange,
  placeholder = "Search...",
  className,
  testId,
}: {
  value: string;
  onChange: (next: string) => void;
  placeholder?: string | undefined;
  className?: string | undefined;
  testId?: string | undefined;
}) {
  return (
    <div className={cn("relative", className)}>
      <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-[var(--plantivo-text-secondary)]" />
      <Input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="pl-8 pr-8"
        data-testid={testId}
      />
      {value ? (
        <button
          type="button"
          onClick={() => onChange("")}
          className="absolute right-2 top-2 rounded p-0.5 text-[var(--plantivo-text-secondary)] hover:text-[var(--plantivo-text-primary)]"
          aria-label="Clear search"
        >
          <X className="size-3.5" />
        </button>
      ) : null}
    </div>
  );
}

export function FilterBar({
  children,
  onReset,
  onRefresh,
  isRefreshing,
  hasActiveFilters,
}: {
  children: React.ReactNode;
  onReset?: (() => void) | undefined;
  onRefresh?: (() => void) | undefined;
  isRefreshing?: boolean | undefined;
  hasActiveFilters?: boolean | undefined;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] p-3">
      <div className="flex flex-1 flex-wrap items-center gap-2.5">{children}</div>
      <div className="flex items-center gap-2">
        {onReset && hasActiveFilters ? (
          <Button type="button" variant="ghost" size="sm" onClick={onReset}>
            Clear Filters
          </Button>
        ) : null}
        {onRefresh ? (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={onRefresh}
            disabled={isRefreshing}
          >
            <RefreshCw className={cn("size-3.5", isRefreshing ? "animate-spin" : "")} />
            Refresh
          </Button>
        ) : null}
      </div>
    </div>
  );
}

export function DateRangePicker<TPreset extends string = "today" | "7d" | "30d" | "90d" | "fy" | "custom">({
  preset,
  from,
  to,
  onChange,
}: {
  preset: TPreset;
  from?: string | undefined;
  to?: string | undefined;
  onChange: (next: { preset: TPreset; from?: string | undefined; to?: string | undefined }) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="inline-flex items-center gap-1.5 rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] px-2.5 py-1 text-xs">
        <Calendar className="size-3.5 text-[var(--plantivo-text-secondary)]" />
        <select
          aria-label="Date range"
          value={preset}
          onChange={(e) => onChange({ preset: e.target.value as TPreset, from, to })}
          className="bg-transparent text-xs font-medium text-[var(--plantivo-text-primary)] focus:outline-none"
        >
          <option value="today">Today</option>
          <option value="7d">Last 7 Days</option>
          <option value="30d">Last 30 Days</option>
          <option value="90d">Last 90 Days</option>
          <option value="fy">Current Financial Year</option>
          <option value="custom">Custom Range</option>
        </select>
      </div>
      {preset === "custom" ? (
        <div className="flex items-center gap-1.5">
          <Input
            type="date"
            aria-label="Start date"
            value={from ? from.slice(0, 10) : ""}
            onChange={(e) =>
              onChange({
                preset,
                from: e.target.value ? `${e.target.value}T00:00:00.000Z` : undefined,
                to,
              })
            }
            className="h-8 w-36 text-xs"
          />
          <span className="text-xs text-[var(--plantivo-text-secondary)]">to</span>
          <Input
            type="date"
            aria-label="End date"
            value={to ? to.slice(0, 10) : ""}
            onChange={(e) =>
              onChange({
                preset,
                from,
                to: e.target.value ? `${e.target.value}T23:59:59.999Z` : undefined,
              })
            }
            className="h-8 w-36 text-xs"
          />
        </div>
      ) : null}
    </div>
  );
}

export function ChartCard({
  title,
  description,
  badgeText,
  children,
  isEmpty,
  emptyMessage = "No recorded data points available for this window.",
}: {
  title: string;
  description?: string | undefined;
  badgeText?: string | undefined;
  children: React.ReactNode;
  isEmpty?: boolean | undefined;
  emptyMessage?: string | undefined;
}) {
  return (
    <Card>
      <CardHeader className="flex-row items-start justify-between gap-2 space-y-0">
        <div>
          <CardTitle>{title}</CardTitle>
          {description ? <CardDescription>{description}</CardDescription> : null}
        </div>
        {badgeText ? <Badge variant="neutral">{badgeText}</Badge> : null}
      </CardHeader>
      <CardContent>
        {isEmpty ? (
          <div className="flex h-56 items-center justify-center rounded-md border border-dashed border-[var(--plantivo-border)] text-xs text-[var(--plantivo-text-secondary)]">
            {emptyMessage}
          </div>
        ) : (
          children
        )}
      </CardContent>
    </Card>
  );
}

export function LoadingSkeleton({
  rows = 4,
  variant = "table",
}: {
  rows?: number | undefined;
  variant?: "cards" | "table" | "detail" | undefined;
}) {
  if (variant === "cards") {
    return (
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: rows }).map((_, i) => (
          <div
            key={i}
            className="h-24 animate-pulse rounded-lg border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] motion-reduce:animate-none"
          />
        ))}
      </div>
    );
  }
  return (
    <div className="space-y-2 rounded-lg border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] p-4">
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className="h-9 animate-pulse rounded bg-[var(--plantivo-surface-elevated,theme(colors.slate.100))] motion-reduce:animate-none"
        />
      ))}
    </div>
  );
}

export interface TimelineItemData {
  id: string;
  title: string;
  subtitle?: string | null | undefined;
  timestamp: string;
  status?: string | undefined;
  actor?: string | null | undefined;
  reason?: string | null | undefined;
}

export function Timeline({ items }: { items: TimelineItemData[] }) {
  if (items.length === 0) {
    return (
      <p className="text-xs text-[var(--plantivo-text-secondary)]">
        No recorded timeline activity yet.
      </p>
    );
  }
  return (
    <ol className="space-y-3 border-l border-[var(--plantivo-border)] pl-4">
      {items.map((item) => (
        <li key={item.id} className="relative space-y-1 text-xs">
          <span
            className="absolute -left-[21px] top-1.5 size-2.5 rounded-full border-2 border-[var(--plantivo-surface)] bg-[var(--plantivo-accent)]"
            aria-hidden="true"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 font-medium text-[var(--plantivo-text-primary)]">
              <span>{item.title}</span>
              {item.status ? <StatusBadge status={item.status} /> : null}
            </div>
            <time className="text-[11px] text-[var(--plantivo-text-secondary)]">
              {formatDisplayDateTime(item.timestamp)}
            </time>
          </div>
          {item.subtitle ? (
            <p className="text-[var(--plantivo-text-secondary)]">{item.subtitle}</p>
          ) : null}
          {item.reason ? (
            <p className="rounded bg-[var(--plantivo-surface-elevated,theme(colors.slate.50))] px-2 py-1 text-[var(--plantivo-text-primary)]">
              Reason: {item.reason}
            </p>
          ) : null}
          {item.actor ? (
            <p className="text-[11px] text-[var(--plantivo-text-secondary)]">By {item.actor}</p>
          ) : null}
        </li>
      ))}
    </ol>
  );
}

export function ActivityFeed({
  title,
  items,
}: {
  title?: string | undefined;
  items: TimelineItemData[];
}) {
  return (
    <Card>
      {title ? (
        <CardHeader>
          <CardTitle>{title}</CardTitle>
        </CardHeader>
      ) : null}
      <CardContent className="pt-4">
        <Timeline items={items} />
      </CardContent>
    </Card>
  );
}

export function Pagination({
  page,
  totalPages,
  total,
  pageSize,
  onPageChange,
}: {
  page: number;
  totalPages: number;
  total: number;
  pageSize: number;
  onPageChange: (nextPage: number) => void;
}) {
  const start = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const end = Math.min(total, page * pageSize);

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--plantivo-text-secondary)]">
      <span>
        Showing {start}–{end} of {total} record{total === 1 ? "" : "s"}
      </span>
      <div className="flex items-center gap-1.5">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => onPageChange(Math.max(1, page - 1))}
          disabled={page <= 1}
        >
          <ChevronLeft className="size-3.5" />
          Previous
        </Button>
        <span className="px-2 font-medium text-[var(--plantivo-text-primary)] tabular-nums">
          Page {page} of {Math.max(1, totalPages)}
        </span>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => onPageChange(Math.min(totalPages, page + 1))}
          disabled={page >= totalPages}
        >
          Next
          <ChevronRight className="size-3.5" />
        </Button>
      </div>
    </div>
  );
}

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = "Confirm",
  confirmVariant = "primary",
  expectedText,
  expectedTextLabel,
  requireReason = false,
  reasonLabel = "Administrative Reason",
  reasonMinLength = 5,
  referenceLabel,
  isPending = false,
  errorMessage,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel?: string | undefined;
  confirmVariant?: "primary" | "danger" | undefined;
  expectedText?: string | undefined;
  expectedTextLabel?: string | undefined;
  requireReason?: boolean | undefined;
  reasonLabel?: string | undefined;
  reasonMinLength?: number | undefined;
  referenceLabel?: string | undefined;
  isPending?: boolean | undefined;
  errorMessage?: string | null | undefined;
  onConfirm: (payload: {
    reason: string;
    referenceCode?: string | undefined;
    confirmedText?: string | undefined;
  }) => void;
}) {
  const [typedConfirm, setTypedConfirm] = React.useState("");
  const [reason, setReason] = React.useState("");
  const [referenceCode, setReferenceCode] = React.useState("");

  React.useEffect(() => {
    if (open) {
      setTypedConfirm("");
      setReason("");
      setReferenceCode("");
    }
  }, [open]);

  const confirmMatches =
    !expectedText || typedConfirm.trim().toLowerCase() === expectedText.trim().toLowerCase();
  const reasonValid = !requireReason || reason.trim().length >= reasonMinLength;
  const canSubmit = confirmMatches && reasonValid && !isPending;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg space-y-4">
        <div className="space-y-1">
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </div>

        {errorMessage ? <Alert variant="danger">{errorMessage}</Alert> : null}

        {expectedText ? (
          <div className="space-y-1.5">
            <Label htmlFor="confirm-org-text">
              {expectedTextLabel ?? `Type "${expectedText}" to confirm`}
            </Label>
            <Input
              id="confirm-org-text"
              value={typedConfirm}
              onChange={(e) => setTypedConfirm(e.target.value)}
              placeholder={expectedText}
              data-testid="confirm-dialog-expected-input"
            />
          </div>
        ) : null}

        {requireReason ? (
          <div className="space-y-1.5">
            <Label htmlFor="confirm-reason-input">
              {reasonLabel} (minimum {reasonMinLength} characters)
            </Label>
            <textarea
              id="confirm-reason-input"
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Document the operational or compliance reason for the audit trail..."
              className="w-full rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] px-3 py-2 text-sm text-[var(--plantivo-text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--plantivo-accent)]"
              data-testid="confirm-dialog-reason-input"
            />
          </div>
        ) : null}

        {referenceLabel ? (
          <div className="space-y-1.5">
            <Label htmlFor="confirm-reference-input">{referenceLabel} (optional)</Label>
            <Input
              id="confirm-reference-input"
              value={referenceCode}
              onChange={(e) => setReferenceCode(e.target.value)}
              placeholder="Ticket or change reference"
            />
          </div>
        ) : null}

        <div className="flex items-center justify-end gap-2 pt-2">
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            type="button"
            variant={confirmVariant}
            disabled={!canSubmit}
            data-testid="confirm-dialog-submit-btn"
            onClick={() =>
              onConfirm({
                reason: reason.trim(),
                referenceCode: referenceCode.trim() || undefined,
                confirmedText: typedConfirm.trim() || undefined,
              })
            }
          >
            {isPending ? "Processing..." : confirmLabel}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export const ReasonDialog = ConfirmDialog;

export function FormDrawer({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  size = "md",
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string | undefined;
  children: React.ReactNode;
  footer?: React.ReactNode | undefined;
  size?: "md" | "lg" | undefined;
}) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-slate-950/40 backdrop-blur-[1px]" />
        <DialogPrimitive.Content
          className={cn(
            "fixed inset-y-0 right-0 z-50 flex w-full flex-col border-l border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] shadow-xl focus:outline-none",
            size === "lg" ? "max-w-2xl" : "max-w-lg",
          )}
        >
          <div className="flex items-start justify-between gap-3 border-b border-[var(--plantivo-border)] px-5 py-4">
            <div>
              <DialogPrimitive.Title className="text-base font-semibold text-[var(--plantivo-text-primary)]">
                {title}
              </DialogPrimitive.Title>
              {description ? (
                <DialogPrimitive.Description className="mt-1 text-xs text-[var(--plantivo-text-secondary)]">
                  {description}
                </DialogPrimitive.Description>
              ) : null}
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => onOpenChange(false)}
              aria-label="Close panel"
            >
              <X className="size-4" />
            </Button>
          </div>
          <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
          {footer ? (
            <div className="flex items-center justify-end gap-2 border-t border-[var(--plantivo-border)] px-5 py-3">
              {footer}
            </div>
          ) : null}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

export const DetailPanel = FormDrawer;
