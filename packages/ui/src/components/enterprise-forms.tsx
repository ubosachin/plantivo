"use client";

import { AlertTriangle, Check, ChevronDown, Loader2, Search, Upload, X } from "lucide-react";
import * as React from "react";

import { cn } from "../lib/cn.js";

import { Button } from "./button.js";
import { Input } from "./input.js";
import { Label } from "./label.js";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "./overlays.js";

export interface FormFieldProps {
  label: string;
  htmlFor?: string | undefined;
  required?: boolean | undefined;
  hint?: string | undefined;
  error?: string | undefined;
  children: React.ReactNode;
  className?: string | undefined;
}

export function FormField({
  label,
  htmlFor,
  required,
  hint,
  error,
  children,
  className,
}: FormFieldProps) {
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <Label htmlFor={htmlFor} className="flex items-center gap-1">
        <span>{label}</span>
        {required ? (
          <span className="text-[var(--plantivo-danger)]" aria-hidden="true">
            *
          </span>
        ) : null}
      </Label>
      {children}
      {hint && !error ? (
        <p className="text-[11px] text-[var(--plantivo-text-secondary)]">{hint}</p>
      ) : null}
      {error ? (
        <p role="alert" className="text-[11px] font-medium text-[var(--plantivo-danger)]">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export const EmailInput = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement>
>((props, ref) => <Input ref={ref} type="email" autoComplete="email" {...props} />);
EmailInput.displayName = "EmailInput";

export const PhoneInput = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement>
>((props, ref) => <Input ref={ref} type="tel" autoComplete="tel" {...props} />);
PhoneInput.displayName = "PhoneInput";

export const NumericInput = React.forwardRef<
  HTMLInputElement,
  Omit<React.InputHTMLAttributes<HTMLInputElement>, "onChange"> & {
    value: string;
    onValueChange: (next: string) => void;
  }
>(({ value, onValueChange, className, ...props }, ref) => (
  <Input
    ref={ref}
    type="text"
    inputMode="numeric"
    value={value}
    onChange={(e) => {
      const cleaned = e.target.value.replace(/[^0-9-]/g, "");
      onValueChange(cleaned);
    }}
    className={cn("tabular-nums", className)}
    {...props}
  />
));
NumericInput.displayName = "NumericInput";

/**
 * Exact decimal string input (no IEEE-754 float coercion) ready for future BOM/financial modules.
 */
export const DecimalInput = React.forwardRef<
  HTMLInputElement,
  Omit<React.InputHTMLAttributes<HTMLInputElement>, "onChange"> & {
    value: string;
    onValueChange: (next: string) => void;
    precision?: number | undefined;
  }
>(({ value, onValueChange, precision = 4, className, ...props }, ref) => (
  <Input
    ref={ref}
    type="text"
    inputMode="decimal"
    value={value}
    onChange={(e) => {
      const raw = e.target.value.replace(/[^0-9.]/g, "");
      const [intPart, decPart] = raw.split(".");
      const normalized =
        decPart !== undefined ? `${intPart ?? ""}.${decPart.slice(0, precision)}` : (intPart ?? "");
      onValueChange(normalized);
    }}
    className={cn("tabular-nums", className)}
    {...props}
  />
));
DecimalInput.displayName = "DecimalInput";

export const CurrencyInput = React.forwardRef<
  HTMLInputElement,
  Omit<React.InputHTMLAttributes<HTMLInputElement>, "onChange"> & {
    currencyCode?: string | undefined;
    value: string;
    onValueChange: (next: string) => void;
  }
>(({ currencyCode = "INR", value, onValueChange, className, ...props }, ref) => (
  <div className="flex items-center">
    <span className="inline-flex h-9 items-center rounded-l-md border border-r-0 border-[var(--plantivo-border)] bg-[var(--plantivo-surface-elevated)] px-2.5 text-xs font-semibold text-[var(--plantivo-text-secondary)]">
      {currencyCode}
    </span>
    <DecimalInput
      ref={ref}
      value={value}
      onValueChange={onValueChange}
      precision={2}
      className={cn("rounded-l-none", className)}
      {...props}
    />
  </div>
));
CurrencyInput.displayName = "CurrencyInput";

export const TextareaInput = React.forwardRef<
  HTMLTextAreaElement,
  React.TextareaHTMLAttributes<HTMLTextAreaElement>
>(({ className, ...props }, ref) => (
  <textarea
    ref={ref}
    className={cn(
      "w-full rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] px-3 py-2 text-sm text-[var(--plantivo-text-primary)] placeholder:text-[var(--plantivo-text-secondary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--plantivo-accent)] disabled:cursor-not-allowed disabled:opacity-50",
      className,
    )}
    {...props}
  />
));
TextareaInput.displayName = "TextareaInput";

export const DateInput = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement>
>(({ className, ...props }, ref) => (
  <Input ref={ref} type="date" className={cn("tabular-nums", className)} {...props} />
));
DateInput.displayName = "DateInput";

export const TimeInput = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement>
>(({ className, ...props }, ref) => (
  <Input ref={ref} type="time" className={cn("tabular-nums", className)} {...props} />
));
TimeInput.displayName = "TimeInput";

export function DateRangeFields({
  startDate,
  endDate,
  onStartDateChange,
  onEndDateChange,
  startLabel = "Start Date",
  endLabel = "End Date",
  disabled,
}: {
  startDate: string;
  endDate: string;
  onStartDateChange: (val: string) => void;
  onEndDateChange: (val: string) => void;
  startLabel?: string | undefined;
  endLabel?: string | undefined;
  disabled?: boolean | undefined;
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <FormField label={startLabel}>
        <DateInput
          value={startDate}
          onChange={(e) => onStartDateChange(e.target.value)}
          disabled={disabled}
        />
      </FormField>
      <FormField label={endLabel}>
        <DateInput
          value={endDate}
          onChange={(e) => onEndDateChange(e.target.value)}
          disabled={disabled}
        />
      </FormField>
    </div>
  );
}

export interface SelectOptionItem {
  value: string;
  label: string;
  hint?: string | undefined;
}

export const SelectField = React.forwardRef<
  HTMLSelectElement,
  React.SelectHTMLAttributes<HTMLSelectElement> & {
    options: readonly SelectOptionItem[];
    placeholder?: string | undefined;
  }
>(({ options, placeholder, className, ...props }, ref) => (
  <select
    ref={ref}
    className={cn(
      "h-9 w-full rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] px-3 text-sm text-[var(--plantivo-text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--plantivo-accent)] disabled:cursor-not-allowed disabled:opacity-50",
      className,
    )}
    {...props}
  >
    {placeholder ? <option value="">{placeholder}</option> : null}
    {options.map((o) => (
      <option key={o.value} value={o.value}>
        {o.label}
      </option>
    ))}
  </select>
));
SelectField.displayName = "SelectField";

export function SearchableSelect({
  value,
  onChange,
  options,
  placeholder = "Select option...",
  searchPlaceholder = "Search...",
  disabled,
  testId,
}: {
  value: string;
  onChange: (value: string) => void;
  options: readonly SelectOptionItem[];
  placeholder?: string | undefined;
  searchPlaceholder?: string | undefined;
  disabled?: boolean | undefined;
  testId?: string | undefined;
}) {
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const containerRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  const selected = options.find((o) => o.value === value);
  const filtered = options.filter(
    (o) =>
      !query.trim() ||
      o.label.toLowerCase().includes(query.toLowerCase()) ||
      (o.hint && o.hint.toLowerCase().includes(query.toLowerCase())),
  );

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen((p) => !p)}
        data-testid={testId}
        className="flex h-9 w-full items-center justify-between gap-2 rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] px-3 text-left text-sm text-[var(--plantivo-text-primary)] hover:bg-[var(--plantivo-surface-elevated)] disabled:opacity-50"
      >
        <span className="truncate">{selected ? selected.label : placeholder}</span>
        <ChevronDown className="size-4 shrink-0 text-[var(--plantivo-text-secondary)]" />
      </button>
      {open ? (
        <div className="absolute left-0 top-full z-50 mt-1 w-full rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] p-1.5 shadow-lg">
          <div className="relative mb-1.5">
            <Search className="pointer-events-none absolute left-2 top-2 size-3.5 text-[var(--plantivo-text-secondary)]" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={searchPlaceholder}
              className="h-7.5 pl-7 text-xs"
              autoFocus
            />
          </div>
          <div className="max-h-48 overflow-y-auto">
            {filtered.length === 0 ? (
              <p className="px-2 py-2 text-xs text-[var(--plantivo-text-secondary)]">
                No matching options.
              </p>
            ) : (
              filtered.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => {
                    onChange(opt.value);
                    setOpen(false);
                    setQuery("");
                  }}
                  className="flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-left text-xs hover:bg-[var(--plantivo-surface-elevated)]"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium text-[var(--plantivo-text-primary)]">
                      {opt.label}
                    </p>
                    {opt.hint ? (
                      <p className="truncate text-[10px] text-[var(--plantivo-text-secondary)]">
                        {opt.hint}
                      </p>
                    ) : null}
                  </div>
                  {opt.value === value ? (
                    <Check className="size-3.5 shrink-0 text-[var(--plantivo-accent)]" />
                  ) : null}
                </button>
              ))
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function MultiSelectField({
  values,
  onChange,
  options,
  disabled,
}: {
  values: readonly string[];
  onChange: (next: string[]) => void;
  options: readonly SelectOptionItem[];
  disabled?: boolean | undefined;
}) {
  function toggle(val: string) {
    if (disabled) return;
    if (values.includes(val)) {
      onChange(values.filter((v) => v !== val));
    } else {
      onChange([...values, val]);
    }
  }

  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((opt) => {
        const active = values.includes(opt.value);
        return (
          <button
            key={opt.value}
            type="button"
            disabled={disabled}
            onClick={() => toggle(opt.value)}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors",
              active
                ? "border-[var(--plantivo-accent)] bg-[var(--plantivo-accent)]/15 text-[var(--plantivo-text-primary)]"
                : "border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] text-[var(--plantivo-text-secondary)] hover:text-[var(--plantivo-text-primary)]",
            )}
          >
            {active ? <Check className="size-3 text-[var(--plantivo-accent)]" /> : null}
            <span>{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}

export function CheckboxField({
  checked,
  onChange,
  label,
  description,
  disabled,
  id,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  description?: string | undefined;
  disabled?: boolean | undefined;
  id?: string | undefined;
}) {
  const autoId = React.useId();
  const fieldId = id ?? autoId;
  return (
    <label
      htmlFor={fieldId}
      className={cn(
        "flex cursor-pointer items-start gap-2.5 rounded-md p-1.5",
        disabled ? "cursor-not-allowed opacity-60" : "",
      )}
    >
      <input
        id={fieldId}
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 size-4 rounded border-[var(--plantivo-border)] accent-[var(--plantivo-primary)]"
      />
      <span className="space-y-0.5 text-xs">
        <span className="block font-medium text-[var(--plantivo-text-primary)]">{label}</span>
        {description ? (
          <span className="block text-[11px] text-[var(--plantivo-text-secondary)]">
            {description}
          </span>
        ) : null}
      </span>
    </label>
  );
}

export function RadioGroupField({
  value,
  onChange,
  options,
  name,
  disabled,
}: {
  value: string;
  onChange: (next: string) => void;
  options: readonly SelectOptionItem[];
  name: string;
  disabled?: boolean | undefined;
}) {
  return (
    <div className="flex flex-wrap gap-2" role="radiogroup">
      {options.map((opt) => (
        <label
          key={opt.value}
          className={cn(
            "flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-xs font-medium",
            value === opt.value
              ? "border-[var(--plantivo-accent)] bg-[var(--plantivo-accent)]/10 text-[var(--plantivo-text-primary)]"
              : "border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] text-[var(--plantivo-text-secondary)]",
          )}
        >
          <input
            type="radio"
            name={name}
            value={opt.value}
            checked={value === opt.value}
            disabled={disabled}
            onChange={() => onChange(opt.value)}
            className="accent-[var(--plantivo-primary)]"
          />
          <span>{opt.label}</span>
        </label>
      ))}
    </div>
  );
}

export function SwitchField({
  checked,
  onChange,
  label,
  description,
  disabled,
  testId,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  description?: string | undefined;
  disabled?: boolean | undefined;
  testId?: string | undefined;
}) {
  return (
    <div className="flex items-center justify-between gap-4 rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] px-3 py-2.5">
      <div className="space-y-0.5">
        <p className="text-xs font-medium text-[var(--plantivo-text-primary)]">{label}</p>
        {description ? (
          <p className="text-[11px] text-[var(--plantivo-text-secondary)]">{description}</p>
        ) : null}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        data-testid={testId}
        onClick={() => onChange(!checked)}
        className={cn(
          "relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--plantivo-accent)] disabled:cursor-not-allowed disabled:opacity-50",
          checked
            ? "border-[var(--plantivo-accent)] bg-[var(--plantivo-accent)]"
            : "border-[var(--plantivo-border)] bg-slate-300 dark:bg-slate-700",
        )}
      >
        <span
          className={cn(
            "pointer-events-none block size-3.5 rounded-full bg-white shadow transition-transform",
            checked ? "translate-x-4" : "translate-x-0.5",
          )}
        />
      </button>
    </div>
  );
}

export function FileUploadField({
  accept,
  label = "Choose file",
  onFileSelected,
  disabled,
  testId,
}: {
  accept?: string | undefined;
  label?: string | undefined;
  onFileSelected: (file: File) => void;
  disabled?: boolean | undefined;
  testId?: string | undefined;
}) {
  const inputRef = React.useRef<HTMLInputElement>(null);
  return (
    <div>
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        disabled={disabled}
        data-testid={testId}
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) {
            onFileSelected(f);
            e.target.value = "";
          }
        }}
      />
      <Button
        type="button"
        variant="secondary"
        size="sm"
        disabled={disabled}
        onClick={() => inputRef.current?.click()}
      >
        <Upload className="size-3.5" />
        {label}
      </Button>
    </div>
  );
}

export function ImageUploadField({
  currentImageUrl,
  displayName,
  onImageSelected,
  onRemove,
  isPending,
  error,
  testId,
}: {
  currentImageUrl: string | null;
  displayName: string;
  onImageSelected: (payload: {
    fileName: string;
    contentType: "image/png" | "image/jpeg" | "image/webp";
    base64Data: string;
  }) => void;
  onRemove?: (() => void) | undefined;
  isPending?: boolean | undefined;
  error?: string | null | undefined;
  testId?: string | undefined;
}) {
  const [localError, setLocalError] = React.useState<string | null>(null);

  async function handleFile(file: File) {
    setLocalError(null);
    const allowed = ["image/png", "image/jpeg", "image/webp"] as const;
    if (!allowed.includes(file.type as (typeof allowed)[number])) {
      setLocalError("Unsupported file format. Choose PNG, JPEG, or WebP.");
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setLocalError("Image exceeds 2 MB limit.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const base64 = result.includes(",") ? (result.split(",")[1] ?? "") : result;
      onImageSelected({
        fileName: file.name.replace(/[^A-Za-z0-9._-]/g, "_") || "avatar.png",
        contentType: file.type as (typeof allowed)[number],
        base64Data: base64,
      });
    };
    reader.readAsDataURL(file);
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-3">
        {currentImageUrl ? (
          <img
            src={currentImageUrl}
            alt={displayName}
            className="size-16 rounded-full border border-[var(--plantivo-border)] object-cover"
          />
        ) : (
          <div className="flex size-16 items-center justify-center rounded-full bg-[var(--plantivo-primary)] text-base font-semibold text-white">
            {displayName.slice(0, 2).toUpperCase()}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <FileUploadField
            accept="image/png,image/jpeg,image/webp"
            label={isPending ? "Uploading..." : "Upload Photo"}
            onFileSelected={(f) => void handleFile(f)}
            disabled={isPending}
            testId={testId}
          />
          {currentImageUrl && onRemove ? (
            <Button type="button" variant="ghost" size="sm" onClick={onRemove} disabled={isPending}>
              <X className="size-3.5" />
              Remove
            </Button>
          ) : null}
        </div>
      </div>
      {localError || error ? (
        <p className="text-xs font-medium text-[var(--plantivo-danger)]">{localError || error}</p>
      ) : null}
    </div>
  );
}

export function FormSection({
  title,
  description,
  children,
}: {
  title: string;
  description?: string | undefined;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-3 rounded-lg border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] p-4">
      <div className="border-b border-[var(--plantivo-border)] pb-2.5">
        <h2 className="text-sm font-semibold text-[var(--plantivo-text-primary)]">{title}</h2>
        {description ? (
          <p className="text-xs text-[var(--plantivo-text-secondary)]">{description}</p>
        ) : null}
      </div>
      <div className="space-y-3.5">{children}</div>
    </section>
  );
}

export function SubmitButton({
  isPending,
  pendingLabel = "Saving...",
  children,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  isPending?: boolean | undefined;
  pendingLabel?: string | undefined;
}) {
  return (
    <Button type="submit" disabled={isPending || props.disabled} {...props}>
      {isPending ? <Loader2 className="size-3.5 animate-spin" /> : null}
      <span>{isPending ? pendingLabel : children}</span>
    </Button>
  );
}

export function UnsavedChangesDialog({
  open,
  onOpenChange,
  onDiscard,
  title = "Unsaved Changes",
  description = "You have unsaved edits on this form. Switching context or leaving now will discard them.",
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDiscard: () => void;
  title?: string | undefined;
  description?: string | undefined;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md space-y-4">
        <div className="flex items-start gap-2.5">
          <AlertTriangle className="mt-0.5 size-5 shrink-0 text-[var(--plantivo-warning)]" />
          <div className="space-y-1">
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </div>
        </div>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
            Stay & Keep Editing
          </Button>
          <Button type="button" variant="danger" onClick={onDiscard}>
            Discard Changes
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
