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
      className="flex flex-col items-start gap-3 rounded-lg border border-[var(--plantivo-danger)]/30 bg-[var(--plantivo-danger)]/10 p-4 text-sm"
    >
      <div className="flex items-center gap-2 font-semibold text-[var(--plantivo-danger)]">
        <AlertTriangle className="size-4 shrink-0" />
        <span>{title}</span>
      </div>
      <p className="text-xs leading-relaxed text-[var(--plantivo-text-primary)]">{message}</p>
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
    <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-[var(--plantivo-border)] bg-[var(--plantivo-surface-elevated,theme(colors.slate.50))] p-6 text-center">
      <Inbox className="size-6 text-[var(--plantivo-text-secondary)]" />
      <p className="text-sm font-medium text-[var(--plantivo-text-primary)]">{title}</p>
      <p className="max-w-sm text-xs text-[var(--plantivo-text-secondary)]">{description}</p>
    </div>
  );
}

export function PlantivoLogoIcon({
  accentColor,
  className,
}: {
  accentColor?: string | undefined;
  className?: string | undefined;
}) {
  const accent = accentColor ?? "var(--plantivo-accent)";
  return (
    <svg viewBox="0 0 32 32" className={cn("size-5", className)} fill="none" aria-hidden="true">
      <path
        fill="currentColor"
        fillRule="evenodd"
        d="M6.5 5H21.2L25.5 9.3V15.2L21.2 19.5H11.5V27H6.5V5ZM11.5 9.6V14.9H18.9L20.7 13.1V11.4L18.9 9.6H11.5Z"
      />
      <rect x="13.8" y="10.8" width="4.2" height="2.9" rx="0.9" fill={accent} />
      <path fill={accent} d="M14 22.3H25.5L22.9 27H14V22.3Z" />
    </svg>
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
        <PlantivoLogoIcon accentColor={accentColor} className="size-6" />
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
