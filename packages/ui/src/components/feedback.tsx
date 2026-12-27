import { AlertTriangle, Inbox, Loader2 } from "lucide-react";
import * as React from "react";

import { cn } from "../lib/cn.js";

import { Badge } from "./badge.js";
import { Button } from "./button.js";

export type HealthTone = "healthy" | "warning" | "error" | "neutral";

export function StatusIndicator({ label, tone }: { label: string; tone: HealthTone }) {
  const variant =
    tone === "healthy"
      ? "success"
      : tone === "warning"
        ? "warning"
        : tone === "error"
          ? "danger"
          : "neutral";

  const dotClass =
    tone === "healthy"
      ? "bg-[var(--plantivo-success)]"
      : tone === "warning"
        ? "bg-[var(--plantivo-warning)]"
        : tone === "error"
          ? "bg-[var(--plantivo-danger)]"
          : "bg-slate-400";

  return (
    <Badge variant={variant}>
      <span className={cn("size-1.5 rounded-full", dotClass)} aria-hidden="true" />
      {label}
    </Badge>
  );
}

export function LoadingIndicator({ label = "Loading system telemetry..." }: { label?: string }) {
  return (
    <div
      className="flex items-center gap-2.5 text-xs text-[var(--plantivo-text-secondary)]"
      role="status"
    >
      <Loader2 className="size-4 animate-spin text-[var(--plantivo-primary)]" />
      <span>{label}</span>
    </div>
  );
}

export function ErrorState({
  title,
  message,
  onRetry,
}: {
  title: string;
  message: string;
  onRetry?: (() => void) | undefined;
}) {
  return (
    <div
      role="alert"
      className="flex flex-col items-start gap-3 rounded-lg border border-red-200 bg-red-50/70 p-4 text-sm"
    >
      <div className="flex items-center gap-2 font-semibold text-[var(--plantivo-danger)]">
        <AlertTriangle className="size-4 shrink-0" />
        <span>{title}</span>
      </div>
      <p className="text-xs leading-relaxed text-red-900/90">{message}</p>
      {onRetry ? (
        <Button variant="secondary" size="sm" onClick={onRetry}>
          Retry Connection
        </Button>
      ) : null}
    </div>
  );
}

export function EmptyState({ title, description }: { title: string; description: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-[var(--plantivo-border)] bg-slate-50/60 p-6 text-center">
      <Inbox className="size-6 text-[var(--plantivo-text-secondary)]" />
      <p className="text-sm font-medium text-[var(--plantivo-text-primary)]">{title}</p>
      <p className="max-w-sm text-xs text-[var(--plantivo-text-secondary)]">{description}</p>
    </div>
  );
}

export function PlantivoBrandMark({
  title = "PLANTIVO",
  subtitle = "One Platform. Every Operation.",
  primaryColor,
  accentColor,
  inverted = false,
}: {
  title?: string;
  subtitle?: string;
  primaryColor?: string;
  accentColor?: string;
  inverted?: boolean;
}) {
  return (
    <div className="flex items-center gap-3">
      <div
        className="flex size-9 shrink-0 items-center justify-center rounded-lg text-white shadow-xs"
        style={{ backgroundColor: primaryColor ?? "var(--plantivo-primary)" }}
        aria-hidden="true"
      >
        <svg viewBox="0 0 24 24" className="size-5 fill-none stroke-current" strokeWidth={2}>
          <path d="M4 20V8l8-4 8 4v12" />
          <path d="M9 20v-7h6v7" />
          <circle
            cx="12"
            cy="8.5"
            r="1.5"
            fill={accentColor ?? "var(--plantivo-accent)"}
            stroke="none"
          />
        </svg>
      </div>
      <div className="flex flex-col">
        <span
          className={cn(
            "text-sm font-bold tracking-wider",
            inverted ? "text-white" : "text-[var(--plantivo-text-primary)]",
          )}
        >
          {title}
        </span>
        <span
          className={cn(
            "text-[11px] font-medium",
            inverted ? "text-slate-300" : "text-[var(--plantivo-text-secondary)]",
          )}
        >
          {subtitle}
        </span>
      </div>
    </div>
  );
}
